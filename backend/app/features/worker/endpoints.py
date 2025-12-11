"""Worker endpoints."""

import asyncio
import json
import os
import time
import uuid
from datetime import datetime
from typing import Any, Dict, Optional

import redis.asyncio as redis
from fastapi import APIRouter, Depends, HTTPException, Query, Request, WebSocket
from fastapi.responses import JSONResponse
from fastapi.websockets import WebSocketDisconnect, WebSocketState
from sqlalchemy.orm import Session

from backend.app.container_manager import stop_runner
from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.db import get_db
from backend.app.core.steps import get_schema, get_step_metadata
from backend.app.dependencies import get_current_user
from backend.app.features.users.schemas import SessionResponse
from backend.app.features.worker import pool_service
from backend.app.features.worker.proxy import proxy_manager
from backend.app.features.worker.schemas import (
    AssignProxySessionResponse,
    AvailableProxiesResponse,
    CapacityHistoryResponse,
    CapacityStatusResponse,
    ConnectionStatusResponse,
    EmergencyCleanupResponse,
    PoolCleanupResponse,
    PoolDebugResponse,
    SchemaDefinition,
    SessionFilesResponse,
    StepMetadataItem,
    StepsMetaSchema,
    UpdateTaskDefinitionResponse,
    WarmPoolScaleRequest,
    WarmPoolScaleResponse,
    WarmPoolStatus,
    WorkerMetadata,
    WorkerStatusResponse,
)
from backend.app.features.worker.service import (
    DESIRED_IDLE,
    cleanup_disconnected_runners,
    cleanup_orphaned_tasks,
    get_session_metadata,
    pool_status,
    scale_warm_pool,
    start_worker_session,
    stop_worker_session,
)
from backend.app.features.worker.startup import (
    handle_control_websocket,
    handle_steps_websocket,
)
from backend.app.features.worker.types import ConnectionType
from backend.app.features.worker.ws_registry import registry
from backend.app.features.worker.ws_router import MessagePriority
from backend.app.features.worker.ws_router import router as ws_router
from backend.app.middleware.cli_auth import get_cli_auth
from backend.app.redis_client import get_redis

# Redis client will be initialized on first use
_redis_client: Optional[redis.Redis] = None


async def _get_redis() -> redis.Redis:
    """Get or create Redis client."""
    global _redis_client
    if _redis_client is None:
        pass

        _redis_client = await get_redis()
    return _redis_client


logger = get_logger(__name__)

router = APIRouter(tags=["worker"])


@router.get("/worker/pool/diagnostic")
async def get_pool_diagnostic() -> Any:
    """Get diagnostic information comparing both pool systems."""
    redis_client = await _get_redis()

    # Legacy system
    idle_items = await pool_service.list_idle_meta()
    in_use_items = await pool_service.list_in_use_meta()

    legacy_idle_sessions = [item.get("sessionId") for item in idle_items]
    legacy_in_use_sessions = [item.get("sessionId") for item in in_use_items]

    # New system
    new_pool_items = await redis_client.zrange("ecs:pool", 0, -1)
    new_sessions = []
    new_idle_sessions = []
    new_leased_sessions = []

    for item_json in new_pool_items:
        try:
            item = json.loads(item_json)
            session_id = None
            # Try to find session ID from task ARN mapping
            task_arn = item.get("task_arn")
            if task_arn:
                pass

                task_id = task_arn.split("/")[-1]
                session_id = await redis_client.get(f"ecs:task:session:{task_id}")

            new_sessions.append(
                {
                    "task_arn": task_arn,
                    "session_id": session_id,
                    "leased": item.get("leased", False),
                }
            )

            if item.get("leased"):
                pass

                new_leased_sessions.append(session_id or task_arn)
            else:
                pass

                new_idle_sessions.append(session_id or task_arn)
        except Exception:
            pass

    # Find differences
    legacy_all = set(legacy_idle_sessions + legacy_in_use_sessions)
    new_all = {s["session_id"] or s["task_arn"] for s in new_sessions}

    only_in_legacy = legacy_all - new_all
    only_in_new = new_all - legacy_all

    return {
        "legacy_system": {
            "idle": len(legacy_idle_sessions),
            "in_use": len(legacy_in_use_sessions),
            "total": len(legacy_idle_sessions) + len(legacy_in_use_sessions),
            "idle_sessions": legacy_idle_sessions,
            "in_use_sessions": legacy_in_use_sessions,
        },
        "new_system": {
            "idle": len(new_idle_sessions),
            "leased": len(new_leased_sessions),
            "total": len(new_sessions),
            "sessions": new_sessions,
        },
        "differences": {
            "only_in_legacy": list(only_in_legacy),
            "only_in_new": list(only_in_new),
            "count_difference": abs(len(legacy_all) - len(new_all)),
        },
    }


