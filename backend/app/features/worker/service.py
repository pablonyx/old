"""Worker service module with horizontal scaling support.

This is the updated version that uses WebSocket registry and router
for horizontal scaling across multiple processes.

RECENT FIXES (for warm pool "Initializing browser forever" issue):
==================================================================
1. Increased GRACE_PERIOD_SECONDS from 45 to 120 seconds to allow mapping stabilization
2. Fixed cleanup_disconnected_runners() to check mappings when determining if a runner has active connections
3. Fixed health check to be less aggressive about removing "excess" runners (3x instead of 2x threshold)
4. Added connection verification before removing any runners in health check
5. Added WebSocket connection checks for in-use runners before removing them for missing heartbeats

Note: Frame routing fixes need to be applied in service_handlers.py as well.

DIAGNOSTIC LOGGING GUIDE FOR STUDIO SESSION DEATHS:
===================================================
Look for these log patterns to diagnose why runners are shutting down:

1. HEALTH CHECK FAILURES:
   - "[HEALTH CHECK] ❌❌❌ Runner {id} FAILED health check after N attempts"
   - Shows total time waited and why no connection was found

2. CLEANUP TERMINATIONS:
   - "[CLEANUP] ❌ Runner {id} has no active connection"
   - "[CLEANUP] ❌ Runner {id} has stale heartbeat"
   - Shows exact reason (age, heartbeat, WebSocket) for termination

3. PERIODIC HEALTH CHECK TIMING:
   - "[HEALTH CHECK] ⏰ Running periodic health check at {timestamp}"
   - Shows when cleanup runs (every 60s by default)

4. WARM POOL ASSIGNMENT:
   - "[START WORKER] Found warm runner: {id}"
   - "[POOL] 🏥 Starting health check for warm runner"
   - Shows if initial health check passes/fails

Key issue: If cleanup runs ~60s after session start and terminates a runner
that failed initial health check, increase max_attempts in _wait_for_runner_health()
"""

import asyncio
import base64
import json
import os
import time
import uuid
from datetime import datetime
from typing import Any, Dict, Optional, cast

import redis.asyncio as redis
from fastapi import WebSocket
from fastapi.websockets import WebSocketState
from redis.asyncio import Redis
from sqlalchemy.orm import Session

from backend.app.container_manager import start_runner, stop_runner
from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.runs.service import determine_auth_strategy
from backend.app.features.studio.recording_processor import (
    RecordedEvent,
    RecordingProcessor,
)
from backend.app.features.tests.models import TestCase
from backend.app.features.worker.pool_service import (
    list_in_use_meta,
    retire,
)
from backend.app.features.worker.types import (
    AuthContext,
    ConnectionType,
    CountECSTasksResult,
    ECSTaskCount,
    ECSTaskCountError,
    FileMetadata,
    FileProvisionData,
    FileToSend,
    GetSessionMetadataResult,
    LeaseIdleResult,
    LocalDevResponse,
    PoolScaleResult,
    PoolStatus,
    PoolSyncError,
    PoolSyncResult,
    ProvisionCommand,
    RestartWorkerResult,
    RunnerMetadata,
    SessionMetadata,
    StartWorkerResult,
    StopWorkerResult,
    SyncPoolWithECSResult,
)
from backend.app.features.worker.ws_registry import registry
from backend.app.features.worker.ws_router import (
    MessagePriority,
    WebSocketRouter,
    router,
)
from backend.app.redis_client import get_redis

logger = get_logger(__name__)


async def _register_mapping(
    warm_id: str, real_id: str, redis_client: redis.Redis
) -> None:
    """Persist bidirectional mappings in Redis."""
    logger.info(
        "Creating warm pool mapping",
        category=LogCategory.WARM_POOL,
        warm_id=warm_id,
        consumer_id=real_id,
        operation="register_mapping",
    )

    await redis_client.set(f"runner:warm2ws:{warm_id}", real_id, ex=3600)
    await redis_client.set(f"runner:ws2warm:{real_id}", warm_id, ex=3600)
    # Update in-memory mappings in router
    router._session_mappings[warm_id] = real_id  # Forward
    if not hasattr(router, "_reverse_mappings"):
        router._reverse_mappings = {}
    if real_id not in router._reverse_mappings:
        router._reverse_mappings[real_id] = set()
    router._reverse_mappings[real_id].add(warm_id)  # Reverse
    logger.info(
        "Registered bidirectional mapping",
        category=LogCategory.WARM_POOL,
        warm_id=warm_id,
        real_id=real_id,
    )


async def _target_channels(session_id: str, redis_client: redis.Redis) -> list[str]:
    """Resolve session ID to target channels, translating to warm ID if needed."""
    warm_id = await redis_client.get(f"runner:ws2warm:{session_id}")
    if warm_id:
        return [f"ws:router:{warm_id}:control"]
    return [f"ws:router:{session_id}:control"]


async def _cleanup_mappings(session_id: str, redis_client: redis.Redis) -> None:
    """Clean up all mappings for a session."""
    logger.info(
        "Starting mapping cleanup",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
    )

    # Check all possible mappings before cleanup
    warm_id = await redis_client.get(f"runner:ws2warm:{session_id}")
    warm2ws = await redis_client.get(f"runner:warm2ws:{warm_id}") if warm_id else None
    reverse_mapping_exists = await redis_client.exists(
        f"session_mapping_reverse:{session_id}"
    )
    reverse_members = (
        await redis_client.smembers(f"session_mapping_reverse:{session_id}")
        if reverse_mapping_exists
        else set()
    )

    logger.info(
        "Mapping state before cleanup",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
        warm_id=warm_id,
        warm2ws=warm2ws,
        reverse_mapping_exists=reverse_mapping_exists,
        reverse_members=list(reverse_members) if reverse_members else [],
    )

    if warm_id:
        # Delete forward mappings
        await redis_client.delete(f"runner:warm2ws:{warm_id}")
        await redis_client.delete(f"runner:ws2warm:{session_id}")

        # Clean router in-memory mappings
        router._session_mappings.pop(warm_id, None)
        if (
            hasattr(router, "_reverse_mappings")
            and session_id in router._reverse_mappings
        ):
            router._reverse_mappings[session_id].discard(warm_id)
            if not router._reverse_mappings[session_id]:
                del router._reverse_mappings[session_id]

        logger.info(
            "Deleted warm2ws and ws2warm mappings",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            warm_id=warm_id,
        )

    # CRITICAL: Check if we're missing cleanup of session_mapping_reverse
    if reverse_mapping_exists:
        logger.warning(
            "Session reverse mapping exists but not being cleaned up",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            members=list(reverse_members),
        )
        # TODO: Should we clean this up here?
        # await redis_client.delete(f"session_mapping_reverse:{session_id}")

    logger.info(
        "Mapping cleanup complete",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
    )


# Helper to get Redis client for current event loop
async def _get_redis_client() -> Redis:
    """Get Redis client for current event loop."""
    client: Redis = await get_redis()
    return client


# Helper to get Redis client (for backward compatibility)
async def _redis() -> Redis:
    """Get Redis client - shorter alias."""
    return await _get_redis_client()


# Redis pub/sub channel for cross-process WebSocket messages
AGENT_CHANNEL_PREFIX = "agent:ws:"

# Warm-pool bookkeeping (Redis keeps state across processes)
WARM_IDLE_KEY = "warm_pool:idle"  # LIST  (FIFO of idle runner meta)
WARM_INUSE_KEY = "warm_pool:in_use"  # SET   (JSON blobs of leased meta)
POOL_TTL = 12 * 60 * 60  # keep idle tasks for max 12 h
ENSURE_IDLE_THROTTLE_KEY = "warm_pool:last_ensure_idle"
ENSURE_IDLE_THROTTLE_SECONDS = (
    30  # Don't call _ensure_idle more than once per 30 seconds
)

# Health check settings
HEALTH_CHECK_KEY = "warm_pool:last_health_check"
HEALTH_CHECK_INTERVAL = (
    60  # Check every 60 seconds (reduced from 300 for more aggressive cleanup)
)
RUNNER_HEARTBEAT_KEY = "runner:heartbeat:"  # Prefix for runner heartbeats
RUNNER_HEARTBEAT_TTL = 90  # Runner considered dead if no heartbeat for 90 seconds

# Auto-termination settings
RUNNER_MAX_AGE = settings.WARM_POOL_MAX_AGE  # Use from config
RUNNER_START_TIME_KEY = "runner:start_time:"  # Prefix for runner start times

# Grace period for newly leased runners
GRACE_PERIOD_SECONDS = 120  # Wait this long after leasing before considering stale (increased to allow mapping stabilization)

# Minimum number of idle runners we want to keep warm at all times.
DESIRED_IDLE = settings.WARM_POOL_SIZE  # Use from config


# Helper: Redis key builder
def rkey(session_id: str) -> str:
    """Build a Redis key for the session."""
    return f"session:{session_id}"


# TTL for Redis keys
TTL = 3600  # seconds - keeps Redis tidy if a pod crashes


# Recording processor storage in Redis
class RedisRecordingProcessor:
    """Redis-backed recording processor for horizontal scaling."""

    def __init__(self, session_id: str):
        self.session_id = session_id
        self.redis_key = f"recording:processor:{session_id}"
        self._processor: Optional[RecordingProcessor] = None

    async def get_processor(self) -> RecordingProcessor:
        """Get or create the recording processor."""
        if self._processor is None:
            # Create send function that uses router
            async def send_to_fans(message: str) -> None:
                await router.send_message(
                    self.session_id,
                    ConnectionType.STEPS,
                    {"raw": message},
                    MessagePriority.HIGH,
                )

            self._processor = RecordingProcessor(send_to_fans)

            # Load state from Redis if exists
            redis_client = await _redis()
            state_data = await redis_client.get(self.redis_key)
            if state_data:
                # Restore state (implement if needed)
                pass

        return self._processor

    async def process_event(self, event: RecordedEvent) -> None:
        """Process a recording event."""
        processor = await self.get_processor()
        await processor.process_event(event)

        # Save state to Redis
        await self._save_state()

    async def flush_pending_merges(self) -> None:
        """Flush pending merges."""
        processor = await self.get_processor()
        await processor.flush_pending_merges()
        await self._save_state()

    async def clear(self) -> None:
        """Clear the processor."""
        if self._processor:
            self._processor.clear()
        redis_client = await _redis()
        await redis_client.delete(self.redis_key)

    async def _save_state(self) -> None:
        """Save processor state to Redis."""
        # Implement state serialization if needed
        pass


# Global recording processor cache
_recording_processors: Dict[str, RedisRecordingProcessor] = {}


async def get_recording_processor(session_id: str) -> RedisRecordingProcessor:
    """Get or create a recording processor for a session."""
    if session_id not in _recording_processors:
        _recording_processors[session_id] = RedisRecordingProcessor(session_id)
    return _recording_processors[session_id]


async def _prepare_test_files(
    test_slug: str, org_id: int, db: Session
) -> FileProvisionData:
    """
    Prepare test files for provisioning to the runner.

    Args:
        test_slug: The test slug
        org_id: The organization ID
        db: Database session

    Returns:
        Dictionary with file metadata or None if no files
    """
    from backend.app.features.tests.crud import get_test_case_by_slug

    logger.info(
        "Looking up test for file preparation",
        category=LogCategory.WORKER,
        test_slug=test_slug,
        org_id=org_id,
    )

    # Get the test case
    test_case = get_test_case_by_slug(db, org_id, test_slug)
    if not test_case:
        logger.info(
            "Test not found for file preparation",
            category=LogCategory.WORKER,
            test_slug=test_slug,
        )
        return FileProvisionData(files=[])

    logger.info(
        "Found test for file preparation",
        category=LogCategory.WORKER,
        test_name=test_case.name,
        test_id=test_case.id,
        file_reference_count=len(test_case.file_references),
    )

    # Get associated files through file_references
    files = []
    for i, file_ref in enumerate(test_case.file_references):
        logger.info(
            "Processing file reference",
            category=LogCategory.WORKER,
            ref_index=i + 1,
            file_id=file_ref.file_id,
        )

        # Get the actual file data from the reference
        test_file = file_ref.file
        if test_file:
            file_metadata = FileMetadata(
                id=str(test_file.id),
                filename=test_file.file_name,
                size=test_file.size_bytes,
                content_type=test_file.content_type,
                s3_key=test_file.s3_key,
            )
            files.append(file_metadata)
            logger.info(
                "Added file to provision list",
                category=LogCategory.WORKER,
                filename=test_file.file_name,
                size_bytes=test_file.size_bytes,
                content_type=test_file.content_type,
            )

    logger.info(
        "File preparation complete", category=LogCategory.WORKER, total_files=len(files)
    )
    return FileProvisionData(files=files)


