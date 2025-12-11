"""Worker endpoints with horizontal scaling support."""

import json
import os
import uuid
from typing import Any, Dict, Optional

import redis.asyncio as redis
from fastapi import APIRouter, Depends, HTTPException, Query, Request, WebSocket
from fastapi.responses import JSONResponse
from fastapi.websockets import WebSocketDisconnect
from sqlalchemy.orm import Session

from backend.app.container_manager import stop_runner
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.db import get_db
from backend.app.core.steps import get_schema, get_step_metadata
from backend.app.dependencies import get_current_user
from backend.app.features.users.schemas import SessionResponse
from backend.app.features.worker import pool_service
from backend.app.features.worker.proxy import proxy_manager
from backend.app.features.worker.schemas import (
    SchemaDefinition,
    StepMetadataItem,
    StepsMetaSchema,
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

# Import new handlers from startup module
from backend.app.features.worker.startup import (
    handle_control_websocket,
    handle_steps_websocket,
)
from backend.app.features.worker.types import ConnectionType
from backend.app.features.worker.ws_registry import registry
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

    try:
        # Get session ID from query params if provided
        session_id = request.query_params.get("sid")

        # Read request body if present (for startUrl and test files)
        body = {}
        try:
            pass
            if request.headers.get("content-type") == "application/json":
                pass
                body = await request.json()
            else:
                pass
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
                    # Debug: Check if auth module has AUTH_SAVE_CONTEXT step
                    from backend.app.features.tests.crud import get_test_case

                    auth_module = get_test_case(db, test_data.auth_module_id)
                    if auth_module:
                        pass
                        if hasattr(auth_module, "steps") and auth_module.steps:
                            pass
                            for _i, step in enumerate(auth_module.steps):
                                step_type = step.get("type", "Unknown")
                                if step_type == "AUTH_SAVE_CONTEXT":
                                    pass
                        else:
                            pass
                    auth_context = get_auth_context_for_test(db, test_data.id)
                    if auth_context:
                        pass
                        if "expected_redirect_url" in auth_context:
                            pass
                    else:
                        pass
        # Check if this is a reconnection attempt
        existing_session = await get_session_metadata(session_id)
        if existing_session:
            pass
            # Handle recovery logic

        # Determine final URL to use
        final_url = None
        if base_url_from_test:
            pass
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


@router.get("/worker/pool/debug", response_model=Dict[str, Any])
async def debug_pool_state() -> Dict[str, Any]:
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
            idle_tasks.append(
                {
                    "session_id": task.get("sessionId"),
                    "container_id": task.get("container_id"),
                    "task_arn": task.get("taskArn"),
                    "devtools_url": task.get("devToolsUrl"),
                }
            )
        except Exception:
            idle_tasks.append({"error": "Failed to parse task data", "raw": str(task)})

    # Get all in-use tasks
    in_use_meta = await pool_service.list_in_use_meta()
    in_use_tasks = []
    for task in in_use_meta:
        try:
            in_use_tasks.append(
                {
                    "session_id": task.get("sessionId"),
                    "container_id": task.get("container_id"),
                    "task_arn": task.get("taskArn"),
                    "devtools_url": task.get("devToolsUrl"),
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
                }
            )
        except Exception:
            sessions.append(
                {"session_id": session_id, "error": "Failed to parse session data"}
            )

    return {
        "status": status,
        "idle_tasks": idle_tasks,
        "in_use_tasks": in_use_tasks,
        "active_sessions": sessions,
    }


@router.post("/worker/pool/cleanup", response_model=Dict[str, Any])
async def cleanup_pool() -> Dict[str, Any]:
    """
    Force cleanup of orphaned tasks in the warm pool.

    Returns:
        Dictionary with cleanup results
    """
    before = await pool_status()
    recycled = await cleanup_orphaned_tasks()
    after = await pool_status()

    return {"recycled_count": recycled, "before": before, "after": after}


@router.get("/worker/{session_id}/files", response_model=Dict[str, Any])
async def check_session_files(session_id: str) -> Dict[str, Any]:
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
        return {"status": "session_not_found", "session_id": session_id}

    # Check for pending files
    redis_client = await _get_redis()
    files_json = await redis_client.get(f"session:{session_id}:files")
    if not files_json:
        pass
        return {
            "status": "no_files",
            "session_id": session_id,
            "message": "No files associated with this session",
        }

    files = json.loads(files_json)
    return {
        "status": "files_pending",
        "session_id": session_id,
        "count": len(files),
        "files": [
            {
                "id": f["id"],
                "filename": f["filename"],
                "size": f["size"],
                "content_type": f["content_type"],
            }
            for f in files
        ],
    }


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

    try:
        await websocket.accept()
        await handle_control_websocket(websocket, session_id)
    except Exception as e:
        logger.error(
            "Control WebSocket error",
            category=LogCategory.WORKER,
            session_id=session_id,
            error=str(e),
            error_type=type(e).__name__,
            exc_info=True,
        )
        raise


@router.get("/connection-status/{session_id}")
async def get_connection_status(session_id: str) -> dict[str, Any]:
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
        pass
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
        pass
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
        pass
        is_local = control_conn.process_id == registry.process_id

    return {
        "session_id": session_id,
        "has_agent": control_conn is not None,
        "agent_process": control_conn.process_id if control_conn else None,
        "is_local": is_local,
        "has_heartbeat": bool(heartbeat_exists),
        "session_exists": bool(session_exists),
        "step_connections": step_count,
        "current_process": process_info,
    }


@router.websocket("/ws/steps/{session_id}")
async def ws_steps(websocket: WebSocket, session_id: str) -> None:
    """
    WebSocket endpoint for the steps channel (Studio frontend).

    Args:
        websocket: The WebSocket connection
        session_id: The session ID
    """
    await websocket.accept()
    await handle_steps_websocket(websocket, session_id)


@router.post("/update-task-definition")
async def update_active_task_definition(
    task_def_arn: str,
    current_user: SessionResponse = Depends(get_current_user),
) -> dict[str, Any]:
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
            "Failed to refresh warm pool",
            category=LogCategory.WARM_POOL,
            error=str(e),
            error_type=type(e).__name__,
        )

    return {
        "status": "success",
        "active_task_def": task_def_arn,
        "message": "Task definition updated. Warm pool is being refreshed.",
    }