@router.post("/worker/start", response_model=WorkerMetadata)
async def start_worker(request: Request, db: Session = Depends(get_db)) -> Any:
    """
    Start a new worker session.

    Args:
        request: The HTTP request
        db: Database session

    Returns:
        Metadata about the worker session
    """
    logger.info("Start of worker", category=LogCategory.WORKER)

    try:
        # Get session ID from query params if provided
        session_id = request.query_params.get("sid")

        # Read request body if present (for startUrl and test files)
        body = {}
        try:
            if request.headers.get("content-type") == "application/json":
                body = await request.json()
            else:
                body = {}
        except Exception:
            body = {}

        # Extract parameters from body
        start_url = body.get("startUrl")
        test_slug = body.get("testSlug")
        org_id = body.get("orgId")

        from backend.app.features.runs.service import get_auth_context_for_test
        from backend.app.features.tests.crud import (
            get_base_url_from_test,
            get_test_case_by_slug,
        )

        base_url_from_test = get_base_url_from_test(db, org_id, test_slug)

        # Check for cached auth context
        auth_context = None

        is_auth_module = False
        if test_slug and org_id and db:
            pass

            test_data = get_test_case_by_slug(db, org_id, test_slug)

            if test_data:
                pass

                is_auth_module = test_data.is_auth_module

                if test_data.auth_module_id:
                    pass

                    auth_context = get_auth_context_for_test(db, test_data.id)
                    if auth_context:
                        if "expected_redirect_url" in auth_context:
                            pass
                    else:
                        pass
        # Check if this is a reconnection attempt
        existing_session = await get_session_metadata(session_id)
        if existing_session:
            # Handle recovery logic
            pass

        # Determine final URL to use
        final_url = None
        if base_url_from_test:
            final_url = base_url_from_test.url or start_url
        else:
            pass

            final_url = start_url

        # Start the worker
        result = await start_worker_session(
            session_id=session_id,
            start_url=final_url,
            test_slug=test_slug,
            org_id=org_id,
            db=db if test_slug and org_id else None,
            auth_context=auth_context,
            is_auth_module=is_auth_module,
        )

        return result

    except Exception as e:
        logger.error(
            "Worker start failed",
            category=LogCategory.WORKER,
            session_id=session_id,
            error=str(e),
            error_type=type(e).__name__,
            exc_info=True,
        )
        return JSONResponse({"error": str(e)}, status_code=500)


@router.delete("/worker/{session_id}", response_model=WorkerStatusResponse)
async def stop_worker(session_id: str) -> Any:
    """
    Stop a worker session.

    Args:
        session_id: ID of the session to stop

    Returns:
        Status response
    """
    return await stop_worker_session(session_id)


@router.post("/worker/restart", response_model=WorkerMetadata)
async def restart_worker(request: Request) -> Any:
    """Restart the worker with a new session and fresh browser context.

    This creates a new browser context, clearing all cookies and local storage.
    """
    try:
        body = await request.json()
        start_url = body.get("startUrl")

        # Generate new session ID
        new_session_id = str(uuid.uuid4())

        # Force a fresh browser context by passing a special flag
        worker = await start_worker_session(
            session_id=new_session_id,
            start_url=start_url,
            headless_mode=True,
            # Add this parameter to force new context
            force_new_context=True,
        )

        return WorkerMetadata(
            sessionId=new_session_id,
            devToolsUrl=worker["devToolsUrl"],
            container_id=worker.get("container_id"),
            task_arn=worker.get("task_arn"),
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e)) from e


@router.get("/worker/pool", response_model=WarmPoolStatus)
async def get_pool_status() -> WarmPoolStatus:
    """
    Get the current status of the warm pool of Fargate runners.

    Returns:
        WarmPoolStatus with the current pool metrics
    """
    return await pool_status()


@router.post("/worker/pool/scale", response_model=WarmPoolScaleResponse)
async def scale_pool(request: WarmPoolScaleRequest) -> WarmPoolScaleResponse:
    """
    Scale the warm pool to the requested size.

    Args:
        request: The scale request with desired pool size

    Returns:
        WarmPoolScaleResponse with before/after status
    """
    return await scale_warm_pool(request.size)