async def cleanup_disconnected_runners() -> int:
    """
    Clean up runners that have disconnected unexpectedly or exceeded max age.

    Returns:
        Number of runners cleaned up
    """
    redis_client = await _redis()
    logger.info(
        "Starting runner cleanup",
        category=LogCategory.WARM_POOL,
        timestamp=time.time(),
        worker_id=os.getpid(),
        function="cleanup_disconnected_runners",
    )

    # Log who called this function
    import traceback

    stack = traceback.extract_stack()
    caller = stack[-2] if len(stack) > 1 else None
    if caller:
        logger.info(
            "Cleanup called from",
            category=LogCategory.WARM_POOL,
            caller_file=caller.filename,
            caller_line=caller.lineno,
            caller_function=caller.name,
        )
    cleaned = 0
    current_time = time.time()

    # Safety check: Get current pool size
    pool_status_before = await pool_status()
    total_before = pool_status_before["idle"] + pool_status_before["in_use"]
    logger.info(
        "Pool status before cleanup",
        category=LogCategory.WARM_POOL,
        idle=pool_status_before["idle"],
        in_use=pool_status_before["in_use"],
        total=total_before,
    )

    # Get all idle tasks via centralized listing
    from backend.app.features.worker.pool_service import (
        list_idle_meta as pool_list_idle,
    )

    idle_tasks = [json.dumps(m) for m in await pool_list_idle()]
    valid_tasks = []

    for task_json in idle_tasks:
        try:
            task = json.loads(task_json)
            session_id = task.get("sessionId")
            logger.info(
                "Checking idle runner",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
            )

            # Check runner age first
            start_time_key = f"{RUNNER_START_TIME_KEY}{session_id}"
            start_time_str = await redis_client.get(start_time_key)
            runner_age = None
            if start_time_str:
                runner_age = current_time - float(start_time_str)
                logger.info(
                    "Runner age check",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    age_minutes=round(runner_age / 60, 1),
                    max_age_minutes=round(RUNNER_MAX_AGE / 60, 0),
                )
                if runner_age > RUNNER_MAX_AGE:
                    logger.warning(
                        "Runner exceeded max age, terminating",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                        age_minutes=round(runner_age / 60, 1),
                        max_age_minutes=round(RUNNER_MAX_AGE / 60, 0),
                    )
                    await stop_runner(task)
                    await redis_client.delete(start_time_key)
                    await redis_client.delete(f"{RUNNER_HEARTBEAT_KEY}{session_id}")
                    cleaned += 1
                    continue
            else:
                logger.info(
                    "Runner age unknown",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    reason="no_start_time_recorded",
                )

            # Check if runner has recent heartbeat
            heartbeat_key = f"{RUNNER_HEARTBEAT_KEY}{session_id}"
            last_heartbeat = await redis_client.get(heartbeat_key)

            logger.info(
                "Checking runner heartbeat",
                category=LogCategory.WARM_POOL,
                runner_id=session_id,
                heartbeat_key=heartbeat_key,
                heartbeat_found=last_heartbeat is not None,
            )

            # WARM POOL DEBUG LOGGING
            logger.info(
                "Cleanup heartbeat check",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
                is_warm_pool=session_id.startswith("warm-"),
                heartbeat_exists=last_heartbeat is not None,
                heartbeat_key=heartbeat_key,
            )

            if last_heartbeat:
                heartbeat_age = current_time - float(last_heartbeat)
                logger.info(
                    "Heartbeat age",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    heartbeat_age_seconds=round(heartbeat_age),
                    ttl_seconds=RUNNER_HEARTBEAT_TTL,
                )
                if heartbeat_age > RUNNER_HEARTBEAT_TTL:
                    logger.warning(
                        "Removing runner with stale heartbeat",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                        heartbeat_age_seconds=round(heartbeat_age),
                        ttl_seconds=RUNNER_HEARTBEAT_TTL,
                        reason="stale_heartbeat",
                    )
                    await stop_runner(task)
                    await redis_client.delete(start_time_key)
                    cleaned += 1
                    continue
            else:
                logger.info(
                    "No heartbeat found",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                )

            # Check WebSocket connection status via registry
            # Use the new has_connection method that checks both direct and mapped connections
            has_active_connection = await registry.has_connection(
                session_id, ConnectionType.CONTROL
            )

            # WARM POOL DEBUG LOGGING
            logger.info(
                "Cleanup connection check",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
                has_active_connection=has_active_connection,
                checking_via_registry=True,
            )

            # NEW: Also check via mappings for warm runners
            if not has_active_connection:
                # Check both old-style and new-style mappings
                if session_id.startswith("warm-"):
                    # Check old-style mapping
                    mapping_key = f"session_mapping:{session_id}"
                    mapped_id = await redis_client.get(mapping_key)
                    if mapped_id:
                        logger.info(
                            "Found old mapping",
                            category=LogCategory.WARM_POOL,
                            session_id=session_id,
                            mapped_id=mapped_id,
                        )
                        has_active_connection = await registry.has_connection(
                            mapped_id, ConnectionType.CONTROL
                        )

                    # Check new-style mapping
                    if not has_active_connection:
                        real_id = await redis_client.get(f"runner:warm2ws:{session_id}")
                        if real_id:
                            logger.info(
                                "Found new mapping",
                                category=LogCategory.WARM_POOL,
                                session_id=session_id,
                                real_id=real_id,
                            )
                            has_active_connection = await registry.has_connection(
                                real_id, ConnectionType.CONTROL
                            )
                else:
                    # For real session IDs, check if they have a warm mapping
                    warm_id = await redis_client.get(f"runner:ws2warm:{session_id}")
                    if warm_id:
                        logger.info(
                            "Found reverse mapping",
                            category=LogCategory.WARM_POOL,
                            session_id=session_id,
                            warm_id=warm_id,
                        )
                        has_active_connection = await registry.has_connection(
                            warm_id, ConnectionType.CONTROL
                        )

                if has_active_connection:
                    logger.info(
                        "Found active connection via mapping",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                    )

            if not has_active_connection:
                # Add grace period for new runners
                if runner_age and runner_age < 120:  # 2 minute grace period
                    logger.info(
                        "No connection found but runner is new, giving grace period",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                        age_seconds=round(runner_age),
                        grace_seconds=120,
                    )
                    valid_tasks.append(task_json)
                    continue

                age_str = (
                    f"{runner_age/60:.1f}" if runner_age is not None else "unknown"
                )
                logger.warning(
                    "No connection found for runner",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    age_minutes=age_str,
                    has_mapping="mapped_id" in locals() and mapped_id is not None,
                )

                # WARM POOL DEBUG LOGGING
                logger.info(
                    "No connection found, would normally remove",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    is_warm_pool=session_id.startswith("warm-"),
                    age_minutes=age_str,
                    has_heartbeat=last_heartbeat is not None,
                    would_remove=True,
                    reason="no_active_connection",
                )

                logger.info(
                    "Runner has no active connection",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    age_minutes=age_str,
                    has_active_connection=False,
                    checked_direct_and_mapped=True,
                    also_checked_mapped_id="mapped_id" in locals()
                    and session_id.startswith("warm-")
                    and mapped_id,
                    preserved_for_investigation=True,
                    normally_would_remove=True,
                )
                valid_tasks.append(task_json)  # Keep it for now
                continue
            else:
                logger.debug(
                    "WebSocket: Active connection found (direct or mapped)",
                    category=LogCategory.WARM_POOL,
                )

            # Task is valid - mark as recently verified
            logger.info(
                "Runner is healthy, keeping in pool",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
            )
            valid_tasks.append(task_json)
            await redis_client.set(
                f"runner:last_verified:{session_id}", str(current_time), ex=60
            )

        except Exception as e:
            logger.error(
                "Error processing task during cleanup",
                category=LogCategory.WARM_POOL,
                error=str(e),
            )
            cleaned += 1

    # Update the idle list by removing invalid tasks individually
    # CRITICAL FIX: Don't wipe the entire pool! Remove invalid tasks one by one
    if cleaned > 0:
        logger.info(
            "Cleaning idle pool",
            category=LogCategory.WARM_POOL,
            cleaned=cleaned,
            remaining=len(valid_tasks),
        )
        # Remove each invalid task via centralized retire
        from backend.app.features.worker.pool_service import retire as pool_retire

        for task_json in idle_tasks:
            if task_json not in valid_tasks:
                try:
                    task = json.loads(task_json)
                    sid = task.get("sessionId")
                    if sid:
                        await pool_retire(sid)
                        logger.info(
                            "Removed invalid task from idle pool",
                            category=LogCategory.WARM_POOL,
                            session_id=sid,
                        )
                except Exception:
                    # Best-effort: skip if malformed
                    pass

        if not valid_tasks:
            # All tasks were invalid - this is suspicious, log a warning
            logger.error(
                "All idle runners failed validation",
                category=LogCategory.WARM_POOL,
                total_checked=len(idle_tasks),
                all_failed=True,
                message="This might indicate a systemic issue. Pool is now empty but was not deleted entirely. Manual intervention may be required.",
            )

    # Check in-use runners for disconnections
    in_use_meta_list = await list_in_use_meta()
    in_use_sessions = [json.dumps(meta) for meta in in_use_meta_list]
    logger.info(
        "Starting in-use pool check",
        category=LogCategory.WARM_POOL,
        checking_count=len(in_use_sessions),
        worker_id=os.getpid(),
        timestamp=time.time(),
    )
    for session_json in in_use_sessions:
        try:
            # Parse the JSON to get the actual session metadata
            session_meta = json.loads(session_json)
            session_id = session_meta.get("sessionId")
            if not session_id:
                logger.info(
                    "Invalid in-use entry found, removing",
                    category=LogCategory.WARM_POOL,
                    session_json=session_json,
                    worker_id=os.getpid(),
                    timestamp=time.time(),
                )
                # Use pool_service to remove invalid entry
                session_id_to_retire = session_meta.get("sessionId", "")
                if session_id_to_retire:
                    await retire(session_id_to_retire)
                logger.info(
                    "Invalid entry removed via pool_service",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id_to_retire,
                )
                cleaned += 1
                continue

            # CRITICAL FIX: For warm runners, check heartbeat under the original warm_runner_id if present
            heartbeat_session_id = session_meta.get("warm_runner_id", session_id)

            # GRACE PERIOD CHECK: Skip runners that were just leased
            start_time_key = f"{RUNNER_START_TIME_KEY}{heartbeat_session_id}"
            start_time_str = await redis_client.get(start_time_key)

            logger.info(
                "Checking in-use runner",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
                warm_runner_id=session_meta.get("warm_runner_id", "None"),
                heartbeat_session_id=heartbeat_session_id,
                start_time_key=start_time_key,
                start_time_found=start_time_str is not None,
            )

            if start_time_str:
                runner_age = current_time - float(start_time_str)
                logger.info(
                    "Runner age check",
                    category=LogCategory.WARM_POOL,
                    runner_age_seconds=round(runner_age, 1),
                    grace_period_seconds=GRACE_PERIOD_SECONDS,
                )
                if runner_age < GRACE_PERIOD_SECONDS:
                    logger.info(
                        "Skipping runner in grace period",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                        runner_age_seconds=round(runner_age, 1),
                        grace_period_seconds=GRACE_PERIOD_SECONDS,
                    )
                    continue
                else:
                    logger.info(
                        "Runner older than grace period, proceeding with heartbeat check",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                    )
            else:
                logger.warning(
                    "No start time found for runner",
                    category=LogCategory.WARM_POOL,
                    heartbeat_session_id=heartbeat_session_id,
                )

            heartbeat_key = f"{RUNNER_HEARTBEAT_KEY}{heartbeat_session_id}"

            logger.info(
                "In-use heartbeat check",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
                warm_runner_id=session_meta.get("warm_runner_id"),
                checking_key=heartbeat_key,
            )

            heartbeat = await redis_client.get(heartbeat_key)

            if not heartbeat:
                # Check if runner has active WebSocket connection before removing
                has_active_connection = await registry.has_connection(
                    heartbeat_session_id, ConnectionType.CONTROL
                )
                if not has_active_connection:
                    # Check the user session ID as fallback
                    has_active_connection = await registry.has_connection(
                        session_id, ConnectionType.CONTROL
                    )

                if has_active_connection:
                    logger.warning(
                        "Runner has no heartbeat but active WebSocket connection, preserving",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                    )
                    continue

                # Force cleanup if no heartbeat and no connection
                logger.info(
                    "Force-removing stale in-use runner",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    heartbeat_session_id=heartbeat_session_id,
                    reason="no_heartbeat_no_connection",
                )
                try:
                    # Pass the parsed metadata dict to stop_runner
                    await stop_runner(session_meta)
                except Exception as e:
                    logger.error(
                        "Error stopping runner",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                        error=str(e),
                    )

                # ENHANCED DEBUG: Log before removing from in-use
                logger.info(
                    "Removing runner from in-use pool",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    reason="no_heartbeat_no_connection",
                    worker_id=os.getpid(),
                )
                # Remove disconnected runner using pool_service
                await retire(session_id)
                logger.info(
                    "Removed runner from in-use pool via pool_service",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                )
                await redis_client.delete(f"session:{session_id}")
                await redis_client.delete(f"{RUNNER_START_TIME_KEY}{session_id}")
                cleaned += 1
                continue

            # Check if heartbeat is stale
            try:
                last_heartbeat = float(heartbeat)
                if time.time() - last_heartbeat > RUNNER_HEARTBEAT_TTL:
                    logger.info(
                        "Removing stale in-use runner",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                        heartbeat_session_id=heartbeat_session_id,
                        reason="heartbeat_expired",
                    )
                    # Pass the parsed metadata dict to stop_runner
                    await stop_runner(session_meta)
                    logger.info(
                        "Removing stale runner",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                        reason="heartbeat_expired",
                        worker_id=os.getpid(),
                    )
                    # Remove stale runner using pool_service
                    await retire(session_id)
                    logger.info(
                        "Stale runner removed via pool_service",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                    )
                    await redis_client.delete(heartbeat_key)
                    await redis_client.delete(f"session:{session_id}")
                    await redis_client.delete(f"{RUNNER_START_TIME_KEY}{session_id}")
                    cleaned += 1
            except (ValueError, TypeError) as e:
                # Clean up invalid entry
                logger.error(
                    "Invalid heartbeat value",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    heartbeat=heartbeat,
                    error=str(e),
                    worker_id=os.getpid(),
                )
                # Remove invalid heartbeat entry using pool_service
                await retire(session_id)
                logger.info(
                    "Invalid heartbeat entry removed via pool_service",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                )
                cleaned += 1
        except Exception as e:
            # Remove invalid JSON entry
            logger.error(
                "Error processing in-use session",
                category=LogCategory.WARM_POOL,
                error=str(e),
                worker_id=os.getpid(),
            )
            # Extract session ID from JSON for pool_service removal
            try:
                session_data = json.loads(session_json)
                session_id = session_data.get("sessionId", "")
            except Exception:
                session_id = ""

            # Remove exception entry using pool_service
            await retire(session_id)
            logger.info(
                "Exception entry removed via pool_service",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
            )
            await redis_client.delete(heartbeat_key)
            cleaned += 1

    # Final safety check
    pool_status_after = await pool_status()
    total_after = pool_status_after["idle"] + pool_status_after["in_use"]

    if total_before > 0 and total_after == 0 and cleaned >= total_before:
        logger.warning(
            "Cleanup appears to have wiped the entire pool",
            category=LogCategory.WARM_POOL,
            runners_before=total_before,
            runners_after=total_after,
            cleaned=cleaned,
            message="This might indicate a systemic issue with connection tracking or heartbeats",
        )

    logger.info(
        "Cleanup completed",
        category=LogCategory.WARM_POOL,
        cleaned=cleaned,
        pool_before=total_before,
        pool_after=total_after,
        orphaned=0,
    )
    return cleaned


async def cleanup_orphaned_tasks() -> int:
    """
    Check for orphaned tasks and recycle them.

    Returns:
        Number of tasks recycled
    """
    redis_client = await _redis()
    # Implementation from original service.py
    # This function checks for tasks that are marked as in-use but
    # don't have active sessions, and returns them to the idle pool
    logger.info("Checking for orphaned tasks", category=LogCategory.WARM_POOL)
    recycled = 0

    # Get all in-use tasks via centralized listing
    from backend.app.features.worker.pool_service import (
        list_in_use_meta as pool_list_in_use,
    )

    in_use_tasks = [json.dumps(m) for m in await pool_list_in_use()]
    for task_json in in_use_tasks:
        try:
            task = json.loads(task_json)
            session_id = task.get("sessionId")

            # Check if session still exists
            session_exists = await redis_client.exists(f"session:{session_id}")
            if not session_exists:
                logger.info(
                    "Session no longer exists, recycling task",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                )
                # Remove from in-use via centralized retire
                from backend.app.features.worker.pool_service import (
                    retire as pool_retire,
                )

                await pool_retire(session_id)

                # Add back to idle handled by release/lease flows; no direct push here

                # No longer need to sync to ecs:pool as we've migrated to single pool system

                recycled += 1

        except Exception as e:
            logger.error(
                "Error processing task during cleanup",
                category=LogCategory.WARM_POOL,
                error=str(e),
            )

    logger.info(
        "Orphaned task cleanup complete",
        category=LogCategory.WARM_POOL,
        recycled=recycled,
    )
    return recycled


async def pool_status() -> PoolStatus:
    """Get the current status of the warm pool."""

    # Count items using centralized listing
    from backend.app.features.worker.pool_service import (
        list_idle_meta as pool_list_idle,
    )
    from backend.app.features.worker.pool_service import (
        list_in_use_meta as pool_list_in_use,
    )

    idle_sample = await pool_list_idle()
    in_use_sample = await pool_list_in_use()
    idle_count = len(idle_sample)
    in_use_count = len(in_use_sample)

    # Log the actual Redis keys being checked for debugging
    logger.info(
        "Pool status check",
        category=LogCategory.WARM_POOL,
        checking_keys=["pool_service"],
        idle_count=idle_count,
        in_use_count=in_use_count,
    )

    # Log samples for debugging
    if idle_sample:
        try:
            idle_ids = [
                json.loads(s).get("sessionId", "unknown") for s in idle_sample[:2]
            ]
            logger.info(
                "Pool idle sample",
                category=LogCategory.WARM_POOL,
                first_idle_sessions=idle_ids,
            )
        except (json.JSONDecodeError, TypeError, AttributeError):
            pass
    if in_use_sample:
        try:
            in_use_ids = [
                json.loads(s).get("sessionId", "unknown")
                for s in list(in_use_sample)[:2]
            ]
            logger.info(
                "Pool in-use sample",
                category=LogCategory.WARM_POOL,
                in_use_sessions=in_use_ids,
            )
        except (json.JSONDecodeError, TypeError, AttributeError):
            pass

    total = idle_count + in_use_count
    logger.info(
        "Pool status",
        category=LogCategory.WARM_POOL,
        idle=idle_count,
        in_use=in_use_count,
        total=total,
    )

    return PoolStatus(
        idle=idle_count,
        in_use=in_use_count,
        total=total,
    )


