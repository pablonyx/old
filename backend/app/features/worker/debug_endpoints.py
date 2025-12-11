"""Debug endpoints for warm pool monitoring."""

import time
from typing import Any, Dict, List

from fastapi import APIRouter

from backend.app.features.worker import pool_service

router = APIRouter()


@router.get("/api/v1/worker/debug/pool-state")
async def get_detailed_pool_state() -> Dict[str, Any]:
    """Get detailed warm pool state for debugging."""
    # Get all pool entries
    idle_meta = await pool_service.list_idle_meta()
    in_use_meta = await pool_service.list_in_use_meta()

    # Get counts
    idle_count = len(idle_meta)
    in_use_count = len(in_use_meta)

    # Format idle sessions (first 5)
    idle_sessions = []
    for data in idle_meta[:5]:
        try:
            idle_sessions.append(
                {
                    "sessionId": data.get("sessionId"),
                    "container_id": data.get("container_id"),
                    "taskArn": data.get("taskArn", "")[:50] + "...",
                }
            )
        except Exception:
            idle_sessions.append({"error": "invalid_data"})

    # Format in-use sessions
    in_use_sessions = []
    for data in in_use_meta:
        try:
            in_use_sessions.append(
                {
                    "sessionId": data.get("sessionId"),
                    "warm_runner_id": data.get("warm_runner_id"),
                    "container_id": data.get("container_id"),
                    "taskArn": data.get("taskArn", "")[:50] + "...",
                }
            )
        except Exception:
            in_use_sessions.append({"error": "invalid_data"})

    return {
        "counts": {
            "idle": idle_count,
            "in_use": in_use_count,
            "total": idle_count + in_use_count,
        },
        "idle_sessions": idle_sessions,
        "in_use_sessions": in_use_sessions,
        "timestamp": time.time(),
    }


@router.get("/api/v1/worker/debug/watch-pool/{seconds}")
async def watch_pool_changes(seconds: int = 10) -> List[Dict[str, Any]]:
    """Watch pool changes for N seconds."""
    import asyncio
    import time

    changes = []
    start_time = time.time()

    # Get initial state
    idle_meta = await pool_service.list_idle_meta()
    in_use_meta = await pool_service.list_in_use_meta()
    last_idle = len(idle_meta)
    last_in_use = len(in_use_meta)

    changes.append(
        {
            "time": 0,
            "event": "start",
            "idle": last_idle,
            "in_use": last_in_use,
            "total": last_idle + last_in_use,
        }
    )

    # Watch for changes
    while time.time() - start_time < seconds:
        await asyncio.sleep(0.5)

        idle_meta = await pool_service.list_idle_meta()
        in_use_meta = await pool_service.list_in_use_meta()
        current_idle = len(idle_meta)
        current_in_use = len(in_use_meta)

        if current_idle != last_idle or current_in_use != last_in_use:
            changes.append(
                {
                    "time": round(time.time() - start_time, 1),
                    "event": "change",
                    "idle": current_idle,
                    "in_use": current_in_use,
                    "total": current_idle + current_in_use,
                    "idle_delta": current_idle - last_idle,
                    "in_use_delta": current_in_use - last_in_use,
                }
            )

            last_idle = current_idle
            last_in_use = current_in_use

    return changes