@router.get("/worker/pool/debug", response_model=PoolDebugResponse)
async def debug_pool_state() -> PoolDebugResponse:
    """
    Detailed diagnostic endpoint for debugging pool state.
    Shows detailed information about all tasks in the pool.

    Returns:
        Dictionary with pool metrics and details of idle and in-use tasks
    """
    # Get counts
    status = await pool_status()

    # Get all idle tasks
    idle_meta = await pool_service.list_idle_meta()
    idle_tasks = []
    for task in idle_meta:
        try:
            # Check if this runner is actually connected
            control_conn = await registry.get_connection_info(
                task.get("sessionId"), ConnectionType.CONTROL
            )
            idle_tasks.append(
                {
                    "session_id": task.get("sessionId"),
                    "container_id": task.get("container_id"),
                    "task_arn": task.get("taskArn"),
                    "devtools_url": task.get("devToolsUrl"),
                    "is_connected": control_conn is not None,
                    "created_at": task.get("created_at"),
                }
            )
        except Exception:
            idle_tasks.append({"error": "Failed to parse task data", "raw": str(task)})

    # Get all in-use tasks
    in_use_meta = await pool_service.list_in_use_meta()
    in_use_tasks = []
    for task in in_use_meta:
        try:
            # Check if this runner is actually connected
            control_conn = await registry.get_connection_info(
                task.get("sessionId"), ConnectionType.CONTROL
            )
            in_use_tasks.append(
                {
                    "session_id": task.get("sessionId"),
                    "container_id": task.get("container_id"),
                    "task_arn": task.get("taskArn"),
                    "devtools_url": task.get("devToolsUrl"),
                    "is_connected": control_conn is not None,
                }
            )
        except Exception:
            in_use_tasks.append(
                {"error": "Failed to parse task data", "raw": str(task)}
            )

    # Get all active sessions
    redis_client = await _get_redis()
    session_keys = await redis_client.keys("session:*")
    sessions = []
    for key in session_keys:
        # Skip non-session keys
        if b":files" in key or b":auth_context" in key or b":start_url" in key:
            continue

        session_id = (
            key.decode().split(":", 1)[1]
            if isinstance(key, bytes)
            else key.split(":", 1)[1]
        )
        meta_json = await redis_client.get(key)
        try:
            meta = json.loads(meta_json) if meta_json else {}
            sessions.append(
                {
                    "session_id": session_id,
                    "container_id": meta.get("container_id"),
                    "task_arn": meta.get("task_arn"),
                    "devtools_url": meta.get("devToolsUrl"),
                    "warm_runner_id": meta.get("warm_runner_id"),
                }
            )
        except Exception:
            sessions.append(
                {"session_id": session_id, "error": "Failed to parse session data"}
            )

    # Check for container IDs that appear multiple times
    all_container_ids = []
    for task in idle_tasks:
        if "container_id" in task and task["container_id"]:
            pass

            all_container_ids.append(task["container_id"])
    for task in in_use_tasks:
        if "container_id" in task and task["container_id"]:
            pass

            all_container_ids.append(task["container_id"])

    container_id_counts: Dict[str, int] = {}
    for cid in all_container_ids:
        container_id_counts[cid] = container_id_counts.get(cid, 0) + 1

    duplicates = {cid: count for cid, count in container_id_counts.items() if count > 1}

    return PoolDebugResponse(
        status=status,
        desired_idle=DESIRED_IDLE,
        idle_tasks=idle_tasks,
        in_use_tasks=in_use_tasks,
        active_sessions=sessions,
        duplicate_containers=duplicates,
        summary={
            "total_unique_containers": len(set(all_container_ids)),
            "total_pool_entries": len(idle_tasks) + len(in_use_tasks),
            "disconnected_idle": sum(
                1 for t in idle_tasks if "is_connected" in t and not t["is_connected"]
            ),
            "disconnected_in_use": sum(
                1 for t in in_use_tasks if "is_connected" in t and not t["is_connected"]
            ),
        },
    )


@router.post("/worker/pool/cleanup", response_model=PoolCleanupResponse)
async def cleanup_pool() -> PoolCleanupResponse:
    """
    Trigger pool reconciliation to cleanup orphaned tasks.

    Returns:
        Dictionary with cleanup results
    """
    before = await pool_status()

    # Publish event to trigger reconciliation
    redis_client = await _get_redis()
    await redis_client.publish("runner:burst_needed", json.dumps({"reconcile": True}))

    # Give reconciliation a moment to run
    await asyncio.sleep(2)

    after = await pool_status()
    recycled = before["idle"] - after["idle"] if before["idle"] > after["idle"] else 0

    return PoolCleanupResponse(recycled_count=recycled, before=before, after=after)


@router.post("/worker/pool/aggressive-cleanup", response_model=PoolCleanupResponse)
async def aggressive_cleanup() -> PoolCleanupResponse:
    """
    Perform aggressive cleanup of the warm pool including:
    - Disconnected runners
    - Stale runners (exceeded max age)
    - Orphaned tasks
    - Over-provisioned runners (if pool exceeds desired size)

    Returns:
        Dictionary with detailed cleanup results
    """
    before = await pool_status()

    # Step 1: Clean up disconnected and stale runners
    disconnected_cleaned = await cleanup_disconnected_runners()

    # Step 2: Clean up orphaned tasks
    orphaned_recycled = await cleanup_orphaned_tasks()

    # Step 3: Clean up over-provisioned runners
    over_provisioned_cleaned = 0
    current_status = await pool_status()

    # If we have more idle runners than desired, remove the oldest ones
    if current_status["idle"] > DESIRED_IDLE:
        pass

        excess = current_status["idle"] - DESIRED_IDLE

        # Get all idle tasks
        idle_meta = await pool_service.list_idle_meta()

        # Remove oldest tasks first (they're at the front of the list)
        for i in range(min(excess, len(idle_meta))):
            task = idle_meta[i]
            try:
                await stop_runner(task)
                # The pool_service will handle the removal when the task disconnects
                over_provisioned_cleaned += 1
            except Exception:
                pass

    after = await pool_status()

    return PoolCleanupResponse(
        disconnected_cleaned=disconnected_cleaned,
        orphaned_recycled=orphaned_recycled,
        over_provisioned_cleaned=over_provisioned_cleaned,
        total_cleaned=disconnected_cleaned + over_provisioned_cleaned,
        total_recycled=orphaned_recycled,
        before=before,
        after=after,
        desired_idle=DESIRED_IDLE,
    )