async def count_actual_ecs_tasks() -> CountECSTasksResult:
    """
    Count actual ECS tasks running in AWS and compare with Redis pool counts.

    Returns:
        Dict with actual ECS task count and comparison with Redis pool
    """

    if settings.LOCAL_DEV:
        return ECSTaskCount(
            ecs_tasks=0,
            redis_total=0,
            redis_idle=0,
            redis_in_use=0,
            mismatch=False,
            difference=0,
        )

    try:
        logger.info("Getting full list of ECS tasks", category=LogCategory.WORKER)
        # Import boto3 dynamically to avoid issues in local dev
        import boto3

        # Get ECS client
        ecs_client = boto3.client("ecs", region_name=settings.AWS_REGION)

        # List all running tasks for test-runner family
        response = ecs_client.list_tasks(
            cluster=settings.CLUSTER or "keystone-cluster",
            family="test-runner",
            desiredStatus="RUNNING",
        )

        actual_task_count = len(response.get("taskArns", []))

        # Get Redis pool status
        pool = await pool_status()
        redis_total = pool["total"]

        # Log the comparison
        logger.info(
            "ECS vs Redis comparison",
            category=LogCategory.WARM_POOL,
            ecs_tasks=actual_task_count,
            redis_total=redis_total,
            redis_idle=pool["idle"],
            redis_in_use=pool["in_use"],
        )

        if actual_task_count != redis_total:
            logger.warning(
                "ECS task count mismatch",
                category=LogCategory.WARM_POOL,
                ecs_tasks=actual_task_count,
                redis_total=redis_total,
                difference=actual_task_count - redis_total,
            )
        else:
            logger.info("Pool counts match", category=LogCategory.WARM_POOL)

        return ECSTaskCount(
            ecs_tasks=actual_task_count,
            redis_total=redis_total,
            redis_idle=pool["idle"],
            redis_in_use=pool["in_use"],
            mismatch=actual_task_count != redis_total,
            difference=actual_task_count - redis_total,
        )

    except Exception as e:
        logger.error(
            "Error counting ECS tasks", category=LogCategory.WARM_POOL, error=str(e)
        )
        return ECSTaskCountError(error=str(e))


async def sync_pool_with_ecs() -> SyncPoolWithECSResult:
    """
    Synchronize Redis pool with actual ECS tasks.
    This removes stale Redis entries that don't have corresponding ECS tasks.

    Returns:
        Dict with sync results
    """
    if settings.LOCAL_DEV:
        return LocalDevResponse(message="Local dev mode - no sync needed")

    logger.info("Starting pool sync with ECS", category=LogCategory.WARM_POOL)

    try:
        # Import boto3 dynamically
        import boto3

        # Get ECS client and Redis client
        ecs_client = boto3.client("ecs", region_name=settings.AWS_REGION)
        redis_client = await _redis()

        # Get all running ECS tasks
        response = ecs_client.list_tasks(
            cluster=settings.CLUSTER or "keystone-cluster",
            family="test-runner",
            desiredStatus="RUNNING",
        )

        task_arns = response.get("taskArns", [])

        # Get detailed task info to extract session IDs
        if task_arns:
            task_details = ecs_client.describe_tasks(
                cluster=settings.CLUSTER or "keystone-cluster", tasks=task_arns
            )

            # Extract session IDs from task environment variables
            running_sessions = set()
            for task in task_details.get("tasks", []):
                # First check overrides (if any)
                overrides = task.get("overrides", {}).get("containerOverrides", [])
                for override in overrides:
                    for env in override.get("environment", []):
                        if env.get("name") == "SESSION_ID" and env.get("value"):
                            running_sessions.add(env.get("value"))

                # Also check the actual container configuration
                for container in task.get("containers", []):
                    # Check container environment variables
                    for env in container.get("environment", []):
                        if env.get("name") == "SESSION_ID" and env.get("value"):
                            running_sessions.add(env.get("value"))

            logger.info(
                "Found running ECS sessions",
                category=LogCategory.WARM_POOL,
                count=len(running_sessions),
                sample_sessions=sorted(running_sessions)[:5]
                if running_sessions
                else [],
                has_more=len(running_sessions) > 5,
            )
        else:
            running_sessions = set()
            logger.info("No running ECS tasks found", category=LogCategory.WARM_POOL)

        # Clean up Redis pool
        removed_idle = 0
        removed_in_use = 0

        # Check idle pool via centralized listing
        from backend.app.features.worker.pool_service import (
            list_idle_meta as pool_list_idle,
        )

        idle_tasks = [json.dumps(m) for m in await pool_list_idle()]
        for task_json in idle_tasks:
            try:
                task = json.loads(task_json)
                session_id = task.get("sessionId")
                if session_id and session_id not in running_sessions:
                    logger.info(
                        "Removing stale idle runner",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                    )
                    await cast(Any, redis_client.lrem(WARM_IDLE_KEY, 1, task_json))
                    removed_idle += 1
            except Exception as e:
                logger.error(
                    "Error processing idle task",
                    category=LogCategory.WARM_POOL,
                    error=str(e),
                )

        # Check in-use pool via centralized listing
        from backend.app.features.worker.pool_service import (
            list_in_use_meta as pool_list_in_use,
        )

        in_use_tasks = [json.dumps(m) for m in await pool_list_in_use()]
        for task_json in in_use_tasks:
            try:
                task = json.loads(task_json)
                session_id = task.get("sessionId")

                # Skip if session_id is None
                if not session_id:
                    continue

                # Check if this warm runner is directly in running sessions
                if session_id in running_sessions:
                    continue

                # CRITICAL FIX: Check if this session is mapped to a warm runner
                # Handle both cases:
                # 1. Warm runner IDs (warm-xxx) that might be mapped to consumer sessions
                # 2. Consumer session IDs that might have warm runners mapped to them

                # First, check the warm_runner_id field in metadata
                warm_runner_id = task.get("warm_runner_id")

                # Log the entry we're checking
                logger.info(
                    "Sync check for session",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    warm_runner_id=warm_runner_id,
                    is_warm_id=session_id.startswith("warm-"),
                    in_running_sessions=session_id in running_sessions,
                )

                if session_id.startswith("warm-"):
                    # This is a warm runner ID - check if it's mapped to a running consumer
                    mapping_key = f"session_mapping:{session_id}"
                    mapped_consumer_id = await redis_client.get(mapping_key)

                    logger.info(
                        "Mapping check for warm runner",
                        category=LogCategory.WARM_POOL,
                        warm_id=session_id,
                        mapping_key=mapping_key,
                        mapped_consumer=mapped_consumer_id,
                        consumer_running=mapped_consumer_id in running_sessions
                        if mapped_consumer_id
                        else False,
                    )

                    if mapped_consumer_id and mapped_consumer_id in running_sessions:
                        logger.info(
                            "Keeping warm runner mapped to running consumer",
                            category=LogCategory.WARM_POOL,
                            reason="mapped_to_running_consumer",
                            warm_id=session_id,
                            consumer_id=mapped_consumer_id,
                        )
                        continue
                else:
                    # This is a consumer session ID - check if it has a warm runner mapped to it
                    reverse_key = f"session_mapping_reverse:{session_id}"
                    warm_runner_members = await redis_client.smembers(reverse_key)

                    logger.info(
                        "Reverse mapping check for consumer",
                        category=LogCategory.WARM_POOL,
                        consumer_id=session_id,
                        reverse_key=reverse_key,
                        warm_runners=list(warm_runner_members)
                        if warm_runner_members
                        else [],
                    )
                    if warm_runner_members:
                        logger.info(
                            "Keeping consumer with warm runner mapping",
                            category=LogCategory.WARM_POOL,
                            reason="has_warm_runner_mapping",
                            consumer_id=session_id,
                            warm_runners=list(warm_runner_members),
                        )
                        continue

                # Also check if this entry's warm_runner_id is in any reverse mapping
                if warm_runner_id:
                    logger.info(
                        "Starting reverse mapping scan",
                        category=LogCategory.WARM_POOL,
                        warm_runner_id=warm_runner_id,
                        checking_sessions=len(running_sessions),
                    )

                    found_in_reverse = False
                    for running_session in running_sessions:
                        reverse_key = f"session_mapping_reverse:{running_session}"
                        is_member = await redis_client.sismember(
                            reverse_key, warm_runner_id
                        )
                        if is_member:
                            logger.info(
                                "Keeping warm runner found in reverse mapping",
                                category=LogCategory.WARM_POOL,
                                reason="warm_id_in_reverse_mapping",
                                warm_runner_id=warm_runner_id,
                                stored_as=session_id,
                                found_in_consumer=running_session,
                            )
                            found_in_reverse = True
                            break

                    if found_in_reverse:
                        continue

                    logger.info(
                        "Reverse mapping scan complete",
                        category=LogCategory.WARM_POOL,
                        warm_runner_id=warm_runner_id,
                        found=found_in_reverse,
                    )

                # If we get here, the runner is truly stale
                logger.info(
                    "Removing stale in-use runner",
                    category=LogCategory.WARM_POOL,
                    reason="stale_runner",
                    session_id=session_id,
                    warm_runner_id=warm_runner_id,
                    worker_id=os.getpid(),
                    running_sessions_count=len(running_sessions),
                )
                from backend.app.features.worker.pool_service import (
                    retire as pool_retire,
                )

                await pool_retire(session_id)
                logger.info(
                    "Pool sync removed runner",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                )
                removed_in_use += 1
            except Exception as e:
                logger.error(
                    "Error processing in-use task",
                    category=LogCategory.WARM_POOL,
                    error=str(e),
                )

        logger.info(
            "Pool sync complete",
            category=LogCategory.WARM_POOL,
            removed_idle=removed_idle,
            removed_in_use=removed_in_use,
            total_removed=removed_idle + removed_in_use,
        )

        # Get updated pool status
        new_status = await pool_status()

        return PoolSyncResult(
            removed_idle=removed_idle,
            removed_in_use=removed_in_use,
            total_removed=removed_idle + removed_in_use,
            new_pool_status=new_status,
            running_ecs_sessions=len(running_sessions),
        )

    except Exception as e:
        logger.error(
            "Error syncing pool with ECS", category=LogCategory.WARM_POOL, error=str(e)
        )
        return PoolSyncError(error=str(e))


async def _ensure_idle(target: int) -> None:
    """
    DEPRECATED: Legacy pool writer function.
    Pool management is now handled by the single-writer PoolManager in pool_manager.py.
    This function is kept for backwards compatibility but just triggers reconciliation.
    """
    logger.warning(
        "_ensure_idle called - redirecting to pool reconciliation",
        category=LogCategory.WARM_POOL,
    )
    redis_client = await _redis()

    # Update the target pool size for the reconciler to pick up
    await redis_client.set(
        "pool:target_idle_override", str(target), ex=300
    )  # 5 minute override

    # Trigger immediate reconciliation via pub/sub
    await redis_client.publish("runner:burst_needed", json.dumps({"reconcile": True}))


async def _wait_for_runner_health(session_id: str, max_attempts: int = 5) -> bool:
    redis_client = await _redis()
    """
    Wait for a runner to become healthy by checking HTTP health endpoint first,
    then falling back to WebSocket connection check.

    Args:
        session_id: The session ID to check
        max_attempts: Maximum number of attempts before giving up (default: 5)

    Returns:
        True if runner is healthy, False otherwise
    """
    start_time = time.time()
    logger.info(
        "Starting health check",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
        max_attempts=max_attempts,
    )

    # Try HTTP health check first for warm runners (faster)
    if session_id.startswith("warm-"):
        try:
            # Get the runner metadata to find the container IP
            session_data = await redis_client.get(f"session:{session_id}")
            if session_data:
                meta = json.loads(session_data)
                container_ip = (
                    meta.get("devToolsUrl", "").split("//")[1].split(":")[0]
                    if meta.get("devToolsUrl")
                    else None
                )

                if container_ip and settings.CONTAINER_MODE == "ecs":
                    # Try HTTP health check on port 8080
                    import aiohttp

                    async with aiohttp.ClientSession() as session:
                        try:
                            async with session.get(
                                f"http://{container_ip}:8080/health",
                                timeout=aiohttp.ClientTimeout(total=2),
                            ) as resp:
                                if resp.status == 200:
                                    elapsed = time.time() - start_time
                                    logger.info(
                                        "Runner is healthy via HTTP",
                                        category=LogCategory.WARM_POOL,
                                        session_id=session_id,
                                        elapsed_seconds=round(elapsed, 1),
                                    )
                                    return True
                        except Exception as e:
                            logger.debug(
                                "HTTP health check failed",
                                category=LogCategory.WARM_POOL,
                                error=str(e),
                            )
                            pass  # Fall back to WebSocket check
        except Exception as e:
            logger.debug(
                "Error getting runner metadata for health check",
                category=LogCategory.WARM_POOL,
                error=str(e),
            )
            pass  # Fall back to WebSocket check

    # Original WebSocket-based health check
    for attempt in range(max_attempts):
        # Check if WebSocket connection is established
        control_conn = await registry.get_connection_info(
            session_id, ConnectionType.CONTROL
        )

        if control_conn:
            elapsed = time.time() - start_time
            logger.info(
                "Runner is healthy via WebSocket",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
                attempt=attempt + 1,
                max_attempts=max_attempts,
                elapsed_seconds=round(elapsed, 1),
            )
            return True

        # Check for session mapping (warm pool runners)
        if session_id.startswith("warm-"):
            mapping_key = f"session_mapping:{session_id}"
            mapped_id = await redis_client.get(mapping_key)
            if mapped_id:
                logger.info(
                    "Found mapping, checking mapped ID",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    mapped_id=mapped_id,
                )
                mapped_conn = await registry.get_connection_info(
                    mapped_id, ConnectionType.CONTROL
                )
                if mapped_conn:
                    elapsed = time.time() - start_time
                    logger.info(
                        "Runner is healthy via mapped ID",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                        mapped_id=mapped_id,
                        attempt=attempt + 1,
                        max_attempts=max_attempts,
                        elapsed_seconds=round(elapsed, 1),
                    )
                    return True

        # Wait before retrying (exponential backoff with lower max)
        wait_time = min(2**attempt, 3)  # Max 3 seconds (much faster)
        elapsed = time.time() - start_time
        logger.info(
            "Runner not ready, waiting",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            attempt=attempt + 1,
            max_attempts=max_attempts,
            elapsed_seconds=round(elapsed, 1),
            wait_time_seconds=wait_time,
        )
        await asyncio.sleep(wait_time)

    elapsed_total = time.time() - start_time
    logger.warning(
        "Runner failed health check",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
        max_attempts=max_attempts,
        total_elapsed_seconds=round(elapsed_total, 1),
    )
    return False


async def _start_warm_runner(session_id: str) -> RunnerMetadata:
    """
    DEPRECATED: Legacy pool writer function.
    Pool management is now handled by the single-writer PoolManager in pool_manager.py.
    This function should not be called directly.
    """
    logger.warning(
        "_start_warm_runner called - this is deprecated",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
    )
    redis_client = await _redis()
    try:
        logger.info(
            "Starting warm runner (deprecated call)",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
        )
        meta = await start_runner(session_id, headless_mode=True)

        # Record start time for auto-termination
        await redis_client.set(
            f"{RUNNER_START_TIME_KEY}{session_id}",
            str(time.time()),
            ex=RUNNER_MAX_AGE + 300,  # Expire key after max age + 5 min buffer
        )

        # Wait for runner to be healthy before adding to pool
        logger.info(
            "Starting health check for warm runner",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            max_attempts=10,
        )
        health_start = time.time()
        healthy = await _wait_for_runner_health(session_id, max_attempts=10)
        health_elapsed = time.time() - health_start

        if not healthy:
            logger.error(
                "Runner failed health check, stopping",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
                health_elapsed_seconds=round(health_elapsed, 1),
            )
            await stop_runner(meta)
            await redis_client.delete(f"{RUNNER_START_TIME_KEY}{session_id}")
            raise Exception(f"Runner failed health check after {health_elapsed:.1f}s")

        # Add to idle pool only when control WS connects (done in service_handlers via pool_service)
        logger.info(
            "Runner healthy; will be added to idle on control WS connect",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
        )

        logger.info(
            "Warm runner started successfully and is healthy",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            health_check_seconds=round(health_elapsed, 1),
        )
        return RunnerMetadata(**meta)

    except Exception as e:
        logger.error(
            "Failed to start warm runner",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            error=str(e),
        )
        raise


async def get_session_metadata(session_id: Optional[str]) -> GetSessionMetadataResult:
    redis_client = await _redis()
    """Get metadata for a session from Redis."""
    if not session_id:
        return None

    meta_json = await redis_client.get(f"session:{session_id}")
    if meta_json:
        return SessionMetadata(**json.loads(meta_json))
    return None


