"""Celery tasks for AI Swarm bug discovery."""

import asyncio
import json
import traceback
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

import structlog
from celery import shared_task

from backend.app.agents.schemas import AgentMode
from backend.app.agents.test_generator import TestGeneratorAgent
from backend.app.container_manager import start_runner, stop_runner
from backend.app.core.config import settings
from backend.app.core.db import SessionLocal
from backend.app.features.swarm import service as swarm_service
from backend.app.features.swarm.models import (
    SwarmJobStatusEnum,
)
from backend.app.features.swarm.schemas import SwarmJobUpdate
from backend.app.features.swarm.types import (
    PageCatalogEntry,
)
from backend.app.redis_client import get_redis
from backend.app.workers.worker import celery_app

logger = structlog.get_logger(__name__)

# Create swarm service instance
swarm_service = swarm_service.SwarmService()

# Note: We use sync SessionLocal from core.db for all DB operations


@celery_app.task(name="swarm.run_discovery", bind=True, queue="ai-swarm")
def run_swarm_discovery(
    self: Any,
    job_id: str,
    base_url: str,
    agent_count: int,
    org_id: int,
    user_id: int,
) -> Dict[str, Any]:
    """Main orchestrator for swarm discovery."""
    logger.info(
        "Starting swarm discovery",
        job_id=job_id,
        base_url=base_url,
        agent_count=agent_count,
    )

    # Run the async code in the current event loop
    try:
        loop = asyncio.get_event_loop()
        loop.run_until_complete(
            _run_swarm_discovery_async(job_id, base_url, agent_count, org_id, user_id)
        )
        return {"status": "completed", "job_id": job_id}
    except Exception as e:
        logger.error("Swarm discovery failed", job_id=job_id, error=str(e))
        # Update job status to failed
        with SessionLocal() as db:
            swarm_service.update_swarm_job(
                db,
                uuid.UUID(job_id),
                SwarmJobUpdate(
                    status=SwarmJobStatusEnum.FAILED,
                    error_message=str(e),
                ),
            )
        raise


async def _run_swarm_discovery_async(
    job_id: str,
    base_url: str,
    agent_count: int,
    org_id: int,
    user_id: int,
) -> None:
    """Async implementation of swarm discovery."""
    try:
        # Update status to running
        await _update_job_status_sync(
            job_id, SwarmJobStatusEnum.RUNNING, {"phase": "recon"}
        )

        # Phase 1: Run recon agent
        logger.info("Starting recon phase", job_id=job_id)
        page_catalog = await _run_recon_agent(job_id, base_url)

        logger.info(
            "Recon phase completed",
            job_id=job_id,
            page_catalog_size=len(page_catalog) if page_catalog else 0,
            page_catalog_type=type(page_catalog).__name__,
        )

        if not page_catalog:
            raise ValueError("Recon agent failed to produce page catalog")

        # Update job with page catalog
        await _update_job_status_sync(
            job_id,
            SwarmJobStatusEnum.RUNNING,
            {"phase": "edge_testing", "page_catalog": page_catalog},
        )

        # Phase 2: Deploy edge-case agents
        logger.info(
            "Starting edge-case testing",
            job_id=job_id,
            agent_count=agent_count,
            pages_found=len(page_catalog),
        )

        # Create agent specs based on recon
        agent_specs = _generate_agent_specs(page_catalog, agent_count)

        # Run agents in parallel
        agent_tasks = []
        for i, spec in enumerate(agent_specs):
            task = asyncio.create_task(
                _run_edge_agent_async(job_id, spec, i, base_url, org_id)
            )
            agent_tasks.append(task)

        # Wait for all agents to complete
        results = await asyncio.gather(*agent_tasks, return_exceptions=True)

        # Process results
        bugs_found = 0
        for i, result in enumerate(results):
            if isinstance(result, Exception):
                logger.error(
                    "Edge agent failed",
                    job_id=job_id,
                    agent_index=i,
                    error=str(result),
                )
            elif isinstance(result, dict):
                bugs_found += result.get("bugs_found", 0)

        # Update final status
        await _update_job_status_sync(
            job_id,
            SwarmJobStatusEnum.COMPLETED,
            {"bugs_found": bugs_found},
        )

        logger.info(
            "Swarm discovery completed",
            job_id=job_id,
            bugs_found=bugs_found,
        )

    except Exception as e:
        logger.error(
            "Swarm discovery failed",
            job_id=job_id,
            error=str(e),
            traceback=traceback.format_exc(),
        )
        await _update_job_status_sync(
            job_id,
            SwarmJobStatusEnum.FAILED,
            {"error_message": str(e)},
        )
        raise