@router.get("/worker/{session_id}/files", response_model=SessionFilesResponse)
async def check_session_files(session_id: str) -> SessionFilesResponse:
    """
    Check file provisioning status for a session.

    Args:
        session_id: The session ID

    Returns:
        Dictionary with file provisioning status
    """
    # Check if session exists
    redis_client = await _get_redis()
    meta_json = await redis_client.get(f"session:{session_id}")
    if not meta_json:
        pass

        return SessionFilesResponse(status="session_not_found", session_id=session_id)

    # Check for pending files
    files_json = await redis_client.get(f"session:{session_id}:files")
    if not files_json:
        pass

        return SessionFilesResponse(
            status="no_files",
            session_id=session_id,
            message="No files associated with this session",
        )

    files = json.loads(files_json)
    return SessionFilesResponse(
        status="files_pending",
        session_id=session_id,
        count=len(files),
        files=[
            {
                "id": f["id"],
                "filename": f["filename"],
                "size": f["size"],
                "content_type": f["content_type"],
            }
            for f in files
        ],
    )


@router.get("/_meta/steps", response_model=StepsMetaSchema)
async def get_steps_metadata() -> StepsMetaSchema:
    """
    Get step metadata and schema for the UI.

    Returns:
        StepsMetaSchema containing validated step metadata and schema
    """
    # Get raw data
    raw_meta = get_step_metadata()
    raw_schema = get_schema()

    # Validate and coerce with our improved models
    meta_items = [StepMetadataItem(**item) for item in raw_meta]
    schema_def = SchemaDefinition(**raw_schema)

    # Return validated response
    return StepsMetaSchema(meta=meta_items, schema=schema_def)


@router.websocket("/ws/control/{session_id}")
async def ws_control(websocket: WebSocket, session_id: str) -> None:
    """
    WebSocket endpoint for the control channel (Runner connection).

    Args:
        websocket: The WebSocket connection
        session_id: The session ID
    """
    # WARM POOL DEBUG LOGGING
    is_warm_pool = session_id.startswith("warm-")
    logger.info(
        "WS control endpoint start",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
        is_warm_pool=is_warm_pool,
        client=str(websocket.client),
        websocket_state=str(websocket.client_state),
        headers=dict(websocket.headers),
    )

    logger.info(
        "WS endpoint connection",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
        endpoint="/ws/control",
        client=str(websocket.client),
    )

    # CRITICAL: Check if this session_id has a warm pool runner mapped to it
    # This handles the case where a worker connects with run_id but a warm runner is being used
    redis_client = await _get_redis()
    reverse_key = f"session_mapping_reverse:{session_id}"
    warm_runner_ids = await redis_client.smembers(reverse_key)  # type: ignore[misc]

    if warm_runner_ids and not session_id.startswith("warm-"):
        pass

        # This is a worker connecting with a run_id that has a warm runner
        warm_runner_id_raw = next(iter(warm_runner_ids))  # Get first warm runner ID
        # Handle bytes vs string
        warm_runner_id = (
            warm_runner_id_raw.decode()
            if isinstance(warm_runner_id_raw, bytes)
            else warm_runner_id_raw
        )

        # Check if the warm runner is already connected
        warm_control_conn = await registry.get_connection_info(
            warm_runner_id, ConnectionType.CONTROL
        )
        if warm_control_conn:
            pass

            # Accept the connection and set up proxying
            await websocket.accept()

            # Set up bidirectional message forwarding
            async def forward_to_warm_runner() -> None:
                """Forward messages from worker to warm runner"""
                try:
                    while True:
                        msg = await websocket.receive_text()

                        # Parse and forward via router
                        try:
                            parsed_msg = json.loads(msg)
                            await ws_router.send_message(
                                warm_runner_id,
                                ConnectionType.CONTROL,
                                parsed_msg,
                                MessagePriority.HIGH,
                            )
                        except json.JSONDecodeError:
                            pass
                except WebSocketDisconnect:
                    pass
                except Exception:
                    pass

            # Register a handler to receive responses from warm runner
            async def handle_warm_runner_response(payload: Dict[str, Any]) -> None:
                """Forward responses from warm runner back to worker"""
                try:
                    if websocket.client_state == WebSocketState.CONNECTED:
                        pass

                        await websocket.send_text(json.dumps(payload))
                except Exception:
                    pass

            # Register handler for receiving messages FROM the warm runner
            await ws_router.register_handler(
                session_id, ConnectionType.CONTROL, handle_warm_runner_response
            )

            # Start forwarding messages
            try:
                await forward_to_warm_runner()
            finally:
                # Cleanup
                await ws_router.unregister_handler(
                    session_id, ConnectionType.CONTROL, handle_warm_runner_response
                )

            return  # Exit early, we've handled the proxy case
        else:
            pass

            # Continue with normal connection flow, warm runner might connect later

    try:
        await websocket.accept()

        # WARM POOL DEBUG LOGGING
        logger.info(
            "WS control accepted",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            is_warm_pool=session_id.startswith("warm-"),
            websocket_accepted=True,
        )

        # Register connection with registry
        process_id = str(os.getpid())
        await registry.register_connection(
            session_id=session_id,
            connection_type=ConnectionType.CONTROL,
            metadata={
                "connected_at": datetime.utcnow().isoformat(),
                "warm_runner": session_id.startswith("warm-"),
            },
        )

        # Set initial heartbeat
        redis_client = await _get_redis()
        await redis_client.set(
            f"runner:heartbeat:{session_id}",
            str(time.time()),
            ex=90,  # 90 second expiry
        )

        # Handle session mapping for warm pool runners
        if session_id.startswith("warm-"):
            pass

            # Check for any reverse mappings that might exist
            reverse_key = f"session_mapping_reverse:{session_id}"
            redis_client = await _get_redis()
            mapped_sessions = await redis_client.smembers(reverse_key)  # type: ignore[misc]
            if mapped_sessions:
                pass

                for mapped_id in mapped_sessions:
                    await ws_router.register_session_mapping(session_id, mapped_id)

        # Store runner metadata in Redis for health checks
        runner_meta = {
            "sessionId": session_id,
            "connectedAt": time.time(),
            "processId": process_id,
            "connectionType": "control",
        }
        redis_client = await _get_redis()
        await redis_client.set(
            f"runner:meta:{session_id}",
            json.dumps(runner_meta),
            ex=3600,  # 1 hour expiry
        )
        logger.info(
            "Runner metadata stored",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            meta_keys=list(runner_meta.keys()),
            ttl=3600,
        )

        await handle_control_websocket(websocket, session_id)
    except Exception as e:
        logger.error(
            "Runner connection error",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            connection_type="control",
            error=str(e),
            error_type=type(e).__name__,
            exc_info=True,
        )
        raise
    finally:
        # Ensure cleanup on any exit
        await registry.unregister_connection(session_id, ConnectionType.CONTROL)
        logger.info(
            "Connection unregistered",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            connection_type="control",
        )

        # Clear heartbeat
        try:
            redis_client = await _get_redis()
            await redis_client.delete(f"runner:heartbeat:{session_id}")
            logger.info(
                "Heartbeat cleared",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
            )
        except Exception as e:
            logger.error(
                "Cleanup error",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
                error="heartbeat_clear_failed",
                detail=str(e),
            )