@router.post("/worker/pool/refresh", response_model=Dict[str, Any])
async def refresh_pool() -> Dict[str, Any]:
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

    return {
        "stopped_count": stopped_count,
        "before": before,
        "after": after,
        "message": f"Refreshed pool: stopped {stopped_count} tasks, created {DESIRED_IDLE} new ones",
    }


@router.post("/worker/pool/health-check", response_model=Dict[str, Any])
async def health_check_pool() -> Dict[str, Any]:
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

    return {
        "before": before,
        "after": after,
        "cleaned": {
            "disconnected": disconnected,
            "orphaned": orphaned,
            "total": disconnected + orphaned,
        },
        "message": f"Health check complete: cleaned {disconnected + orphaned} runners",
    }


@router.get("/worker/registry/status", response_model=Dict[str, Any])
async def get_registry_status() -> Dict[str, Any]:
    """
    Get the current status of the WebSocket registry.

    Returns:
        Dictionary with registry metrics and connection details
    """
    # Get registry metrics
    metrics = await registry.get_metrics()

    # Get healthy processes
    processes = await registry.get_healthy_processes()

    # Get router metrics
    # router_metrics = await router.get_metrics()  # type: ignore[attr-defined]
    router_metrics: Dict[str, Any] = {}

    return {
        "registry": {
            "process_id": registry.process_id,
            "metrics": metrics,
            "healthy_processes": [
                {
                    "process_id": p.process_id,
                    "hostname": p.hostname,
                    "connection_count": p.connection_count,
                    "last_heartbeat": p.last_heartbeat.isoformat(),
                    "memory_usage": p.memory_usage,
                    "cpu_usage": p.cpu_usage,
                }
                for p in processes
            ],
        },
        "router": router_metrics,
    }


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
        category=LogCategory.WORKER,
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
                logger.error(
                    "Invalid JSON from CLI proxy",
                    category=LogCategory.WORKER,
                    proxy_id=proxy_id,
                )

    except WebSocketDisconnect:
        logger.info(
            "CLI proxy disconnected", category=LogCategory.WORKER, proxy_id=proxy_id
        )
    except Exception as e:
        logger.error(
            "CLI proxy error",
            category=LogCategory.WORKER,
            proxy_id=proxy_id,
            error=str(e),
            error_type=type(e).__name__,
            exc_info=True,
        )
    finally:
        await proxy_manager.unregister_cli(proxy_id)


@router.get("/proxy/available")
async def get_available_proxies(
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Get list of available CLI proxies for the current organization."""
    org_id = str(user.current_org.id)
    proxies = await proxy_manager.get_available_proxies(org_id)

    return {
        "organization": user.current_org.name,
        "proxies": proxies,
        "count": len(proxies),
    }


@router.post("/proxy/session/{session_id}")
async def assign_proxy_session(
    session_id: str,
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Assign a session to an available proxy for the organization."""
    org_id = str(user.current_org.id)
    proxy_id = await proxy_manager.assign_session_to_proxy(session_id, org_id)

    if not proxy_id:
        pass
        raise HTTPException(
            status_code=503,
            detail="No available CLI proxy for your organization. Please ensure keystone CLI is running with --proxy flag.",
        )

    return {"sessionId": session_id, "proxyId": proxy_id, "status": "assigned"}