async def _lease_idle() -> LeaseIdleResult:
    """Pop one idle task from the pool and mark it in-use."""
    logger.info(
        "Attempting to lease idle task from warm pool", category=LogCategory.WARM_POOL
    )
    # Centralized lease path: prefer pool_service over direct Redis ops
    try:
        from backend.app.features.worker.pool_service import lease as pool_lease

        meta = await pool_lease()
        if not meta:
            logger.info(
                "No idle runners available",
                category=LogCategory.WARM_POOL,
                reason="empty_pool",
            )
            return None
        return RunnerMetadata(**meta)
    except Exception:
        # Fallback to legacy code path below
        pass
    redis_client = await _get_redis_client()

    # Use a Redis transaction to make this atomic
    async with redis_client.pipeline() as pipe:
        while True:
            try:
                # Watch the idle key for changes
                await pipe.watch(WARM_IDLE_KEY)

                # Get first item without removing it
                idle_items = await cast(Any, pipe.lrange(WARM_IDLE_KEY, 0, 0))
                if not idle_items:
                    logger.info(
                        "No idle runners available",
                        category=LogCategory.WARM_POOL,
                        reason="empty_pool",
                    )
                    return None

                meta_json = idle_items[0]
                meta = json.loads(
                    meta_json
                )  # Parse early to get session ID for validation

                # NEW: Validate that this runner is still alive via heartbeat
                warm_id = meta.get("sessionId")
                heartbeat_key = f"runner:heartbeat:{warm_id}"
                if not warm_id or not await redis_client.exists(heartbeat_key):
                    logger.warning(
                        "Stale runner detected, skipping lease",
                        category=LogCategory.WARM_POOL,
                        session_id=warm_id,
                        reason="no_recent_heartbeat",
                    )

                    # Remove stale entry from idle pool (don't requeue to in-use)
                    pipe.multi()  # type: ignore[no-untyped-call]  # redis-py lacks proper type stubs for pipeline methods
                    await cast(Any, pipe.lrem(WARM_IDLE_KEY, 1, meta_json))
                    await pipe.execute()
                    continue  # Retry for next item

                # If validation passes, proceed with lease
                pipe.multi()  # type: ignore[no-untyped-call]  # redis-py lacks proper type stubs for pipeline methods

                # Remove from idle list
                await cast(Any, pipe.lrem(WARM_IDLE_KEY, 1, meta_json))

                # Add to in-use set
                await cast(Any, pipe.sadd(WARM_INUSE_KEY, meta_json))

                # Execute transaction
                await pipe.execute()

                # If we get here, the transaction succeeded
                break

            except redis.WatchError:
                # Another client modified the key, retry
                logger.info(
                    "Lease conflict detected, retrying", category=LogCategory.WARM_POOL
                )
                continue
            finally:
                await pipe.reset()  # type: ignore[no-untyped-call]  # redis-py lacks proper type stubs for pipeline methods

    # Parse metadata after successful transaction
    try:
        meta = json.loads(meta_json)
        session_id = meta.get("sessionId", "unknown")
        container_id = meta.get("container_id", "unknown")
        logger.info(
            "Successfully leased warm runner",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            container_id=container_id,
        )
        return RunnerMetadata(**meta)
    except Exception as e:
        logger.error(
            "Error parsing warm task metadata",
            category=LogCategory.WARM_POOL,
            error=str(e),
        )
        # Return to idle pool on error
        await cast(Any, redis_client.srem(WARM_INUSE_KEY, meta_json))
        await cast(Any, redis_client.lpush(WARM_IDLE_KEY, meta_json))
        return None


def _lease_idle_sync() -> LeaseIdleResult:
    """Synchronous version of _lease_idle for use in Celery tasks."""
    logger.info(
        "Attempting to lease idle task from warm pool (sync)",
        category=LogCategory.WARM_POOL,
    )

    # Use shared sync Redis client from connection pool

    try:
        # Centralized: use pool_service.lease()

        # Call async lease from sync context by running the event loop briefly
        # Note: This helper remains for compatibility; prefer async paths.
        import asyncio

        from backend.app.features.worker.pool_service import lease as pool_lease

        loop = asyncio.new_event_loop()
        try:
            asyncio.set_event_loop(loop)
            meta = loop.run_until_complete(pool_lease())
        finally:
            asyncio.set_event_loop(None)
            loop.close()

        if not meta:
            logger.info(
                "No idle tasks available in warm pool", category=LogCategory.WARM_POOL
            )
            return None

        logger.debug("Leased warm task", session_id=meta.get('sessionId', 'unknown'))
        return RunnerMetadata(**meta)
    except Exception as e:
        logger.error("Error in _lease_idle_sync", error=str(e))
        return None


async def _release_to_idle(meta: RunnerMetadata) -> None:
    """Return the task to the idle queue after cleaning it up server-side."""
    await _redis()
    session_id = meta.get("sessionId", "unknown")
    logger.debug("Releasing task back to idle pool", session_id=session_id)

    # Centralized release
    try:
        from backend.app.features.worker.pool_service import (
            release_by_warm_id as pool_release,
        )

        await pool_release(session_id)
        logger.debug("Task returned to idle pool (centralized)", session_id=session_id)
    except Exception as e:
        logger.error("Error releasing task to idle pool", session_id=session_id, error=str(e))


def _release_to_idle_sync(meta: RunnerMetadata) -> None:
    """Sync version of _release_to_idle for use in threaded contexts."""
    session_id = meta.get("sessionId", "unknown")
    logger.debug("Releasing task back to idle pool (sync)", session_id=session_id)

    # Use shared sync Redis client from connection pool

    try:
        # Centralized release: bridge to async
        import asyncio

        from backend.app.features.worker.pool_service import (
            release_by_warm_id as pool_release,
        )

        loop = asyncio.new_event_loop()
        try:
            asyncio.set_event_loop(loop)
            loop.run_until_complete(pool_release(session_id))
            logger.debug("Task returned to idle pool (centralized sync)", session_id=session_id)
        finally:
            asyncio.set_event_loop(None)
            loop.close()
    except Exception as e:
        logger.error("Error releasing task to idle pool (centralized)", session_id=session_id, error=str(e))