@router.get("/connection-status/{session_id}", response_model=ConnectionStatusResponse)
async def get_connection_status(session_id: str) -> ConnectionStatusResponse:
    """
    Check if an agent is connected for the given session.

    Args:
        session_id: The session ID to check

    Returns:
        Connection status information
    """

    # Use registry to check connections
    control_conn = await registry.get_connection_info(
        session_id, ConnectionType.CONTROL
    )
    steps_conns = await registry.get_session_connections(session_id)
    step_count = sum(
        1 for c in steps_conns if c.connection_type == ConnectionType.STEPS
    )

    # If no direct control connection, check if there's a warm pool runner handling this session
    if not control_conn:
        # Check for warm pool mappings using the registry's has_connection method
        # which checks both direct connections and reverse mappings
        has_warm_connection = await registry.has_connection(
            session_id, ConnectionType.CONTROL
        )

        if has_warm_connection:
            pass

            # Get the warm runner info by checking reverse mappings
            if hasattr(registry, "_reverse_mappings"):
                pass

                warm_sessions = registry._reverse_mappings.get(session_id, set())
                for warm_id in warm_sessions:
                    if warm_id and warm_id.startswith("warm-"):
                        pass

                        warm_conn = await registry.get_connection_info(
                            warm_id, ConnectionType.CONTROL
                        )
                        if warm_conn:
                            pass

                            control_conn = warm_conn
                            break

    # Check Redis for heartbeat
    heartbeat_key = f"runner:heartbeat:{session_id}"
    redis_client = await _get_redis()
    heartbeat_exists = await redis_client.exists(heartbeat_key)

    # Also check for warm runner heartbeat if we found a warm connection
    if (
        not heartbeat_exists
        and control_conn
        and control_conn.session_id.startswith("warm-")
    ):
        warm_heartbeat_key = f"runner:heartbeat:{control_conn.session_id}"
        heartbeat_exists = await redis_client.exists(warm_heartbeat_key)

    # Check if session exists in Redis
    session_key = f"session:{session_id}"
    session_exists = await redis_client.exists(session_key)

    # Get process info
    process_info = {
        "process_id": os.getpid(),
        "hostname": os.uname().nodename,
    }

    # Check if control connection is on this process
    is_local = False
    if control_conn:
        is_local = control_conn.process_id == registry.process_id

    return ConnectionStatusResponse(
        session_id=session_id,
        has_agent=control_conn is not None,
        agent_process=control_conn.process_id if control_conn else None,
        is_local=is_local,
        has_heartbeat=bool(heartbeat_exists),
        session_exists=bool(session_exists),
        step_connections=step_count,
        current_process=process_info,
    )