async def _update_job_status_sync(
    job_id: str,
    status: SwarmJobStatusEnum,
    metadata: Optional[Dict[str, Any]] = None,
) -> None:
    """Update job status using sync database operations."""

    # Run sync DB operations in thread pool
    def update_in_db() -> None:
        with SessionLocal() as db:
            update_data = SwarmJobUpdate(status=status)
            if metadata:
                if "page_catalog" in metadata:
                    update_data.page_catalog = metadata["page_catalog"]
                if "error_message" in metadata:
                    update_data.error_message = metadata["error_message"]

            swarm_service.update_swarm_job(db, uuid.UUID(job_id), update_data)

    # Execute in thread pool to avoid blocking
    await asyncio.get_event_loop().run_in_executor(None, update_in_db)

    # Get Redis client
    async_redis_client = await get_redis()

    # Publish status update to Redis
    await async_redis_client.publish(
        f"ai:swarm:{job_id}",
        json.dumps(
            {
                "event": "status_update",
                "status": status.value,
                "metadata": metadata or {},
            }
        ),
    )


@shared_task(bind=True, name="swarm.run_recon_agent", queue="ai-swarm")
def run_recon_agent(self: Any, job_id: str, base_url: str) -> List[PageCatalogEntry]:
    """Run reconnaissance agent to crawl and catalog pages."""
    try:
        # Run async code in the current event loop
        loop = asyncio.get_event_loop()
        page_catalog = loop.run_until_complete(_run_recon_agent(job_id, base_url))
        return page_catalog
    except Exception as e:
        logger.error("Recon agent failed", error=str(e), job_id=job_id)
        return []


async def _run_recon_agent(job_id: str, base_url: str) -> List[Dict[str, str]]:
    """Async implementation of recon agent."""
    runner_session_id = None
    runner_meta = None

    try:
        # Start a runner with proper session_id parameter
        runner_meta = await start_runner(
            session_id=f"swarm-recon-{job_id}",
            headless_mode=False,
            env_vars={"BASE_URL": base_url},
        )
        runner_session_id = runner_meta.get("sessionId")
        logger.info("Runner acquired for recon", runner_session_id=runner_session_id)

        # Establish actual WebSocket connections to runner
        import aiohttp

        # Connect to runner via WebSocket
        if settings.LOCAL_DEV:
            runner_ws_url = f"ws://127.0.0.1:8000/api/v1/ws/steps/{runner_session_id}"
        else:
            api_host = settings.API_PUBLIC_HOST or "api.withkeystone.com"
            runner_ws_url = f"wss://{api_host}/api/v1/ws/steps/{runner_session_id}"

        async with aiohttp.ClientSession() as session:
            runner_ws = await session.ws_connect(runner_ws_url)
            logger.info("Connected to runner WebSocket", url=runner_ws_url)

            # Wait briefly for the runner to be ready
            await asyncio.sleep(1.0)

            # Setup runner session
            await runner_ws.send_json(
                {
                    "type": "SESSION_ID",
                    "id": str(uuid.uuid4()),
                    "sessionId": job_id,
                }
            )
            await asyncio.sleep(0.1)

            # Send base URL
            await runner_ws.send_json(
                {
                    "type": "ENV_SETUP",
                    "id": str(uuid.uuid4()),
                    "env": {},
                    "baseUrl": base_url,
                }
            )
            await asyncio.sleep(0.1)

            # Create UI WebSocket handler that publishes to Redis
            class ReconUIWebSocket:
                def __init__(self, job_id: str) -> None:
                    self.job_id = job_id

                async def send_json(self, data: Dict[str, Any]) -> None:
                    logger.info("Recon UI WS send", event_type=data.get("event"))
                    # Get Redis client
                    async_redis_client = await get_redis()
                    # Publish to Redis for real-time updates
                    await async_redis_client.publish(
                        f"ai:swarm:{job_id}", json.dumps(data)
                    )

                async def receive_json(self) -> Dict[str, Any]:
                    # Not used in recon mode
                    return {"event": "noop"}

            ui_ws = ReconUIWebSocket(job_id)

            # Create and run agent in recon mode
            logger.info(
                "Creating TestGeneratorAgent in recon mode",
                job_id=job_id,
                base_url=base_url,
                mode=AgentMode.RECON,
            )
            agent = TestGeneratorAgent(
                job_id=job_id,
                goal="Explore and catalog all pages in the application",
                base_url=base_url,
                runner_ws=runner_ws,
                ui_ws=ui_ws,
                mode=AgentMode.RECON,
            )

            # Run the agent
            logger.info("Starting agent.run()", job_id=job_id)
            result = await agent.run()  # Returns AgentResult directly
            logger.debug("Agent result", result=result.__dict__)

            # Debug log the result structure
            logger.info(
                "Recon agent result",
                job_id=job_id,
                success=result.success,
                has_test=result.test is not None,
                has_page_catalog=result.page_catalog is not None,
                page_catalog_size=len(result.page_catalog)
                if result.page_catalog
                else 0,
            )

            # Extract page catalog from result using typed access
            if result.success and result.page_catalog:
                page_catalog = result.page_catalog
                logger.info(
                    "Recon agent completed successfully",
                    job_id=job_id,
                    pages_discovered=len(page_catalog),
                )
            else:
                # Log warning but don't fallback - return empty catalog
                logger.warning(
                    "Recon agent did not produce page catalog",
                    job_id=job_id,
                    success=result.success,
                    error=result.error,
                )
                page_catalog = []

            logger.info(
                "Returning page catalog from recon agent",
                job_id=job_id,
                catalog_size=len(page_catalog),
                catalog_preview=page_catalog[:2] if page_catalog else "empty",
            )
            return page_catalog  # type: ignore[no-any-return]

    finally:
        if runner_meta:
            await stop_runner(runner_meta)