async def start_worker_session(
    session_id: Optional[str] = None,
    start_url: Optional[str] = None,
    test_slug: Optional[str] = None,
    org_id: Optional[int] = None,
    db: Optional[Session] = None,
    auth_context: Optional[AuthContext] = None,
    is_auth_module: bool = False,
    headless_mode: bool = False,
    force_new_context: bool = False,
) -> StartWorkerResult:
    """
    Start a new worker session.

    Args:
        session_id: Optional session ID (will generate if not provided)
        start_url: Optional URL to navigate to
        test_slug: Optional test slug for file provisioning
        org_id: Optional organization ID
        db: Optional database session
        auth_context: Optional auth context
        is_auth_module: Whether this is an auth module
        headless_mode: Whether to run headless
        force_new_context: Whether to force a new browser context

    Returns:
        Worker metadata dictionary
    """
    if not session_id:
        session_id = str(uuid.uuid4())

    # Start timing
    start_time_ms = int(time.time() * 1000)

    logger.info(
        "Starting worker session",
        category=LogCategory.WORKER,
        session_id=session_id,
        start_url=start_url,
        test_slug=test_slug,
        org_id=org_id,
        force_new_context=force_new_context,
        step="request_received",
        time_ms=start_time_ms,
        elapsed=0,
    )

    # Try to get a warm runner first
    warm_runner = None
    if not settings.LOCAL_DEV and not force_new_context:
        logger.info("Checking warm pool", category=LogCategory.WARM_POOL)

        # Check pool status before trying
        pool = await pool_status()

        # Get pending count for logging
        redis_client = await _redis()
        pending_runners = await redis_client.smembers("warm_pool:pending")
        pending_count = len(pending_runners)

        logger.info(
            f"[START WORKER] Pool status: idle={pool['idle']}, in_use={pool['in_use']}, "
            f"total={pool['total']}, pending={pending_count}"
        )
        logger.debug(
            f"[PERF_TIMING] session_id={session_id} step=pool_status_checked time={int(time.time() * 1000)} elapsed={int(time.time() * 1000) - start_time_ms}"
        )
        from backend.app.features.worker.pool_service import lease as pool_lease

        for attempt in range(3):
            warm_meta = await pool_lease()
            if not warm_meta:
                logger.info(
                    f"DEBUG_RUNNER: [WARM_POOL_EMPTY] session_id={session_id} attempt={attempt + 1}/3"
                )
                logger.info(
                    f"[START WORKER] No warm runners available (attempt {attempt + 1}/3)"
                )
                break

            logger.debug(
                f"[PERF_TIMING] session_id={session_id} step=warm_runner_popped time={int(time.time() * 1000)} elapsed={int(time.time() * 1000) - start_time_ms}"
            )

            try:
                warm_runner = warm_meta
                old_session_id = warm_runner.get("sessionId")
                logger.info(
                    f"DEBUG_RUNNER: [WARM_POOL_RETRIEVED] session_id={session_id} warm_id={old_session_id}"
                )
                logger.info(f"[START WORKER] Found warm runner: {old_session_id}")
                logger.debug(
                    f"[BACKEND_RUNNER_LOGS] Retrieved from pool - stored_id: {old_session_id}, metadata: {json.dumps(warm_runner)}"
                )

                # Check last verification time to skip redundant checks
                last_verified_key = f"runner:last_verified:{old_session_id}"
                last_verified = await redis_client.get(last_verified_key)
                current_time = time.time()

                # Skip health check if verified within last 30 seconds
                if last_verified and (current_time - float(last_verified)) < 30:
                    logger.info(
                        f"[START WORKER] Warm runner {old_session_id} recently verified, skipping health check"
                    )
                    logger.debug(
                        f"[PERF_TIMING] session_id={session_id} step=health_check_skipped time={int(time.time() * 1000)} elapsed={int(time.time() * 1000) - start_time_ms}"
                    )
                else:
                    # Check if the warm runner is still healthy
                    control_conn = await registry.get_connection_info(
                        old_session_id, ConnectionType.CONTROL
                    )

                    # DEBUG: Log full registry state when checking control connection
                    logger.info(
                        f"[REGISTRY_DEBUG] Checking control connection for warm_id={old_session_id}"
                    )

                    # Get all connections for debugging
                    all_connections = []
                    for conn_type in ConnectionType:
                        conn = await registry.get_connection_info(
                            old_session_id, conn_type
                        )
                        if conn:
                            all_connections.append(f"{conn_type.value}={conn.state}")

                    logger.info(
                        f"[REGISTRY_DEBUG] Connections for {old_session_id}: {all_connections}"
                    )

                    # Check if registry is using Redis or in-memory
                    logger.info(
                        f"[REGISTRY_DEBUG] Registry mode: use_redis={registry.use_redis}, "
                        f"container_mode={settings.CONTAINER_MODE}"
                    )

                    # If in-memory, log the full state
                    if hasattr(registry, "_connections"):
                        all_keys = list(registry._connections.keys())
                        control_keys = [k for k in all_keys if k.endswith(":control")]
                        warm_keys = [k for k in all_keys if "warm-" in k]

                        logger.info(
                            f"[REGISTRY_DEBUG] In-memory state: "
                            f"total_connections={len(all_keys)}, "
                            f"control_connections={len(control_keys)}, "
                            f"warm_pool_connections={len(warm_keys)}"
                        )
                        logger.info(
                            f"[REGISTRY_DEBUG] All control keys: {control_keys[:10]}"  # First 10
                        )
                        logger.info(
                            f"[REGISTRY_DEBUG] All warm keys: {warm_keys[:10]}"  # First 10
                        )

                        # Check if our specific key exists
                        expected_key = f"ws:registry:{old_session_id}:control"
                        key_exists = expected_key in registry._connections
                        logger.info(
                            f"[REGISTRY_DEBUG] Looking for key: {expected_key}, exists={key_exists}"
                        )

                        if key_exists:
                            conn_info = registry._connections[expected_key]
                            logger.info(
                                f"[REGISTRY_DEBUG] Connection info found: state={conn_info.state}, "
                                f"process_id={conn_info.process_id}, "
                                f"last_heartbeat={conn_info.last_heartbeat}"
                            )

                    # Also check Redis if in Redis mode
                    if registry.use_redis:
                        redis_key = f"ws:registry:{old_session_id}:control"
                        redis_exists = await redis_client.exists(redis_key)
                        redis_ttl = (
                            await redis_client.ttl(redis_key) if redis_exists else -1
                        )

                        logger.info(
                            f"[REGISTRY_DEBUG] Redis check: key={redis_key}, "
                            f"exists={redis_exists}, ttl={redis_ttl}s"
                        )

                    if not control_conn:
                        logger.warning(
                            f"DEBUG_RUNNER: [WARM_POOL_UNHEALTHY] session_id={session_id} warm_id={old_session_id} reason=no_control_connection"
                        )
                        logger.info(
                            f"[START WORKER] Warm runner {old_session_id} is not connected, trying next"
                        )

                        # CRITICAL FIX: Return unhealthy runner to idle pool
                        # Don't stop it - it might reconnect or be cleaned up later
                        logger.info(
                            f"[WARM_POOL] RETURN.UNHEALTHY | session_id={old_session_id} | "
                            f"reason=no_control_connection | action=return_to_idle"
                        )

                        # Centralized: release unhealthy runner back to idle via pool_service
                        try:
                            from backend.app.features.worker.pool_service import (
                                release_by_warm_id as pool_release,
                            )

                            await pool_release(old_session_id)
                        except Exception:
                            # Fallback: ignore; reconciler/cleanup will handle
                            pass

                        logger.info(
                            f"[START WORKER] Returned unhealthy runner {old_session_id} to end of idle pool"
                        )

                        warm_runner = None
                        continue

                    # Update last verified time
                    await redis_client.set(last_verified_key, str(current_time), ex=60)
                    logger.debug(
                        f"[PERF_TIMING] session_id={session_id} step=health_check_completed time={int(time.time() * 1000)} elapsed={int(time.time() * 1000) - start_time_ms}"
                    )

                # CRITICAL: Store the warm runner ID BEFORE updating session ID
                # This ensures the in-use set has the correct metadata
                warm_runner["warm_runner_id"] = old_session_id

                logger.info(
                    f"[WARM_POOL] SESSION_ID.OVERRIDE | "
                    f"warm_id={old_session_id} | "
                    f"old_sessionId={old_session_id} | "
                    f"new_sessionId={session_id} | "
                    f"CRITICAL=This_overwrites_warm_ID_with_consumer_ID"
                )

                # Update session ID
                warm_runner["sessionId"] = session_id

                # Determine purpose (Studio vs background job)
                purpose = "studio"  # Default
                if test_slug or org_id:
                    purpose = "background_job"

                logger.info(
                    f"[POOL_DIAGNOSTIC] ASSIGN: warm_id={old_session_id} to session_id={session_id} purpose={purpose} test_slug={test_slug} org_id={org_id}"
                )

                logger.info(
                    f"DEBUG_RUNNER: [WARM_POOL_ASSIGNED] session_id={session_id} warm_id={old_session_id}"
                )

                logger.info(
                    f"[WARM_POOL] LEASE.SUCCESS | "
                    f"warm_id={old_session_id} | "
                    f"consumer_id={session_id} | "
                    f"purpose={purpose} | "
                    f"task_arn={warm_runner.get('taskArn', 'unknown')[:50]}..."
                )

                logger.debug(
                    f"[BACKEND_RUNNER_LOGS] Warm pool lease - warm_id: {old_session_id}, assigned_to: {session_id}, metadata: {json.dumps(warm_runner)}"
                )

                # Update session in Redis with purpose
                warm_runner["purpose"] = purpose
                await redis_client.set(
                    f"session:{session_id}", json.dumps(warm_runner), ex=TTL
                )

                # Record start time for the warm runner to enable grace period
                await redis_client.set(
                    f"{RUNNER_START_TIME_KEY}{old_session_id}",
                    str(time.time()),
                    ex=RUNNER_MAX_AGE + 300,  # Expire key after max age + 5 min buffer
                )

                # Refresh heartbeat for the warm runner to prevent cleanup
                await redis_client.set(
                    f"{RUNNER_HEARTBEAT_KEY}{old_session_id}",
                    str(time.time()),
                    ex=RUNNER_HEARTBEAT_TTL * 2,  # Give it 2x TTL to be safe
                )
                logger.info(
                    f"[WARM_POOL] Refreshed heartbeat for warm runner {old_session_id}"
                )

                # Add to in-use set (now includes warm_runner_id)
                # ENHANCED DEBUG: Track who's adding to in-use and when
                import traceback

                stack = traceback.extract_stack()
                caller = stack[-2] if len(stack) > 1 else None

                before_count = await cast(Any, redis_client.scard(WARM_INUSE_KEY))
                added = await cast(
                    Any, redis_client.sadd(WARM_INUSE_KEY, json.dumps(warm_runner))
                )
                after_count = await cast(Any, redis_client.scard(WARM_INUSE_KEY))

                logger.info(
                    "Moved warm runner to in-use",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    warm_id=old_session_id,
                    before_count=before_count,
                    added=added,
                    after_count=after_count,
                    worker_id=os.getpid(),
                    timestamp=time.time(),
                )

                if caller:
                    logger.info(
                        "In-use add caller",
                        category=LogCategory.WARM_POOL,
                        called_from=f"{caller.filename}:{caller.lineno}",
                        function=caller.name,
                    )

                logger.info(
                    "Session started using warm runner",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    is_warm_runner=True,
                    old_session_id=old_session_id,
                    warm_runner_id=old_session_id,
                )

                # Log updated pool state after lease
                updated_pool = await pool_status()
                pending_runners = await redis_client.smembers("warm_pool:pending")
                pending_count = len(pending_runners)

                logger.info(
                    f"[START WORKER] Pool state after lease: idle={updated_pool['idle']}, "
                    f"in_use={updated_pool['in_use']}, total={updated_pool['total']}, "
                    f"pending={pending_count}, newly_leased=1"
                )

                # CRITICAL: Notify the runner to switch session IDs
                # The runner is still listening on the old session ID, so we must send there
                logger.info(
                    f"[START WORKER] CRITICAL SESSION MAPPING - warm_runner_id: {old_session_id}, new_session_id: {session_id}"
                )

                try:
                    # First register the session mapping BEFORE sending the message
                    # This ensures any responses can be routed back correctly
                    mapping_registered = False
                    bidirectional_registered = False
                    reverse_mapping_registered = False

                    try:
                        await router.register_session_mapping(
                            old_session_id, session_id
                        )
                        mapping_registered = True
                        logger.info(
                            f"DEBUG_RUNNER: [SESSION_MAPPING_REGISTERED] warm_id={old_session_id} consumer_id={session_id}"
                        )
                        logger.info(
                            f"[START WORKER] Registered session mapping: {old_session_id} -> {session_id}"
                        )
                        logger.debug(
                            f"[PERF_TIMING] session_id={session_id} step=session_mapping_registered time={int(time.time() * 1000)} elapsed={int(time.time() * 1000) - start_time_ms}"
                        )
                    except Exception as e:
                        logger.error(
                            f"[POOL_DIAGNOSTIC] ERROR: Failed to register session mapping: {e}",
                            warm_id=old_session_id,
                            session_id=session_id,
                            error_type=type(e).__name__,
                        )
                        raise Exception(
                            f"Failed to register session mapping: {e}"
                        ) from e

                    try:
                        # Use the new _register_mapping function for bidirectional mappings
                        await _register_mapping(
                            old_session_id, session_id, redis_client
                        )
                        bidirectional_registered = True
                        logger.info(
                            f"DEBUG_RUNNER: [BIDIRECTIONAL_MAPPING_REGISTERED] warm_id={old_session_id} consumer_id={session_id}"
                        )
                    except Exception as e:
                        logger.error(
                            f"[POOL_DIAGNOSTIC] ERROR: Failed to register bidirectional mapping: {e}",
                            warm_id=old_session_id,
                            session_id=session_id,
                            error_type=type(e).__name__,
                        )
                        raise Exception(
                            f"Failed to register bidirectional mapping: {e}"
                        ) from e

                    try:
                        # CRITICAL: Create reverse mapping in Redis for frame routing (legacy)
                        reverse_key = f"session_mapping_reverse:{session_id}"

                        # DEBUG: Check if reverse mapping already exists
                        existing_members = await redis_client.smembers(reverse_key)
                        logger.info(
                            f"[REVERSE_MAPPING_DEBUG] BEFORE_CREATE: session_id={session_id}, "
                            f"reverse_key={reverse_key}, existing_members={list(existing_members) if existing_members else []}, "
                            f"adding_warm_id={old_session_id}"
                        )

                        await cast(Any, redis_client.sadd(reverse_key, old_session_id))
                        await redis_client.expire(reverse_key, 3600)  # 1 hour TTL
                        reverse_mapping_registered = True

                        # DEBUG: Verify it was added
                        after_members = await redis_client.smembers(reverse_key)
                        logger.info(
                            f"[REVERSE_MAPPING_DEBUG] AFTER_CREATE: session_id={session_id}, "
                            f"reverse_key={reverse_key}, members={list(after_members) if after_members else []}, "
                            f"ttl=3600s"
                        )

                        logger.info(
                            f"[START WORKER] Registered reverse mapping (legacy): {session_id} <- {old_session_id}"
                        )
                    except Exception as e:
                        logger.error(
                            f"[POOL_DIAGNOSTIC] ERROR: Failed to register reverse mapping: {e}",
                            warm_id=old_session_id,
                            session_id=session_id,
                            error_type=type(e).__name__,
                        )
                        raise Exception(
                            f"Failed to register reverse mapping: {e}"
                        ) from e

                    # Also update registry's in-memory reverse mappings if available
                    if hasattr(registry, "_reverse_mappings"):
                        if session_id not in registry._reverse_mappings:
                            registry._reverse_mappings[session_id] = set()
                        registry._reverse_mappings[session_id].add(old_session_id)
                        logger.info(
                            "[START WORKER] Added in-memory reverse mapping to registry"
                        )
                    else:
                        logger.warning(
                            "[START WORKER] Registry doesn't have _reverse_mappings attribute"
                        )

                    # SUCCESS: All mappings registered successfully
                    logger.info(
                        "[POOL_DIAGNOSTIC] SUCCESS: All session mappings registered successfully",
                        warm_id=old_session_id,
                        session_id=session_id,
                        mapping_registered=mapping_registered,
                        bidirectional_registered=bidirectional_registered,
                        reverse_mapping_registered=reverse_mapping_registered,
                    )

                    # CRITICAL: Also register the control connection under the new session ID
                    # This allows Studio to find the control connection when it connects
                    warm_conn_info = await registry.get_connection_info(
                        old_session_id, ConnectionType.CONTROL
                    )
                    if warm_conn_info:
                        # Register the same connection under the new session ID
                        await registry.register_connection(
                            session_id,
                            ConnectionType.CONTROL,
                            {
                                **warm_conn_info.metadata,
                                "warm_runner": True,
                                "original_session_id": old_session_id,
                                "mapped_at": datetime.utcnow().isoformat(),
                            },
                        )
                        logger.info(
                            f"[START WORKER] Registered control connection under new session ID {session_id}"
                        )
                        logger.debug(
                            f"[PERF_TIMING] session_id={session_id} step=control_connection_registered time={int(time.time() * 1000)} elapsed={int(time.time() * 1000) - start_time_ms}"
                        )

                        # CRITICAL: We don't need a separate handler registration
                        # The router's session mapping will handle the forwarding
                        # The warm runner's WebSocket is still listening on the old session ID
                        # and the router will forward messages appropriately
                        logger.info(
                            f"[START WORKER] Session mapping ensures messages to {session_id} reach the warm runner"
                        )

                        logger.info(
                            "[START WORKER] Control connection is now accessible via both session IDs"
                        )

                    # Send SESSION_ID message to update the runner's session for this execution
                    # This ensures the runner knows about the new session and can update its artifacts/logging
                    try:
                        session_id_msg = {
                            "type": "SESSION_ID",
                            "id": f"session-switch-{session_id}",
                            "sessionId": session_id,
                        }

                        from backend.app.features.worker.ws_router import (
                            Message,
                            MessagePriority,
                        )

                        message = Message(
                            session_id=old_session_id,  # Send to the warm runner's original session
                            connection_type=ConnectionType.CONTROL,
                            payload=session_id_msg,
                            priority=MessagePriority.HIGH,
                        )

                        await router._route_message(message)
                        logger.info(
                            f"DEBUG_RUNNER: [SESSION_ID_SWITCH_SENT] warm_id={old_session_id} new_session_id={session_id}"
                        )
                        logger.info(
                            f"[START WORKER] Sent SESSION_ID switch command to warm runner {old_session_id} -> {session_id}"
                        )
                    except Exception as e:
                        logger.warning(
                            f"[START WORKER] Warning: Failed to send SESSION_ID message: {e}"
                        )
                        # Continue anyway - the router mapping should still work

                    # CRITICAL: Send LOAD_VARIABLES command to warm runner with correct variables
                    if org_id:
                        from backend.app.features.variables.service import (
                            get_all_variables_for_runner,
                        )

                        # Get all variables for this test run
                        # Note: suite_id and scenario_data would need to be passed to start_worker_session
                        # For now, we'll just load organization variables and base URL
                        env_vars = get_all_variables_for_runner(
                            org_id=org_id,
                            db=db,
                            base_url=start_url,
                            # suite_id and scenario_data not available in this context yet
                        )

                        # CRITICAL: Add the organization ID itself to the variables
                        # This is needed for handlers like EMAIL_CREATE_INBOX that depend on ctx.organizationId
                        if org_id:
                            env_vars["ORGANIZATION_ID"] = str(org_id)
                            logger.info(
                                f"[START WORKER] Added ORGANIZATION_ID={org_id} to variables for warm runner"
                            )

                        # Determine auth strategy if we have a test
                        auth_strategy = None
                        if test_slug and db:
                            test = (
                                db.query(TestCase)
                                .filter(
                                    TestCase.slug == test_slug,
                                    TestCase.organization_id == org_id,
                                )
                                .first()
                            )

                            if test:
                                # Get auth strategy
                                auth_strategy = await determine_auth_strategy(
                                    test=test,
                                    auth_context=auth_context,
                                    environment_name="default",  # TODO: Get from context
                                    db=db,
                                )

                                # Add auth strategy env vars in both formats for compatibility
                                # Old format expected by runner
                                env_vars["AUTH_VALIDATE"] = str(
                                    auth_strategy["should_validate_auth"]
                                ).lower()
                                env_vars["AUTH_RUN_AUTH"] = str(
                                    auth_strategy["should_run_auth_module"]
                                ).lower()

                                # New format for debugging
                                env_vars["AUTH_STRATEGY_SHOULD_VALIDATE"] = str(
                                    auth_strategy["should_validate_auth"]
                                ).lower()
                                env_vars["AUTH_STRATEGY_SHOULD_RUN_AUTH"] = str(
                                    auth_strategy["should_run_auth_module"]
                                ).lower()

                                # If validation passed (validate=true, run_auth=false), set the flag
                                if (
                                    auth_strategy["should_validate_auth"]
                                    and not auth_strategy["should_run_auth_module"]
                                ):
                                    env_vars["AUTH_VALIDATION_PASSED"] = "true"

                                if auth_strategy["initial_nav_url"]:
                                    env_vars[
                                        "AUTH_STRATEGY_INITIAL_URL"
                                    ] = auth_strategy["initial_nav_url"]
                                if auth_strategy["expected_redirect_url"]:
                                    env_vars[
                                        "AUTH_STRATEGY_EXPECTED_REDIRECT"
                                    ] = auth_strategy["expected_redirect_url"]
                                if auth_strategy["auth_steps_to_skip"]:
                                    env_vars["AUTH_STRATEGY_SKIP_STEPS"] = json.dumps(
                                        auth_strategy["auth_steps_to_skip"]
                                    )

                                logger.info(
                                    f"[START WORKER] Auth strategy determined: validate={auth_strategy['should_validate_auth']}, run_auth={auth_strategy['should_run_auth_module']}"
                                )

                        # CRITICAL: Add auth context if provided
                        if auth_context:
                            # Convert AuthContext TypedDict to dict if needed
                            auth_dict = (
                                dict(auth_context)
                                if hasattr(auth_context, "items")
                                else auth_context
                            )
                            env_vars["AUTH_CONTEXT"] = json.dumps(auth_dict)
                            if auth_dict.get("expected_redirect_url"):
                                env_vars["EXPECTED_REDIRECT_URL"] = auth_dict[
                                    "expected_redirect_url"
                                ]
                            if auth_dict.get("login_start_url"):
                                env_vars["LOGIN_START_URL"] = auth_dict[
                                    "login_start_url"
                                ]
                            logger.info(
                                f"[START WORKER] Added AUTH_CONTEXT to variables for warm runner (size: {len(env_vars['AUTH_CONTEXT'])} bytes)"
                            )

                        # Add auth module flags
                        env_vars["IS_AUTH_MODULE"] = (
                            "true" if is_auth_module else "false"
                        )

                        if env_vars:
                            logger.info(
                                f"[START WORKER] Sending {len(env_vars)} variables to warm runner"
                            )
                            load_vars_cmd = {
                                "type": "execute",
                                "payload": {
                                    "verb": "LOAD_VARIABLES",
                                    "id": f"load-vars-{session_id}-{int(time.time())}",
                                    "args": {
                                        "variables": env_vars,
                                        "clearExisting": True,  # Clear old variables from previous test
                                    },
                                },
                            }

                            # Send to the warm runner using its original ID
                            await router.send_message(
                                old_session_id,
                                ConnectionType.CONTROL,
                                load_vars_cmd,
                                MessagePriority.HIGH,
                            )
                            logger.info(
                                f"[START WORKER] LOAD_VARIABLES sent to warm runner {old_session_id}"
                            )
                            logger.debug(
                                f"[PERF_TIMING] session_id={session_id} step=load_variables_sent time={int(time.time() * 1000)} elapsed={int(time.time() * 1000) - start_time_ms}"
                            )
                    else:
                        logger.info(
                            "[START WORKER] No org_id provided, skipping variable loading"
                        )

                    # CRITICAL: Send provision_files command if this test has files
                    # This is needed for warm pool runners that were created before the test
                    if session_id and not settings.LOCAL_DEV:
                        logger.info(
                            f"[START WORKER] Checking if session {session_id} has files to provision..."
                        )
                        redis_key = f"session:{session_id}:files"
                        files_json = await redis_client.get(redis_key)

                        if files_json:
                            logger.info(
                                f"[START WORKER] Found files for session {session_id}, sending provision_files to warm runner"
                            )
                            # Call the existing provision function but send to the warm runner's original session
                            try:
                                # We need to send provision_files command directly
                                files_metadata = json.loads(files_json)
                                logger.info(
                                    f"[START WORKER] Found {len(files_metadata)} files to provision"
                                )

                                # Download files from S3
                                files_to_send = []
                                for file_meta in files_metadata:
                                    try:
                                        from backend.app.features.tests.s3 import (
                                            download_test_file,
                                        )

                                        content = await download_test_file(
                                            file_meta["s3_key"]
                                        )
                                        if content:
                                            encoded_content = base64.b64encode(
                                                content
                                            ).decode("utf-8")
                                            files_to_send.append(
                                                {
                                                    "filename": file_meta["filename"],
                                                    "content": encoded_content,
                                                    "size": file_meta["size"],
                                                }
                                            )
                                            logger.debug(
                                                f"[START WORKER] Downloaded {file_meta['filename']} ({len(content)} bytes)"
                                            )
                                    except Exception as e:
                                        logger.error(
                                            f"[START WORKER] Failed to download {file_meta['filename']}: {e}"
                                        )

                                if files_to_send:
                                    # Send provision_files command to warm runner
                                    provision_cmd = {
                                        "type": "provision_files",
                                        "files": files_to_send,
                                        "timestamp": time.time(),
                                    }

                                    await router.send_message(
                                        old_session_id,  # Send to warm runner's original session
                                        ConnectionType.CONTROL,
                                        provision_cmd,
                                        MessagePriority.HIGH,
                                    )
                                    logger.info(
                                        f"[START WORKER] Sent provision_files command with {len(files_to_send)} files to warm runner {old_session_id}"
                                    )

                                    # Clean up Redis key after successful provision
                                    await redis_client.delete(redis_key)
                                else:
                                    logger.info(
                                        "[START WORKER] No files successfully downloaded for provisioning"
                                    )
                            except Exception as e:
                                logger.error(
                                    f"[START WORKER] Failed to provision files to warm runner: {e}"
                                )
                        else:
                            logger.debug(
                                f"[START WORKER] No files found for session {session_id}"
                            )

                    # Verify the mapping is working
                    test_conn = await registry.get_connection_info(
                        session_id, ConnectionType.CONTROL
                    )
                    if test_conn:
                        logger.info(
                            f"[START WORKER] Verified: Runner is now reachable via new session ID {session_id}"
                        )
                        logger.debug(
                            f"[PERF_TIMING] session_id={session_id} step=verification_completed time={int(time.time() * 1000)} elapsed={int(time.time() * 1000) - start_time_ms}"
                        )

                        # Double-check reverse mapping exists
                        reverse_key = f"session_mapping_reverse:{session_id}"
                        reverse_members = await cast(
                            Any, redis_client.smembers(reverse_key)
                        )
                        logger.info(
                            "[POOL_DIAGNOSTIC] VERIFY: Reverse mapping check",
                            session_id=session_id,
                            reverse_key=reverse_key,
                            reverse_members=list(reverse_members)
                            if reverse_members
                            else [],
                            contains_warm_id=old_session_id in reverse_members
                            if reverse_members
                            else False,
                        )
                    else:
                        logger.error(
                            "[POOL_DIAGNOSTIC] ERROR: Runner not reachable after mapping",
                            session_id=session_id,
                            warm_id=old_session_id,
                            test_conn_is_none=True,
                        )
                        logger.warning(
                            f"[START WORKER] Warning: Runner not yet reachable via new session ID {session_id}"
                        )
                        # This is actually an error condition - we should fail this attempt
                        raise Exception(
                            f"Runner not reachable via new session ID {session_id} after all mappings"
                        )

                except Exception as e:
                    logger.error(
                        "Session mapping failed",
                        category=LogCategory.WARM_POOL,
                        warm_id=old_session_id,
                        session_id=session_id,
                        error_type=type(e).__name__,
                        error=str(e),
                        exc_info=True,
                    )

                    # ROLLBACK: Clean up partial mappings
                    try:
                        # Remove router mapping if it was registered
                        if mapping_registered:
                            try:
                                await router.unregister_session_mapping(old_session_id)
                                logger.info(
                                    f"[POOL_DIAGNOSTIC] ROLLBACK: Unregistered router mapping {old_session_id} -> {session_id}"
                                )
                            except Exception as rollback_error:
                                logger.error(
                                    f"[POOL_DIAGNOSTIC] ROLLBACK ERROR: Failed to unregister router mapping: {rollback_error}"
                                )

                        # Remove bidirectional mappings
                        if bidirectional_registered:
                            try:
                                await redis_client.delete(
                                    f"runner:warm2ws:{old_session_id}"
                                )
                                await redis_client.delete(
                                    f"runner:ws2warm:{session_id}"
                                )
                                # Remove from router's in-memory mappings
                                if (
                                    hasattr(router, "_session_mappings")
                                    and old_session_id in router._session_mappings
                                ):
                                    del router._session_mappings[old_session_id]
                                if (
                                    hasattr(router, "_reverse_mappings")
                                    and warm_runner.get("sessionId")
                                    in router._reverse_mappings
                                ):
                                    del router._reverse_mappings[
                                        warm_runner["sessionId"]
                                    ]
                                logger.info(
                                    "[POOL_DIAGNOSTIC] ROLLBACK: Removed bidirectional mappings"
                                )
                            except Exception as rollback_error:
                                logger.error(
                                    f"[POOL_DIAGNOSTIC] ROLLBACK ERROR: Failed to remove bidirectional mappings: {rollback_error}"
                                )

                        # Remove reverse mapping
                        if reverse_mapping_registered:
                            try:
                                reverse_key = f"session_mapping_reverse:{session_id}"
                                await redis_client.delete(reverse_key)
                                # Remove from registry's in-memory reverse mappings
                                if (
                                    hasattr(registry, "_reverse_mappings")
                                    and session_id in registry._reverse_mappings
                                ):
                                    del registry._reverse_mappings[session_id]
                                logger.info(
                                    "[POOL_DIAGNOSTIC] ROLLBACK: Removed reverse mapping"
                                )
                            except Exception as rollback_error:
                                logger.error(
                                    f"[POOL_DIAGNOSTIC] ROLLBACK ERROR: Failed to remove reverse mapping: {rollback_error}"
                                )

                        # Return warm runner to pool
                        logger.info(
                            f"[POOL_DIAGNOSTIC] ROLLBACK: Returning warm runner {old_session_id} to pool"
                        )
                        # Remove from in-use set
                        await cast(
                            Any,
                            redis_client.srem(WARM_INUSE_KEY, json.dumps(warm_runner)),
                        )
                        # Add back to idle pool with original session ID
                        warm_runner["sessionId"] = old_session_id  # Restore original ID
                        await cast(
                            Any,
                            redis_client.rpush(WARM_IDLE_KEY, json.dumps(warm_runner)),
                        )

                        logger.info(
                            f"[POOL_DIAGNOSTIC] ROLLBACK: Completed rollback for {old_session_id}"
                        )

                    except Exception as rollback_error:
                        logger.error(
                            f"[POOL_DIAGNOSTIC] ROLLBACK FAILED: {rollback_error}",
                            warm_id=old_session_id,
                            session_id=session_id,
                            exc_info=True,
                        )

                    # Try next warm runner
                    warm_runner = None
                    continue

                break  # Successfully got a warm runner

            except Exception as e:
                logger.error(
                    "Failed to use warm runner",
                    category=LogCategory.WARM_POOL,
                    warm_id=warm_runner.get("sessionId") if warm_runner else "unknown",
                    session_id=session_id,
                    error_type=type(e).__name__,
                    error=str(e),
                    exc_info=True,
                )

                # Return warm runner to pool if we had taken it
                if warm_runner:
                    try:
                        # Remove from in-use set
                        await cast(
                            Any,
                            redis_client.srem(WARM_INUSE_KEY, json.dumps(warm_runner)),
                        )
                        # Add back to idle pool
                        await cast(
                            Any,
                            redis_client.rpush(WARM_IDLE_KEY, json.dumps(warm_runner)),
                        )
                        logger.info(
                            "Returned failed warm runner to pool",
                            category=LogCategory.WARM_POOL,
                            session_id=warm_runner.get("sessionId"),
                        )
                    except Exception as return_error:
                        logger.error(
                            "Failed to return runner to pool",
                            category=LogCategory.WARM_POOL,
                            error=str(return_error),
                        )

                warm_runner = None

    # If no warm runner, start a new one
    if not warm_runner:
        logger.info(
            "Session started with fresh runner",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            is_warm_runner=False,
        )

        # Prepare environment variables using centralized function
        from backend.app.features.variables.service import get_all_variables_for_runner

        env_vars = get_all_variables_for_runner(
            org_id=org_id, db=db, base_url=start_url  # Pass start_url as base_url
        )

        # CRITICAL: Add the organization ID itself to the variables
        # This is needed for handlers like EMAIL_CREATE_INBOX that depend on ctx.organizationId
        if org_id:
            env_vars["ORGANIZATION_ID"] = str(org_id)
            logger.info(
                f"[START WORKER] Added ORGANIZATION_ID={org_id} to environment variables"
            )

        # Determine auth strategy if we have a test
        auth_strategy = None
        if test_slug and db:
            test = (
                db.query(TestCase)
                .filter(TestCase.slug == test_slug, TestCase.organization_id == org_id)
                .first()
            )

            if test:
                # Get auth strategy
                auth_strategy = await determine_auth_strategy(
                    test=test,
                    auth_context=auth_context,
                    environment_name="default",  # TODO: Get from context
                    db=db,
                )

                # Add auth strategy env vars in both formats for compatibility
                # Old format expected by runner
                env_vars["AUTH_VALIDATE"] = str(
                    auth_strategy["should_validate_auth"]
                ).lower()
                env_vars["AUTH_RUN_AUTH"] = str(
                    auth_strategy["should_run_auth_module"]
                ).lower()

                # New format for debugging
                env_vars["AUTH_STRATEGY_SHOULD_VALIDATE"] = str(
                    auth_strategy["should_validate_auth"]
                ).lower()
                env_vars["AUTH_STRATEGY_SHOULD_RUN_AUTH"] = str(
                    auth_strategy["should_run_auth_module"]
                ).lower()

                # If validation passed (validate=true, run_auth=false), set the flag
                if (
                    auth_strategy["should_validate_auth"]
                    and not auth_strategy["should_run_auth_module"]
                ):
                    env_vars["AUTH_VALIDATION_PASSED"] = "true"

                if auth_strategy["initial_nav_url"]:
                    env_vars["AUTH_STRATEGY_INITIAL_URL"] = auth_strategy[
                        "initial_nav_url"
                    ]
                if auth_strategy["expected_redirect_url"]:
                    env_vars["AUTH_STRATEGY_EXPECTED_REDIRECT"] = auth_strategy[
                        "expected_redirect_url"
                    ]
                if auth_strategy["auth_steps_to_skip"]:
                    env_vars["AUTH_STRATEGY_SKIP_STEPS"] = json.dumps(
                        auth_strategy["auth_steps_to_skip"]
                    )

                logger.info(
                    f"[START WORKER] Auth strategy determined: validate={auth_strategy['should_validate_auth']}, run_auth={auth_strategy['should_run_auth_module']}"
                )

        # CRITICAL: Add auth context if provided
        if auth_context:
            # Convert AuthContext TypedDict to dict if needed
            auth_dict = (
                dict(auth_context) if hasattr(auth_context, "items") else auth_context
            )
            env_vars["AUTH_CONTEXT"] = json.dumps(auth_dict)
            if auth_dict.get("expected_redirect_url"):
                env_vars["EXPECTED_REDIRECT_URL"] = auth_dict["expected_redirect_url"]
            if auth_dict.get("login_start_url"):
                env_vars["LOGIN_START_URL"] = auth_dict["login_start_url"]
            logger.info(
                f"[START WORKER] Added AUTH_CONTEXT to environment variables (size: {len(env_vars['AUTH_CONTEXT'])} bytes)"
            )

        # Add auth module flags
        env_vars["IS_AUTH_MODULE"] = "true" if is_auth_module else "false"

        if env_vars:
            logger.info(
                "Prepared environment variables for runner",
                category=LogCategory.WORKER,
                count=len(env_vars),
            )

        meta = await start_runner(
            session_id, env_vars=env_vars, headless_mode=headless_mode
        )

        # Check if this was a reused warm pool runner from PoolManager
        if meta.get("reused") and meta.get("warm_runner_id"):
            logger.info(
                "Detected reused warm pool runner from PoolManager",
                category=LogCategory.WARM_POOL,
                warm_runner_id=meta["warm_runner_id"],
            )
            warm_runner_id = meta["warm_runner_id"]

            # Set the warm_runner_id in metadata for proper cleanup later
            meta["warm_runner_id"] = warm_runner_id

            # Update session metadata in Redis with warm_runner_id
            await redis_client.set(f"session:{session_id}", json.dumps(meta), ex=TTL)

            # Send LOAD_VARIABLES command if we have org_id
            if org_id:
                variables = env_vars  # Already prepared above
                if variables:
                    load_vars_cmd = {
                        "type": "LOAD_VARIABLES",
                        "id": f"load-vars-{session_id}",
                        "variables": variables,
                    }

                    # Create a Message object for routing
                    from backend.app.features.worker.ws_router import (
                        Message,
                        MessagePriority,
                    )

                    message = Message(
                        session_id=warm_runner_id,
                        connection_type=ConnectionType.CONTROL,
                        payload=load_vars_cmd,
                        priority=MessagePriority.HIGH,
                    )

                    await router._route_message(message)
                    logger.info(
                        f"[START WORKER] LOAD_VARIABLES sent to warm runner {warm_runner_id}"
                    )

            # Use this metadata as the warm runner info
            warm_runner = meta

        # Record start time for auto-termination
        redis_client = await _get_redis_client()
        await redis_client.set(
            f"{RUNNER_START_TIME_KEY}{session_id}",
            str(time.time()),
            ex=RUNNER_MAX_AGE + 300,  # Expire key after max age + 5 min buffer
        )

        # Store in Redis
        await redis_client.set(f"session:{session_id}", json.dumps(meta), ex=TTL)

        if not settings.LOCAL_DEV:
            # Mark in-use centrally when attaching to a run
            pass
        warm_runner = meta

    # Prepare test files if needed
    if test_slug and org_id and db:
        file_data = await _prepare_test_files(test_slug, org_id, db)
        if file_data.get("files"):
            await redis_client.set(
                f"session:{session_id}:files",
                json.dumps(file_data["files"]),
                ex=300,  # 5 minutes to provision
            )
            logger.info(
                f"[START WORKER] Stored {len(file_data['files'])} files for provisioning"
            )

    # Store auth context if provided
    if auth_context:
        await redis_client.set(
            f"session:{session_id}:auth_context", json.dumps(auth_context), ex=TTL
        )

    # Store auth module info in session metadata
    if test_slug and org_id and db:
        from backend.app.features.tests.crud import get_test_case_by_slug

        test_data = get_test_case_by_slug(db, org_id, test_slug)
        if test_data:
            meta = warm_runner

            # If this IS an auth module being run, store its own ID
            if is_auth_module:
                meta["auth_module_id"] = test_data.id
                meta["is_auth_module_run"] = True
                logger.info(
                    f"[START WORKER] Running auth module itself - storing auth_module_id {test_data.id}"
                )
            # If this is a regular test with an auth module
            elif test_data.auth_module_id:
                meta["auth_module_id"] = test_data.auth_module_id
                logger.info(
                    f"[START WORKER] Test has auth_module_id {test_data.auth_module_id}"
                )

            meta["org_id"] = org_id
            meta["test_slug"] = test_slug

            # Update Redis with the enhanced metadata
            await redis_client.set(f"session:{session_id}", json.dumps(meta), ex=TTL)
            logger.info(
                "Updated session metadata",
                category=LogCategory.WORKER,
                session_id=session_id,
            )

    # Start browser initialization in background after runner is ready
    if await wait_for_runner_ready(session_id, timeout=10):
        logger.info(
            "Runner ready, starting browser initialization",
            category=LogCategory.WORKER,
            session_id=session_id,
        )

        # Create background task for initialization
        asyncio.create_task(
            initialize_browser_session(
                session_id=session_id,
                test_slug=test_slug,
                org_id=org_id,
                start_url=start_url,
                db=db,
            )
        )
    else:
        logger.warning(
            "Runner not ready within timeout",
            category=LogCategory.WORKER,
            session_id=session_id,
        )
        # Still set the start URL for when runner connects
        if start_url:
            await redis_client.set(f"session:{session_id}:start_url", start_url, ex=60)

    # Ensure warm pool is replenished
    if not settings.LOCAL_DEV:
        asyncio.create_task(_ensure_idle(DESIRED_IDLE))

    # Debug log what we're returning
    logger.info(
        "Returning session data to frontend",
        category=LogCategory.WORKER,
        session_id=warm_runner.get("sessionId"),
        container_id=warm_runner.get("container_id"),
        warm_runner_id=warm_runner.get("warm_runner_id"),
        full_data=warm_runner,
    )
    logger.debug(
        f"[PERF_TIMING] session_id={session_id} step=response_sent time={int(time.time() * 1000)} elapsed={int(time.time() * 1000) - start_time_ms}"
    )

    # Fix field name casing to match WorkerMetadata schema
    if "devtoolsUrl" in warm_runner:
        warm_runner["devToolsUrl"] = warm_runner.pop("devtoolsUrl")

    return warm_runner