@router.websocket("/ws/steps/{session_id}")
async def ws_steps(websocket: WebSocket, session_id: str) -> None:
    """
    WebSocket endpoint for the steps channel (Studio frontend).

    Args:
        websocket: The WebSocket connection
        session_id: The session ID
    """
    logger.info(
        "Connection attempt",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
        endpoint="steps",
        client=str(websocket.client),
    )
    logger.info(
        "WS endpoint connection",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
        endpoint="/ws/steps",
        client=str(websocket.client),
    )
    # Don't accept here - let handle_steps_websocket decide when to accept
    await handle_steps_websocket(websocket, session_id)


@router.post("/update-task-definition", response_model=UpdateTaskDefinitionResponse)
async def update_active_task_definition(
    task_def_arn: str,
    current_user: SessionResponse = Depends(get_current_user),
) -> UpdateTaskDefinitionResponse:
    """Update the active runner task definition."""
    if (
        current_user.current_org.name != "Keystone"
        and not current_user.user.email.endswith("@withkeystone.com")
    ):
        pass

        raise HTTPException(status_code=403, detail="Not authorized")

    # Validate it's a proper task definition ARN
    if not task_def_arn.startswith("arn:aws:ecs:"):
        raise HTTPException(status_code=400, detail="Invalid task definition ARN")

    # Store in Redis
    redis_client = await _get_redis()
    await redis_client.set("runner:active_task_def", task_def_arn)

    # Clean up existing pool and refill with new task definition
    try:
        # First, clean up any existing tasks in the pool
        await cleanup_orphaned_tasks()

        # Scale the pool down to 0 to remove all old tasks
        await scale_warm_pool(0)

        # Wait a moment for tasks to terminate
        import asyncio

        await asyncio.sleep(2)

        # Scale back up with new task definition
        await scale_warm_pool(5)
    except Exception as e:
        logger.warning(
            "Failed to refresh warm pool", category=LogCategory.WARM_POOL, error=str(e)
        )

    return UpdateTaskDefinitionResponse(
        status="success",
        active_task_def=task_def_arn,
        message="Task definition updated. Warm pool is being refreshed.",
    )


@router.post("/worker/pool/refresh", response_model=PoolCleanupResponse)
async def refresh_pool() -> PoolCleanupResponse:
    """
    Force refresh the entire warm pool by stopping all tasks and creating new ones.
    Useful when configuration changes require all runners to be recreated.

    Returns:
        Dictionary with refresh results
    """

    # Get current status
    before = await pool_status()

    # Stop all existing tasks (both idle and in-use)
    stopped_count = 0

    # Clear idle tasks
    idle_meta = await pool_service.list_idle_meta()
    for task in idle_meta:
        try:
            await stop_runner(task)
            stopped_count += 1
        except Exception:
            pass

    # Clear in-use tasks (they'll be recycled when sessions end)
    in_use_meta = await pool_service.list_in_use_meta()
    for task in in_use_meta:
        try:
            # Retire from pool without stopping (to avoid disrupting active sessions)
            await pool_service.retire(task.get("sessionId", ""))
        except Exception:
            pass

    # Wait a moment for tasks to terminate
    import asyncio

    await asyncio.sleep(2)

    # Recreate the pool with the desired size
    await scale_warm_pool(DESIRED_IDLE)

    # Get final status
    after = await pool_status()

    return PoolCleanupResponse(
        stopped_count=stopped_count,
        before=before,
        after=after,
        message=f"Refreshed pool: stopped {stopped_count} tasks, created {DESIRED_IDLE} new ones",
    )


@router.post("/worker/pool/health-check", response_model=PoolCleanupResponse)
async def health_check_pool() -> PoolCleanupResponse:
    """


    Manually trigger a warm pool health check to clean up disconnected runners.

    Returns:
        Dictionary with health check results
    """

    # Get status before
    before = await pool_status()

    # Clean up disconnected runners
    disconnected = await cleanup_disconnected_runners()

    # Clean up orphaned tasks
    orphaned = await cleanup_orphaned_tasks()

    # Get status after
    after = await pool_status()

    # Ensure minimum pool size
    if after["idle"] < DESIRED_IDLE:
        pass

        await scale_warm_pool(DESIRED_IDLE)
        after = await pool_status()

    return PoolCleanupResponse(
        before=before,
        after=after,
        cleaned={
            "disconnected": disconnected,
            "orphaned": orphaned,
            "total": disconnected + orphaned,
        },
        message=f"Health check complete: cleaned {disconnected + orphaned} runners",
    )