@shared_task(bind=True, name="swarm.run_edge_agent", queue="ai-swarm")
def run_edge_agent(
    self: Any,
    job_id: str,
    agent_spec: Dict[str, Any],
    agent_index: int,
    base_url: str,
    org_id: int,
) -> Dict[str, Any]:
    """Run a single edge-case discovery agent."""
    try:
        # Run async code in the current event loop
        loop = asyncio.get_event_loop()
        result = loop.run_until_complete(
            _run_edge_agent_async(
                job_id=job_id,
                agent_spec=agent_spec,
                agent_index=agent_index,
                base_url=base_url,
                org_id=org_id,
            )
        )
        return result
    except Exception as e:
        logger.error(
            "Edge agent failed",
            error=str(e),
            job_id=job_id,
            agent_index=agent_index,
        )
        return {
            "success": False,
            "error": str(e),
            "agent_index": agent_index,
        }


async def _run_edge_agent_async(
    job_id: str,
    agent_spec: Dict[str, Any],
    agent_index: int,
    base_url: str,
    org_id: int,
) -> Dict[str, Any]:
    """Async implementation of edge agent."""
    runner_session_id = None
    runner_meta = None
    agent_name = agent_spec["name"]

    try:
        # Start a runner with proper session_id parameter
        runner_meta = await start_runner(
            session_id=f"swarm-edge-{job_id}-{agent_index}",
            headless_mode=False,
            env_vars={"BASE_URL": base_url, "AGENT_NAME": agent_name},
        )
        runner_session_id = runner_meta.get("sessionId")
        logger.info(
            "Runner acquired for edge agent",
            runner_session_id=runner_session_id,
            agent_name=agent_name,
        )

        # Publish agent progress
        await _publish_agent_progress(job_id, agent_name, 0)

        # Import and use TestGeneratorAgent in edge_case mode
        import aiohttp

        # Connect to runner via WebSocket
        if settings.LOCAL_DEV:
            runner_ws_url = f"ws://127.0.0.1:8000/api/v1/ws/steps/{runner_session_id}"
        else:
            api_host = settings.API_PUBLIC_HOST or "api.withkeystone.com"
            runner_ws_url = f"wss://{api_host}/api/v1/ws/steps/{runner_session_id}"

        async with aiohttp.ClientSession() as session:
            runner_ws = await session.ws_connect(runner_ws_url)
            logger.info(
                "Connected to runner WebSocket",
                url=runner_ws_url,
                agent_name=agent_name,
            )

            # Wait briefly for the runner to be ready
            await asyncio.sleep(1.0)

            # Setup runner session
            await runner_ws.send_json(
                {
                    "type": "SESSION_ID",
                    "id": str(uuid.uuid4()),
                    "sessionId": f"{job_id}-{agent_index}",
                }
            )
            await asyncio.sleep(0.1)

            # Send base URL and agent context
            await runner_ws.send_json(
                {
                    "type": "ENV_SETUP",
                    "id": str(uuid.uuid4()),
                    "env": {"AGENT_NAME": agent_name, "SWARM_JOB_ID": job_id},
                    "baseUrl": base_url,
                }
            )
            await asyncio.sleep(0.1)

            # Create UI WebSocket handler that publishes to Redis and handles bug reports
            class EdgeUIWebSocket:
                def __init__(self, job_id: str, agent_name: str) -> None:
                    self.job_id = job_id
                    self.agent_name = agent_name

                async def send_json(self, data: Dict[str, Any]) -> None:
                    logger.info(
                        "Edge UI WS send",
                        event_type=data.get("event"),
                        agent=self.agent_name,
                    )

                    # Intercept bug reports
                    if data.get("event") == "bug_reported":
                        bug_info = data.get("data", {})

                        # Create bug report in thread pool
                        def create_bug() -> None:
                            with SessionLocal() as db:
                                swarm_service.create_bug_report(
                                    db,
                                    swarm_job_id=uuid.UUID(self.job_id),
                                    data={
                                        "description": bug_info.get("description"),
                                        "severity": bug_info.get("severity"),
                                        "reproductionSteps": bug_info.get(
                                            "reproductionSteps"
                                        ),
                                        "url": bug_info.get("url", base_url),
                                        "agentName": self.agent_name,
                                        "swarmJobId": self.job_id,
                                    },
                                )

                        await asyncio.get_event_loop().run_in_executor(None, create_bug)

                    # Get Redis client
                    async_redis_client = await get_redis()
                    # Publish to Redis for real-time updates
                    await async_redis_client.publish(
                        f"ai:swarm:{self.job_id}", json.dumps(data)
                    )

                async def receive_json(self) -> Dict[str, Any]:
                    # Not used in edge_case mode
                    return {"event": "noop"}

            ui_ws = EdgeUIWebSocket(job_id, agent_name)

            # Create and run agent in edge_case mode
            agent = TestGeneratorAgent(
                job_id=f"{job_id}-{agent_index}",
                goal=agent_spec["mission"],
                base_url=base_url,
                runner_ws=runner_ws,
                ui_ws=ui_ws,
                mode=AgentMode.EDGE_CASE,
            )

            # Update progress
            await _publish_agent_progress(job_id, agent_name, 25)

            # Run the agent
            result = await agent.run()  # Returns AgentResult directly

            # Update progress
            await _publish_agent_progress(job_id, agent_name, 100)

        # Extract bug reports from result using typed access
        bug_count = 0
        if result.success and result.test and result.test.metadata:
            bug_count = result.test.metadata.bug_reports_count

        logger.info(
            "Edge agent completed",
            agent_name=agent_name,
            bugs_found=bug_count,
            success=result.success,
        )

        return {
            "success": result.success,
            "agent_index": agent_index,
            "agent_name": agent_name,
            "bugs_found": bug_count,
        }

    finally:
        if runner_meta:
            await stop_runner(runner_meta)