async def send_session_event(
    session_id: str, event_type: str, data: Dict[str, Any]
) -> None:
    """Send an event to the session's WebSocket clients."""
    router = WebSocketRouter()
    event = {
        "type": event_type,
        "data": data,
        "timestamp": datetime.utcnow().isoformat(),
    }

    await router.send_message(
        session_id, ConnectionType.STEPS, event, MessagePriority.HIGH
    )

    logger.info(
        f"[BROWSER_INIT] Sent event {event_type} to session {session_id}: {data}"
    )


async def wait_for_navigation_complete(session_id: str, timeout: int = 10) -> bool:
    """Wait for navigation to complete with timeout."""
    redis_client = await _redis()
    start_time = time.time()

    while time.time() - start_time < timeout:
        # Check if runner has reported navigation complete
        nav_status = await redis_client.get(f"session:{session_id}:nav_status")
        if nav_status == "complete":
            return True

        # Also check current URL isn't about:blank
        current_url = await redis_client.get(f"session:{session_id}:current_url")
        if current_url and current_url != "about:blank":
            return True

        await asyncio.sleep(0.5)

    return False


async def get_current_browser_url(session_id: str) -> Optional[str]:
    """Get the current URL from the browser."""
    redis_client = await _redis()
    return await redis_client.get(f"session:{session_id}:current_url")