@router.post("/worker/emergency-cleanup", response_model=EmergencyCleanupResponse)
async def emergency_ecs_cleanup(
    current_user: SessionResponse = Depends(get_current_user),
) -> EmergencyCleanupResponse:
    """
    Emergency ECS task cleanup - removes all zombie tasks without active sessions.
    This is useful when hitting AWS vCPU limits.

    Requires admin privileges (Keystone org membership or @withkeystone.com email).

    Returns:
        Dictionary with cleanup results including number of tasks stopped
    """
    # Check admin privileges
    if (
        current_user.current_org.name != "Keystone"
        and not current_user.user.email.endswith("@withkeystone.com")
    ):
        pass

        raise HTTPException(
            status_code=403, detail="Not authorized for emergency cleanup"
        )

    logger.info(
        "Emergency ECS cleanup initiated",
        category=LogCategory.WARM_POOL,
        initiated_by=current_user.user.email,
    )

    try:
        # First, stop any existing pool reconciliation by disabling temporarily
        redis_client = await _get_redis()
        await redis_client.set(
            "pool:emergency_mode", "1", ex=300
        )  # 5 minute emergency mode

        # Import the enhanced cleanup functions
        from backend.app.features.worker.capacity_monitor import CapacityMonitor
        from backend.app.features.worker.ecs_utils import (
            aggressive_zombie_cleanup,
            enhanced_sync_pool_with_ecs,
        )

        # 1. Stop all warm pool tasks
        monitor = CapacityMonitor()
        stopped_pool = await monitor._stop_all_warm_pool_tasks()
        logger.info(
            "Emergency cleanup: stopped warm pool tasks",
            category=LogCategory.WARM_POOL,
            stopped_count=stopped_pool,
        )

        # 2. Aggressive zombie cleanup
        stopped_zombies = await aggressive_zombie_cleanup()
        logger.info(
            "Emergency cleanup: stopped zombie tasks",
            category=LogCategory.WARM_POOL,
            stopped_count=stopped_zombies,
        )

        # 3. Enhanced Redis-ECS sync
        sync_result = await enhanced_sync_pool_with_ecs()
        logger.info(
            "Emergency cleanup: sync result",
            category=LogCategory.WARM_POOL,
            sync_result=sync_result,
        )

        # 4. Trigger pool reconciliation to clean up the mess
        await redis_client.publish(
            "runner:burst_needed", json.dumps({"reconcile": True})
        )

        return EmergencyCleanupResponse(
            status="success",
            stopped_pool_tasks=stopped_pool,
            stopped_zombie_tasks=stopped_zombies,
            sync_result=sync_result,
            initiated_by=current_user.user.email,
            timestamp=datetime.utcnow().isoformat(),
        )
    except Exception as e:
        logger.error(
            "Emergency cleanup failed", category=LogCategory.WARM_POOL, error=str(e)
        )
        raise HTTPException(
            status_code=500, detail=f"Emergency cleanup failed: {str(e)}"
        ) from e


@router.get("/worker/capacity/status", response_model=CapacityStatusResponse)
async def get_capacity_status(
    current_user: SessionResponse = Depends(get_current_user),
) -> CapacityStatusResponse:
    """
    Get current vCPU capacity status and metrics.

    Returns:
        Current vCPU usage, limits, and pool status
    """
    from backend.app.container_manager import check_vcpu_availability

    try:
        # Get vCPU info
        vcpu_info = await check_vcpu_availability(settings.CLUSTER)

        # Get pool status
        pool = await pool_status()

        # Get recent alerts
        redis_client = await _get_redis()
        alerts = await redis_client.lrange("capacity:alerts", -10, -1)  # type: ignore[misc]
        recent_alerts = [json.loads(alert) for alert in alerts]

        return CapacityStatusResponse(
            vcpu=vcpu_info,
            pool=pool,
            recent_alerts=recent_alerts,
            thresholds={
                "warning": 80,
                "critical": 95,
            },
        )

    except Exception as e:
        logger.error(
            "Error getting capacity status",
            category=LogCategory.WARM_POOL,
            error=str(e),
        )
        raise HTTPException(
            status_code=500, detail=f"Failed to get capacity status: {str(e)}"
        ) from e


@router.get("/worker/capacity/history", response_model=CapacityHistoryResponse)
async def get_capacity_history(
    hours: int = Query(default=1, ge=1, le=24),
    current_user: SessionResponse = Depends(get_current_user),
) -> CapacityHistoryResponse:
    """
    Get capacity metrics history.

    Args:
        hours: Number of hours of history to retrieve (1-24)

    Returns:
        Historical capacity metrics
    """
    from backend.app.features.worker.capacity_monitor import capacity_monitor

    try:
        history = await capacity_monitor.get_capacity_history(hours)
        return CapacityHistoryResponse(
            hours=hours,
            metrics=history,
        )

    except Exception as e:
        logger.error(
            "Error getting capacity history",
            category=LogCategory.WARM_POOL,
            error=str(e),
        )
        raise HTTPException(
            status_code=500, detail=f"Failed to get capacity history: {str(e)}"
        ) from e


