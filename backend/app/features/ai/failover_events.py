"""WebSocket event emitters for AI failover notifications."""
import json
from typing import Optional

import structlog
from redis import Redis

logger = structlog.get_logger(__name__)


def emit_failover_started(
    redis_client: Redis,
    failed_run_id: str,
    test_id: str,
    test_name: str,
    attempt_number: int,
    organization_id: int,
) -> None:
    """Emit a websocket event when AI failover starts."""
    try:
        event = {
            "type": "failover_started",
            "failed_run_id": failed_run_id,
            "test_id": test_id,
            "test_name": test_name,
            "attempt_number": attempt_number,
        }

        # Publish to organization-specific channel
        channel = f"org:{organization_id}:events"
        redis_client.publish(channel, json.dumps(event))

        logger.info(
            "Emitted failover_started event",
            channel=channel,
            failed_run_id=failed_run_id,
            test_id=test_id,
        )
    except Exception as e:
        logger.error("Failed to emit failover_started event", error=str(e))


def emit_failover_progress(
    redis_client: Redis,
    failed_run_id: str,
    stage: str,
    message: str,
    organization_id: int,
) -> None:
    """Emit a websocket event for failover progress updates."""
    try:
        event = {
            "type": "failover_progress",
            "failed_run_id": failed_run_id,
            "stage": stage,
            "message": message,
        }

        channel = f"org:{organization_id}:events"
        redis_client.publish(channel, json.dumps(event))

        logger.info(
            "Emitted failover_progress event",
            channel=channel,
            failed_run_id=failed_run_id,
            stage=stage,
        )
    except Exception as e:
        logger.error("Failed to emit failover_progress event", error=str(e))


def emit_failover_complete(
    redis_client: Redis,
    failed_run_id: str,
    success: bool,
    organization_id: int,
    new_run_id: Optional[str] = None,
    error: Optional[str] = None,
    test_name: Optional[str] = None,
) -> None:
    """Emit a websocket event when failover completes."""
    try:
        event = {
            "type": "failover_complete",
            "failed_run_id": failed_run_id,
            "success": success,
            "new_run_id": new_run_id,
            "error": error,
            "test_name": test_name,
        }

        channel = f"org:{organization_id}:events"
        redis_client.publish(channel, json.dumps(event))

        logger.info(
            "Emitted failover_complete event",
            channel=channel,
            failed_run_id=failed_run_id,
            success=success,
            new_run_id=new_run_id,
        )
    except Exception as e:
        logger.error("Failed to emit failover_complete event", error=str(e))