async def wait_for_step_complete(
    session_id: str, step_id: str, timeout: int = 30
) -> bool:
    """Wait for a specific step to complete."""
    redis_client = await _redis()
    start_time = time.time()

    while time.time() - start_time < timeout:
        step_status = await redis_client.get(
            f"session:{session_id}:step:{step_id}:status"
        )
        if step_status in ["complete", "failed"]:
            return step_status == "complete"
        await asyncio.sleep(0.5)

    return False


async def handle_auth_module_initialization(
    session_id: str, test: TestCase, org_id: int, db: Session
) -> None:
    """Handle auth module validation and execution."""
    from backend.app.features.runs.service import (
        determine_auth_strategy,
        get_auth_context_for_test,
    )

    router = WebSocketRouter()

    # Get auth context and strategy
    auth_context = await get_auth_context_for_test(test, org_id, db)
    auth_strategy = await determine_auth_strategy(test, auth_context, db=db)

    # Apply cached auth context if available
    if auth_context and auth_strategy["should_validate_auth"]:
        logger.info(
            f"[AUTH_INIT] Applying cached auth context for session {session_id}"
        )

        apply_cmd = {
            "type": "execute",
            "payload": {
                "verb": "APPLY_AUTH_CONTEXT",
                "id": f"apply-auth-{uuid.uuid4()}",
                "args": {
                    "cookies": auth_context.get("cookies", []),
                    "localStorage": auth_context.get("localStorage", {}),
                    "sessionStorage": auth_context.get("sessionStorage", {}),
                },
            },
        }

        await router.send_message(
            session_id, ConnectionType.CONTROL, apply_cmd, MessagePriority.HIGH
        )

        # Wait for auth context to be applied
        await asyncio.sleep(2)

        # Validate auth
        current_url = await get_current_browser_url(session_id)
        if auth_strategy["expected_redirect_url"] and current_url:
            is_valid = auth_strategy["expected_redirect_url"] in current_url

            if is_valid:
                await send_session_event(
                    session_id,
                    "auth_validated",
                    {"status": "valid", "method": "cached_context"},
                )
                logger.info(
                    f"[AUTH_INIT] Auth validated from cache for session {session_id}"
                )
                return

    # Run auth module steps if needed
    if auth_strategy["should_run_auth_module"] and test.auth_module_id:
        logger.info(f"[AUTH_INIT] Running auth module steps for session {session_id}")

        auth_module = (
            db.query(TestCase).filter(TestCase.id == test.auth_module_id).first()
        )

        if auth_module and auth_module.compiled_steps:
            steps = auth_module.compiled_steps

            await send_session_event(
                session_id, "auth_started", {"total_steps": len(steps)}
            )

            # Execute each auth step
            for i, step in enumerate(steps):
                step_id = f"auth-step-{i}"
                step_cmd = {
                    "type": "execute",
                    "payload": {
                        "verb": step["verb"],
                        "id": step_id,
                        "args": step.get("args", {}),
                    },
                }

                logger.info(
                    f"[AUTH_INIT] Executing auth step {i+1}/{len(steps)}: {step['verb']}"
                )

                await router.send_message(
                    session_id, ConnectionType.CONTROL, step_cmd, MessagePriority.HIGH
                )

                # Wait for step completion
                if not await wait_for_step_complete(session_id, step_id):
                    logger.error(f"[AUTH_INIT] Auth step {i+1} timed out")
                    await send_session_event(
                        session_id, "auth_failed", {"step": i + 1, "reason": "timeout"}
                    )
                    return

                # Send progress update
                await send_session_event(
                    session_id, "auth_progress", {"current": i + 1, "total": len(steps)}
                )

            # Save new auth context
            # Get browser context via WebSocket command
            get_context_cmd = {
                "type": "execute",
                "payload": {
                    "verb": "GET_BROWSER_CONTEXT",
                    "id": f"get-context-{uuid.uuid4()}",
                    "args": {},
                },
            }

            await router.send_message(
                session_id,
                ConnectionType.CONTROL,
                get_context_cmd,
                MessagePriority.HIGH,
            )

            # Wait for context response (simplified for now)
            await asyncio.sleep(1)

            # TODO: Implement proper context retrieval and saving
            # new_context = await get_browser_context_response(session_id)
            # await save_auth_context_for_test(test, org_id, new_context, db)

            await send_session_event(
                session_id, "auth_completed", {"status": "success"}
            )
            logger.info(f"[AUTH_INIT] Auth module completed for session {session_id}")


async def initialize_browser_session(
    session_id: str,
    test_slug: Optional[str],
    org_id: Optional[int],
    start_url: Optional[str],
    db: Session,
) -> None:
    """
    Initialize browser session with proper navigation and auth setup.
    Runs sequentially after runner connection is established.
    """
    router = WebSocketRouter()
    await _redis()

    logger.info(
        f"[BROWSER_INIT] Starting initialization for session {session_id}, "
        f"test_slug={test_slug}, org_id={org_id}, start_url={start_url}"
    )

    try:
        # Step 1: Determine base URL
        base_url = start_url
        test = None

        if not base_url and test_slug:
            test = db.query(TestCase).filter(TestCase.slug == test_slug).first()
            if test and test.suite_id:
                from backend.app.features.suites.models import Suite
                from backend.app.features.tests.models import BaseUrl

                suite = db.query(Suite).filter(Suite.id == test.suite_id).first()
                if suite and suite.base_url_id:
                    base_url_obj = (
                        db.query(BaseUrl)
                        .filter(BaseUrl.id == suite.base_url_id)
                        .first()
                    )
                    if base_url_obj:
                        base_url = base_url_obj.url

        # Step 2: Navigate to base URL (robust for ECS warm pool)
        if base_url:
            logger.info(
                "[BROWSER_INIT] Preparing initial navigation",
                session_id=session_id,
                base_url=base_url,
            )

            # Ensure control WS is available for this session mapping before sending
            try:
                from backend.app.features.worker.ws_registry import registry as wsreg

                connected = False
                for _ in range(40):  # up to ~10s (40 * 0.25)
                    try:
                        if await wsreg.has_connection(
                            session_id, ConnectionType.CONTROL
                        ):
                            connected = True
                            break
                    except Exception:
                        pass
                    await asyncio.sleep(0.25)
                if not connected:
                    logger.warning(
                        "[BROWSER_INIT] Control WS not connected for session; proceeding anyway",
                        session_id=session_id,
                    )
            except Exception as e:
                # If registry not available, proceed best-effort
                logger.warning(
                    "[BROWSER_INIT] WS registry check failed; proceeding best-effort",
                    session_id=session_id,
                    error=str(e),
                )

            # Preferred: ENV_SETUP on control so runner self-navigates
            env_cmd = {
                "type": "set_env",
                "env": {"BASE_URL": base_url, "START_URL": base_url},
                "baseUrl": base_url,
            }
            env_sent = await router.send_message(
                session_id,
                ConnectionType.CONTROL,
                env_cmd,
                priority=MessagePriority.HIGH,
            )
            logger.info(
                "[BROWSER_INIT] ENV_SETUP sent",
                session_id=session_id,
                sent=bool(env_sent),
            )

            # Verification helper: poll current URL until it matches base_url
            async def _verify_url(timeout_s: float = 8.0) -> bool:
                deadline = time.time() + timeout_s
                while time.time() < deadline:
                    try:
                        cur = await get_current_browser_url(session_id)
                        logger.info(
                            "[BROWSER_INIT] URL check",
                            session_id=session_id,
                            current_url=cur or "",
                            target_url=base_url,
                        )
                        if cur == base_url:
                            return True
                    except Exception as e:
                        logger.warning(
                            "[BROWSER_INIT] URL check failed",
                            session_id=session_id,
                            error=str(e),
                        )
                    await asyncio.sleep(0.5)
                return False

            ok = await _verify_url(8.0)
            if not ok:
                # Fallback: if steps WS is up, send explicit NAVIGATE over steps
                try:
                    from backend.app.features.worker.ws_registry import (
                        registry as wsreg2,
                    )

                    steps_up = await wsreg2.has_connection(
                        session_id, ConnectionType.STEPS
                    )
                except Exception:
                    steps_up = False

                if steps_up:
                    nav_cmd = {
                        "type": "execute",
                        "payload": {
                            "verb": "NAVIGATE",
                            "id": f"init-nav-{uuid.uuid4()}",
                            "args": {
                                "url": base_url,
                                "waitUntil": "domcontentloaded",
                                "timeout": 30000,
                            },
                        },
                    }
                    nav_sent = await router.send_message(
                        session_id,
                        ConnectionType.STEPS,
                        nav_cmd,
                        priority=MessagePriority.HIGH,
                    )
                    logger.info(
                        "[BROWSER_INIT] Fallback NAVIGATE over steps",
                        session_id=session_id,
                        sent=bool(nav_sent),
                    )
                    ok = await _verify_url(6.0)

            if ok:
                await send_session_event(
                    session_id, "navigation_complete", {"url": base_url}
                )
                logger.info(
                    "[BROWSER_INIT] Initial navigation verified",
                    session_id=session_id,
                    final_url=base_url,
                )
            else:
                await send_session_event(
                    session_id,
                    "navigation_failed",
                    {"url": base_url, "reason": "verification_timeout"},
                )
                logger.warning(
                    "[BROWSER_INIT] Initial navigation not verified",
                    session_id=session_id,
                    target_url=base_url,
                )

        # Step 3: Handle auth module if needed
        if test and test.auth_module_id and org_id:
            await handle_auth_module_initialization(
                session_id=session_id, test=test, org_id=org_id, db=db
            )

        # Step 4: Send final ready event
        current_url = (
            await get_current_browser_url(session_id) or base_url or "about:blank"
        )
        await send_session_event(
            session_id, "browser_ready", {"url": current_url, "initialized": True}
        )

        logger.info(
            f"[BROWSER_INIT] Initialization complete for session {session_id}, "
            f"final URL: {current_url}"
        )

    except Exception as e:
        logger.error(f"[BROWSER_INIT] Error initializing session {session_id}: {e}")
        await send_session_event(session_id, "initialization_error", {"error": str(e)})


async def wait_for_runner_ready(session_id: str, timeout: int = 30) -> bool:
    """Wait for runner to be ready and connected."""

    start_time = time.time()

    while time.time() - start_time < timeout:
        has_connection = await registry.has_connection(
            session_id, ConnectionType.CONTROL
        )
        if has_connection:
            return True
        await asyncio.sleep(0.5)

    return False


async def stop_worker_session(session_id: str) -> StopWorkerResult:
    """
    Stop a worker session.

    Args:
        session_id: The session ID to stop

    Returns:
        Status dictionary
    """
    logger.info(f"DEBUG_RUNNER: [SESSION_STOP] session_id={session_id}")
    logger.info(
        "Stopping worker session",
        category=LogCategory.WORKER,
        session_id=session_id,
        operation="stop_worker_session",
    )

    redis_client = await _redis()
    # Get session metadata
    meta_json = await redis_client.get(f"session:{session_id}")
    if not meta_json:
        logger.info(
            "Session not found", category=LogCategory.WORKER, session_id=session_id
        )
        return StopWorkerResult(status="not_found")

    meta = json.loads(meta_json)
    logger.info(
        "Session metadata found",
        category=LogCategory.WORKER,
        session_id=session_id,
        container_id=meta.get("container_id"),
        warm_runner_id=meta.get("warm_runner_id"),
    )
    logger.debug(
        f"[STOP WORKER] Session metadata: container_id={meta.get('container_id')}, warm_runner_id={meta.get('warm_runner_id')}"
    )

    # Get current pool status before any action
    status_before = await pool_status()
    logger.info(
        f"[STOP WORKER] Pool status BEFORE: idle={status_before['idle']}, in_use={status_before['in_use']}, total={status_before['total']}"
    )

    # WARM POOL FIX: Check if this session was using a warm runner
    warm_runner_id = meta.get("warm_runner_id")
    if warm_runner_id:
        logger.info(
            f"DEBUG_RUNNER: [WARM_POOL_RETURN_START] session_id={session_id} warm_id={warm_runner_id}"
        )
        logger.info(
            "Returning warm runner to pool",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            warm_runner_id=warm_runner_id,
            returning_to_pool=True,
        )

        # Get the warm runner's metadata from in-use set via centralized listing
        from backend.app.features.worker.pool_service import (
            list_in_use_meta as pool_list_in_use,
        )

        in_use_runners = [json.dumps(m) for m in await pool_list_in_use()]
        logger.info(
            "Current in-use runners",
            category=LogCategory.WARM_POOL,
            count=len(in_use_runners),
        )
        warm_runner_meta = None

        # CRITICAL FIX: If in-use set is empty, reconstruct metadata from session
        if not in_use_runners and meta.get("taskArn"):
            logger.warning(
                "In-use set is empty! Reconstructing from session metadata",
                category=LogCategory.WARM_POOL,
            )
            warm_runner_meta = {
                "sessionId": warm_runner_id,  # Original warm runner ID
                "taskArn": meta.get("taskArn"),
                "devToolsUrl": meta.get("devToolsUrl", ""),
                "container_id": meta.get("container_id"),
                "digest": meta.get("digest", "unknown"),
            }
            logger.info(
                "Reconstructed metadata for warm runner",
                category=LogCategory.WARM_POOL,
                warm_runner_id=warm_runner_id,
            )
        else:
            for runner_json in in_use_runners:
                runner = json.loads(runner_json)
                # FIXED: Look for the runner with the current session ID that has the warm_runner_id field
                if (
                    runner.get("sessionId") == session_id
                    and runner.get("warm_runner_id") == warm_runner_id
                ):
                    warm_runner_meta = runner
                    logger.debug(
                        f"[STOP WORKER] Found warm runner metadata: container_id={runner.get('container_id')}, warm_runner_id={runner.get('warm_runner_id')}"
                    )
                    break

        if warm_runner_meta:
            # Send WARM_POOL_RESET command before returning to pool
            logger.info(
                f"[STOP WORKER] Sending WARM_POOL_RESET to warm runner {warm_runner_id} before returning to pool"
            )

            try:
                # Send reset command via router to the warm runner
                reset_cmd = {
                    "type": "execute",
                    "payload": {
                        "verb": "WARM_POOL_RESET",
                        "id": f"reset-{session_id}-{int(time.time())}",
                        "args": {},
                    },
                }

                # Send to the warm runner (using its warm-* ID)
                await router.send_message(
                    warm_runner_id,
                    ConnectionType.CONTROL,
                    reset_cmd,
                    priority=MessagePriority.HIGH,
                )

                # Give it a moment to process the reset
                await asyncio.sleep(0.5)
                logger.info(
                    "Warm pool reset sent",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    warm_id=warm_runner_id,
                )
            except Exception as e:
                logger.error(
                    "Failed to send warm pool reset",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    warm_id=warm_runner_id,
                    error=str(e),
                )
                # Continue anyway - better to have a potentially dirty runner than leak it

            # Return warm runner to idle pool instead of stopping it
            logger.info(
                "Returning warm runner to idle pool",
                category=LogCategory.WARM_POOL,
                warm_runner_id=warm_runner_id,
            )

            # Remove from in-use via centralized release
            from backend.app.features.worker.pool_service import (
                release_by_warm_id as pool_release,
            )

            await pool_release(warm_runner_id)

            # Note: centralized release does not return removed count
            removed = 1
            if removed == 0:
                logger.warning(
                    "No entries found in in-use set for session",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                )
            else:
                logger.info(
                    "Removed from in-use set",
                    category=LogCategory.WARM_POOL,
                    removed_count=removed,
                )

            # CRITICAL: Restore the original session ID before returning to pool
            warm_runner_meta["sessionId"] = warm_runner_id
            # Remove the warm_runner_id field as it's no longer needed
            warm_runner_meta.pop("warm_runner_id", None)

            # Add back to idle pool with original session ID
            # Return to idle is handled by pool_service.release_by_warm_id
            logger.info(
                f"[STOP WORKER] Returned to idle pool with restored sessionId={warm_runner_id}"
            )

            # Clean up session mappings
            await router.unregister_session_mapping(warm_runner_id)
            await _cleanup_mappings(session_id, redis_client)

            # Clean up the mapped session's Redis keys (but not the warm runner's)
            keys_to_delete = [
                f"session:{session_id}",
                f"session:{session_id}:files",
                f"session:{session_id}:auth_context",
                f"session:{session_id}:start_url",
                # Don't delete heartbeat for the user session - it doesn't have one
                # The warm runner keeps its own heartbeat under its warm-* ID
            ]
            await redis_client.delete(*keys_to_delete)

            # Make sure the warm runner's heartbeat is fresh
            # The runner maintains its own heartbeat under its warm-* session ID
            await redis_client.set(
                f"{RUNNER_HEARTBEAT_KEY}{warm_runner_id}",
                str(time.time()),
                ex=RUNNER_HEARTBEAT_TTL * 2,  # Give it 2x TTL to be safe
            )
            logger.info(
                "Refreshed heartbeat for warm runner",
                category=LogCategory.WARM_POOL,
                warm_runner_id=warm_runner_id,
            )

            logger.info(
                "Warm runner returned to pool",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
                warm_runner_id=warm_runner_id,
                returned_to="idle_pool",
            )

            # Clean up recording processor
            if session_id in _recording_processors:
                await _recording_processors[session_id].clear()
                del _recording_processors[session_id]

            # Get pool status after returning to pool
            status_after = await pool_status()
            logger.info(
                "Pool status after returning runner",
                category=LogCategory.WARM_POOL,
                idle=status_after["idle"],
                in_use=status_after["in_use"],
                total=status_after["total"],
                message="Successfully returned warm runner to pool",
            )

            return StopWorkerResult(status="returned_to_pool")

    # Not a warm runner - proceed with normal shutdown
    logger.info(
        "Session stopped",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
        is_warm_runner=False,
        message="Not a warm runner, proceeding with normal shutdown",
    )

    # Remove from in-use via centralized release
    from backend.app.features.worker.pool_service import (
        release_by_warm_id as pool_release,
    )

    await pool_release(session_id)
    # Clean up Redis keys
    keys_to_delete = [
        f"session:{session_id}",
        f"session:{session_id}:files",
        f"session:{session_id}:auth_context",
        f"session:{session_id}:start_url",
        f"{RUNNER_HEARTBEAT_KEY}{session_id}",
        f"{RUNNER_START_TIME_KEY}{session_id}",
    ]
    await redis_client.delete(*keys_to_delete)

    # Stop the runner
    try:
        await stop_runner(meta)
        logger.info(
            "Successfully stopped runner",
            category=LogCategory.WORKER,
            session_id=session_id,
        )
    except Exception as e:
        logger.error(
            "Error stopping runner",
            category=LogCategory.WORKER,
            session_id=session_id,
            error=str(e),
        )

    # Clean up recording processor
    if session_id in _recording_processors:
        await _recording_processors[session_id].clear()
        del _recording_processors[session_id]

    # Ensure warm pool is maintained
    if not settings.LOCAL_DEV:
        asyncio.create_task(_ensure_idle(DESIRED_IDLE))

    return StopWorkerResult(status="stopped")