@router.websocket("/proxy")
async def ws_proxy(  # type: ignore[no-untyped-def]
    websocket: WebSocket,
    api_key: Optional[str] = Query(None),
    token: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """
    WebSocket endpoint for local CLI proxy connections.

    The CLI connects here and maintains a persistent connection.
    Studio can then route commands through this proxy to reach the local CLI.
    """
    # Authenticate using JWT token or API key
    try:
        auth_data = await get_cli_auth(api_key=api_key, token=token, db=db)
        org_id = auth_data["org_id"]
    except HTTPException as e:
        await websocket.close(code=1008, reason=e.detail)
        return

    await websocket.accept()
    # Pass the auth method for logging purposes
    auth_key = (
        api_key
        if auth_data["auth_method"] == "api_key"
        else f"jwt:{auth_data.get('user_id', 'unknown')}"
    )
    proxy_id = await proxy_manager.register_cli(websocket, auth_key, org_id)

    logger.info(
        "CLI proxy connected",
        category=LogCategory.API,
        proxy_id=proxy_id,
        org_id=org_id,
    )

    try:
        # Send initial connection confirmation
        await websocket.send_text(
            json.dumps(
                {
                    "type": "connected",
                    "proxyId": proxy_id,
                    "message": "Proxy connection established",
                }
            )
        )

        # Handle messages from CLI
        while True:
            try:
                message = await websocket.receive_json()
                await proxy_manager.handle_cli_message(proxy_id, message)
            except json.JSONDecodeError:
                logger.error("Invalid JSON from CLI proxy", category=LogCategory.API)

    except WebSocketDisconnect:
        logger.info(
            "CLI proxy disconnected", category=LogCategory.API, proxy_id=proxy_id
        )
    except Exception as e:
        logger.error("CLI proxy error", category=LogCategory.API, error=str(e))
    finally:
        await proxy_manager.unregister_cli(proxy_id)


@router.get("/proxy/available", response_model=AvailableProxiesResponse)
async def get_available_proxies(
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AvailableProxiesResponse:
    """Get list of available CLI proxies for the current organization."""
    org_id = str(user.current_org.id)
    proxies = await proxy_manager.get_available_proxies(org_id)

    return AvailableProxiesResponse(
        organization=user.current_org.name,
        proxies=proxies,
        count=len(proxies),
    )


@router.post("/proxy/session/{session_id}", response_model=AssignProxySessionResponse)
async def assign_proxy_session(
    session_id: str,
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AssignProxySessionResponse:
    """Assign a session to an available proxy for the organization."""
    org_id = str(user.current_org.id)
    proxy_id = await proxy_manager.assign_session_to_proxy(session_id, org_id)

    if not proxy_id:
        pass

        raise HTTPException(
            status_code=503,
            detail="No available CLI proxy for your organization. Please ensure keystone CLI is running with --proxy flag.",
        )

    return AssignProxySessionResponse(
        sessionId=session_id, proxyId=proxy_id, status="assigned"
    )


@router.get("/worker/pool/health")
async def get_pool_health(
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Get comprehensive health status of the warm pool.

    Returns real-time health metrics, alerts, and recommendations.
    """
    from backend.app.features.worker.pool_monitor import monitor

    try:
        health_status: Dict[str, Any] = await monitor.get_current_health_status()
        return health_status
    except Exception as e:
        logger.error(
            "Error getting pool health", category=LogCategory.WARM_POOL, error=str(e)
        )
        raise HTTPException(
            status_code=500, detail=f"Failed to get pool health: {str(e)}"
        ) from e


@router.get("/worker/pool/metrics")
async def get_pool_metrics(
    hours: int = Query(default=1, ge=1, le=24),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Get historical pool metrics.

    Args:
        hours: Number of hours of history to retrieve (1-24)

    Returns:
        Time series metrics for pool health monitoring
    """
    try:
        redis_client = await _get_redis()

        # Calculate time range
        current_time = time.time()
        start_time = current_time - (hours * 3600)

        # Get metrics from Redis sorted set
        metrics_raw = await redis_client.zrangebyscore(
            "warm_pool:metrics:history", start_time, current_time, withscores=True
        )

        # Parse metrics
        metrics = []
        for metric_json, _timestamp in metrics_raw:
            try:
                metric = json.loads(metric_json)
                metrics.append(metric)
            except Exception:
                continue

        return {
            "hours": hours,
            "count": len(metrics),
            "metrics": metrics,
            "current_time": datetime.utcnow().isoformat(),
        }

    except Exception as e:
        logger.error(
            "Error getting pool metrics", category=LogCategory.WARM_POOL, error=str(e)
        )
        raise HTTPException(
            status_code=500, detail=f"Failed to get pool metrics: {str(e)}"
        ) from e


@router.get("/worker/pool/alerts")
async def get_pool_alerts(
    limit: int = Query(default=50, ge=1, le=100),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Get recent pool health alerts.

    Args:
        limit: Maximum number of alerts to return (1-100)

    Returns:
        List of recent alerts with details
    """
    try:
        redis_client = await _get_redis()

        # Get recent alerts
        alerts_raw: list[bytes] = await redis_client.lrange("warm_pool:alerts", 0, limit - 1)  # type: ignore[misc]
        alerts = [json.loads(alert) for alert in alerts_raw]

        # Group by type for summary
        alert_summary = {}
        for alert in alerts:
            alert_type = alert.get("type", "unknown")
            if alert_type not in alert_summary:
                pass

                alert_summary[alert_type] = 0
            alert_summary[alert_type] += 1

        return {
            "count": len(alerts),
            "alerts": alerts,
            "summary": alert_summary,
            "timestamp": datetime.utcnow().isoformat(),
        }

    except Exception as e:
        logger.error(
            "Error getting pool alerts", category=LogCategory.WARM_POOL, error=str(e)
        )
        raise HTTPException(
            status_code=500, detail=f"Failed to get pool alerts: {str(e)}"
        ) from e