def _generate_agent_specs(
    page_catalog: List[Dict[str, str]],
    agent_count: int,
) -> List[Dict[str, Any]]:
    """Generate agent specifications based on page catalog."""
    specs = []

    # Define edge-case testing strategies
    strategies = [
        {
            "name": "Boundary-Tester",
            "focus": "boundary values",
            "techniques": ["negative numbers", "empty strings", "special characters"],
        },
        {
            "name": "SQL-Injector",
            "focus": "SQL injection",
            "techniques": ["quotes", "union selects", "comment markers"],
        },
        {
            "name": "XSS-Hunter",
            "focus": "XSS vulnerabilities",
            "techniques": ["script tags", "event handlers", "encoded payloads"],
        },
        {
            "name": "Auth-Bypasser",
            "focus": "authentication bypass",
            "techniques": [
                "forced browsing",
                "parameter manipulation",
                "session fixation",
            ],
        },
        {
            "name": "Stress-Tester",
            "focus": "performance issues",
            "techniques": ["rapid clicking", "large inputs", "concurrent requests"],
        },
    ]

    # Assign pages to agents
    for i in range(min(agent_count, len(strategies))):
        strategy = strategies[i]
        # Assign pages round-robin to agents
        assigned_pages = [
            page for j, page in enumerate(page_catalog) if j % agent_count == i
        ]

        specs.append(
            {
                "name": f"{strategy['name']}-{i}",
                "strategy": strategy,
                "target_pages": assigned_pages,
                "mission": f"Test {strategy['focus']} on assigned pages using {', '.join(strategy['techniques'])}",
            }
        )

    return specs


async def _publish_agent_progress(
    job_id: str,
    agent_name: str,
    progress: int,
) -> None:
    """Publish agent progress to Redis."""
    async_redis_client = await get_redis()
    await async_redis_client.publish(
        f"ai:swarm:{job_id}",
        json.dumps(
            {
                "event": "agent_progress",
                "agent": agent_name,
                "pct": progress,
                "timestamp": datetime.utcnow().isoformat(),
            }
        ),
    )