async def periodic_warm_pool_health_check() -> None:
    """
    Periodically check the health of the warm pool and maintain desired size.
    """
    logger.info(
        "Starting periodic warm pool health check", category=LogCategory.WARM_POOL
    )

    # TEMPORARY: Disable health checks to debug mapping issues
    # return

    redis_client = await _redis()
    while True:
        try:
            # Record health check time
            check_start = time.time()
            await redis_client.set(HEALTH_CHECK_KEY, str(check_start))
            logger.info(
                "Running periodic health check",
                category=LogCategory.WARM_POOL,
                timestamp=time.strftime(
                    "%Y-%m-%d %H:%M:%S", time.localtime(check_start)
                ),
            )
            logger.debug(
                f"[HEALTH CHECK] Health check interval: {HEALTH_CHECK_INTERVAL}s, Heartbeat TTL: {RUNNER_HEARTBEAT_TTL}s"
            )

            # Sync Redis state with Docker containers first
            try:
                from .pool_sync import enforce_pool_limit, sync_warm_pool_with_docker

                sync_stats = await sync_warm_pool_with_docker()
                if any(sync_stats.values()):
                    logger.info(
                        "Pool sync performed",
                        category=LogCategory.WARM_POOL,
                        sync_stats=sync_stats,
                    )

                # Enforce maximum pool size to prevent unbounded growth
                removed = await enforce_pool_limit(max_total=DESIRED_IDLE * 3)
                if removed > 0:
                    logger.info(
                        "Enforced pool limit, removed excess runners",
                        category=LogCategory.WARM_POOL,
                        removed_count=removed,
                    )
            except Exception as e:
                logger.error(
                    "Pool sync error", category=LogCategory.WARM_POOL, error=str(e)
                )

            # Clean up disconnected runners
            logger.info("Starting cleanup phase", category=LogCategory.WARM_POOL)
            cleaned = await cleanup_disconnected_runners()

            # Clean up orphaned tasks
            orphaned = await cleanup_orphaned_tasks()

            # Get current status
            status = await pool_status()
            logger.info("Pool status", category=LogCategory.WARM_POOL, status=status)

            # Compare with actual ECS tasks
            ecs_comparison = await count_actual_ecs_tasks()

            # If there's a mismatch, sync the pool
            if (
                ecs_comparison.get("mismatch")
                and not settings.LOCAL_DEV
                and not settings.CONTAINER_MODE == "docker"
            ):
                logger.info(
                    "Detected mismatch, syncing pool with ECS",
                    category=LogCategory.WARM_POOL,
                )
                sync_result = await sync_pool_with_ecs()
                logger.info(
                    "Pool sync completed",
                    category=LogCategory.WARM_POOL,
                    sync_result=sync_result,
                )

            # Log detailed pool health metrics
            if status["idle"] > 0 or status["in_use"] > 0:
                logger.info(
                    "Pool health check",
                    category=LogCategory.WARM_POOL,
                    idle=status["idle"],
                    in_use=status["in_use"],
                )

                # Check individual runner health (idle listing via centralized service)
                from backend.app.features.worker.pool_service import (
                    list_idle_meta as pool_list_idle,
                )

                idle_tasks = [json.dumps(m) for m in await pool_list_idle()]
                healthy_idle = 0
                for task_json in idle_tasks:
                    try:
                        task = json.loads(task_json)
                        session_id = task.get("sessionId")
                        control_conn = await registry.get_connection_info(
                            session_id, ConnectionType.CONTROL
                        )
                        if control_conn:
                            healthy_idle += 1
                    except Exception:
                        pass

                if healthy_idle < status["idle"]:
                    logger.warning(
                        "Not all idle runners are healthy",
                        category=LogCategory.WARM_POOL,
                        healthy_idle=healthy_idle,
                        total_idle=status["idle"],
                    )

            # Ensure we have enough idle runners
            if status["idle"] < DESIRED_IDLE:
                needed = DESIRED_IDLE - status["idle"]
                logger.info(
                    "Pool needs more idle runners",
                    category=LogCategory.WARM_POOL,
                    current_idle=status["idle"],
                    needed=needed,
                    target=DESIRED_IDLE,
                )
                await _ensure_idle(DESIRED_IDLE)
                logger.info(
                    "Called _ensure_idle to replenish pool",
                    category=LogCategory.WARM_POOL,
                )
            elif (
                status["idle"] > DESIRED_IDLE * 3
            ):  # Changed from 2x to 3x to be less aggressive
                # Clean up excess idle runners to save resources, but verify they're truly excess
                excess = status["idle"] - (DESIRED_IDLE * 2)  # Keep 2x target as buffer
                logger.warning(
                    f"[HEALTH CHECK] Too many idle runners ({status['idle']}), target is {DESIRED_IDLE}, considering removing {excess} excess runners"
                )

                removed_count = 0
                for _ in range(excess):
                    try:
                        # Prefer centralized retire flow; reconciler will replace these runners as needed
                        from backend.app.features.worker.pool_service import (
                            list_idle_meta,
                            retire,
                        )

                        idle_list = await list_idle_meta()
                        if not idle_list:
                            break
                        task = idle_list[0]
                        session_id = task.get("sessionId", "")

                        # Verify runner is truly disconnected before removing
                        has_connection = await registry.has_connection(
                            session_id, ConnectionType.CONTROL
                        )
                        if has_connection:
                            logger.info(
                                "Runner still has active connection, keeping idle",
                                category=LogCategory.WARM_POOL,
                                session_id=session_id,
                            )
                            continue

                        await retire(session_id)
                        logger.info(
                            "Removed excess runner",
                            category=LogCategory.WARM_POOL,
                            session_id=session_id,
                            reason="excess_idle",
                            message="no active connection",
                        )
                        removed_count += 1
                    except Exception as e:
                        logger.error(
                            "Error processing excess runner",
                            category=LogCategory.WARM_POOL,
                            error=str(e),
                        )
                logger.info(
                    "Actually removed excess runners",
                    category=LogCategory.WARM_POOL,
                    removed_count=removed_count,
                )

            elapsed = time.time() - check_start
            final_status = await pool_status()
            logger.info(
                "Health check completed",
                category=LogCategory.WARM_POOL,
                elapsed_seconds=round(elapsed, 1),
                cleaned=cleaned,
                orphaned=orphaned,
                final_idle=final_status["idle"],
                final_in_use=final_status["in_use"],
            )
            logger.info(
                "Next health check scheduled",
                category=LogCategory.WARM_POOL,
                interval_seconds=HEALTH_CHECK_INTERVAL,
            )

        except Exception as e:
            logger.error(
                "Error in periodic health check",
                category=LogCategory.WARM_POOL,
                error=str(e),
                exc_info=True,
            )

        # Wait before next check
        await asyncio.sleep(HEALTH_CHECK_INTERVAL)


async def restart_worker(
    start_url: Optional[str] = None,
    headless_mode: bool = True,
) -> RestartWorkerResult:
    """
    Restart the worker with a fresh session.

    Args:
        start_url: Optional URL to start the browser at
        headless_mode: Whether to run in headless mode

    Returns:
        Metadata about the new worker session
    """
    logger.info(f"Restarting worker session, start_url={start_url}")

    redis_client = await _redis()
    # Get all sessions from Redis
    sessions = []
    for key in await redis_client.keys("session:*"):
        session_id = key.split(":")[1]
        sessions.append(session_id)

    logger.info(f"Found {len(sessions)} active sessions")

    # Stop the first session (if any)
    # if sessions:
    #     logger.info(f"Stopping session {sessions[0]}")
    #     await stop_worker_session(sessions[0])

    # Start a fresh session
    logger.info("Starting fresh session")
    return await start_worker_session(
        start_url=start_url,
        headless_mode=headless_mode,
    )


async def scale_warm_pool(desired_idle: int) -> PoolScaleResult:
    """
    Request scaling of the warm pool by updating target and triggering reconciliation.

    Args:
        desired_idle: Target number of idle tasks in the pool

    Returns:
        Status before and after triggering reconciliation
    """
    logger.info(f"Requesting warm pool scale to {desired_idle} idle tasks")

    redis_client = await _redis()
    before = await pool_status()

    # Update the target pool size for the reconciler to pick up
    await redis_client.set(
        "pool:target_idle_override", str(desired_idle), ex=300
    )  # 5 minute override

    # Trigger immediate reconciliation via pub/sub
    await redis_client.publish("runner:burst_needed", json.dumps({"reconcile": True}))

    # Wait a bit for reconciliation to happen
    await asyncio.sleep(2)

    after = await pool_status()

    logger.info(f"Pool scale requested - Before: {before}, After: {after}")
    return PoolScaleResult(before=before, after=after)


async def _provision_files_to_runner(
    session_id: str, agent_ws: Optional[WebSocket] = None
) -> bool:
    """
    Common logic to provision files to a runner via WebSocket or Redis pub/sub.

    Args:
        session_id: The session ID
        agent_ws: The agent WebSocket connection (optional, will use Redis if not available)

    Returns:
        True if files were provisioned successfully
    """
    logger.info("[PROVISION] Starting file provisioning")
    logger.debug(f"[PROVISION] Session ID: {session_id}")
    logger.debug(f"[PROVISION] Agent WS: {agent_ws}")
    logger.debug(
        f"[PROVISION] Agent WS state: {agent_ws.client_state if agent_ws else 'None'}"
    )
    logger.debug(f"[PROVISION] LOCAL_DEV: {settings.LOCAL_DEV}")

    if settings.LOCAL_DEV:
        logger.info("[PROVISION] Skipping - LOCAL_DEV mode uses volume mounts")
        return False

    redis_key = f"session:{session_id}:files"
    logger.debug(f"[PROVISION] Checking Redis key: {redis_key}")

    redis_client = await _redis()
    files_json = await redis_client.get(redis_key)
    if not files_json:
        logger.info("[PROVISION] No files found in Redis")

        # Debug: Check what keys exist
        all_keys = await redis_client.keys("session:*:files")
        logger.debug(f"[PROVISION] All file keys in Redis: {all_keys}")

        return False

    files_metadata = json.loads(files_json)
    logger.info(f"[PROVISION] Found {len(files_metadata)} files in Redis")
    for i, f in enumerate(files_metadata):
        logger.debug(f"[PROVISION]   File {i+1}: {f['filename']} ({f['size']} bytes)")

    # Download files from S3
    files_to_send = []
    for file_meta in files_metadata:
        try:
            # Import here to avoid circular dependency
            from backend.app.features.tests.s3 import download_test_file

            logger.debug(f"[PROVISION] Downloading {file_meta['filename']} from S3...")
            content = await download_test_file(file_meta["s3_key"])
            if content:
                # Encode to base64 for transmission
                encoded_content = base64.b64encode(content).decode("utf-8")
                files_to_send.append(
                    FileToSend(
                        filename=file_meta["filename"],
                        content=encoded_content,
                        size=file_meta["size"],
                    )
                )
                logger.debug(
                    f"[PROVISION] Downloaded {file_meta['filename']} ({len(content)} bytes)"
                )
            else:
                logger.error(f"[PROVISION] Failed to download {file_meta['filename']}")
        except Exception as e:
            logger.error(f"[PROVISION] Error downloading {file_meta['filename']}: {e}")
            import traceback

            traceback.print_exc()

    if not files_to_send:
        logger.error("[PROVISION] No files successfully downloaded")
        return False

    # Send provision command
    provision_cmd = ProvisionCommand(type="provision_files", files=files_to_send)

    # If we have a WebSocket, use it
    if agent_ws and agent_ws.client_state == WebSocketState.CONNECTED:
        try:
            logger.info(
                f"[PROVISION] Sending provision command via WebSocket ({len(files_to_send)} files)"
            )
            await agent_ws.send_text(json.dumps(dict(provision_cmd)))
            logger.info("[PROVISION] Files sent via WebSocket")

            # Clean up Redis key after successful provision
            await redis_client.delete(redis_key)
            return True
        except Exception as e:
            logger.error(f"[PROVISION] Failed to send via WebSocket: {e}")

    # Otherwise try routing through the registry/router
    else:
        # Check if runner is connected via registry
        control_conn = await registry.get_connection_info(
            session_id, ConnectionType.CONTROL
        )
        if control_conn:
            try:
                logger.info(
                    f"[PROVISION] Sending provision command via router to process {control_conn.process_id}"
                )
                sent = await router.send_message(
                    session_id,
                    ConnectionType.CONTROL,
                    dict(provision_cmd),
                    MessagePriority.HIGH,
                )
                if sent:
                    logger.info("[PROVISION] Files sent via router")
                    await redis_client.delete(redis_key)
                    return True
                else:
                    logger.error("[PROVISION] Router failed to deliver message")
            except Exception as e:
                logger.error(
                    "Failed to send file provision command",
                    category=LogCategory.WORKER,
                    session_id=session_id,
                    error=str(e),
                )
                import traceback

                traceback.print_exc()
        else:
            logger.warning(
                f"[PROVISION] No available method to send files to session {session_id}"
            )

    return False
