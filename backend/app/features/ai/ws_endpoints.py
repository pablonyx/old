"""WebSocket endpoints for AI test generation."""
import asyncio
import json
from typing import Dict, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.db import get_db
from backend.app.db.redis import redis_client
from backend.app.features.ai.models import (
    DraftTest,
    DraftTestStatus,
)
from backend.app.features.auth.token_service import TokenService
from backend.app.shared.ws_types import (
    AITestGenCancelledMessage,
    AITestGenCompletedMessage,
    AITestGenConnectedMessage,
    AITestGenFailedMessage,
    AITestGenServerMessage,
    create_error_message,
)

logger = get_logger(__name__)

router = APIRouter(prefix="/ai", tags=["ai-websocket"])

# Active WebSocket connections for test generation
_GENERATION_CONNECTIONS: Dict[str, WebSocket] = {}


@router.websocket("/test-gen/{job_id}")
async def ws_test_generation(
    websocket: WebSocket,
    job_id: str,
    token: Optional[str] = Query(None),
    db: Session = Depends(get_db),
) -> None:
    """
    WebSocket endpoint for real-time test generation updates.

    This endpoint:
    1. Authenticates the user via JWT token
    2. Verifies the job belongs to the user's organization
    3. Streams real-time events from the AI agent
    4. Handles clarification requests/responses
    """
    await websocket.accept()

    try:
        # Authenticate user
        if not token:
            error_msg: AITestGenServerMessage = create_error_message(
                "Authentication required"
            )
            await websocket.send_json(error_msg)
            await websocket.close(code=1008, reason="Authentication required")
            return

        token_service = TokenService()
        try:
            claims = await token_service.validate_token(token)
            user_id = int(claims.sub)
            org_id = int(claims.org_id)
        except Exception:
            auth_error_msg: AITestGenServerMessage = create_error_message(
                "Invalid authentication token"
            )
            await websocket.send_json(auth_error_msg)
            await websocket.close(code=1008, reason="Invalid token")
            return

        # Verify job belongs to user's organization
        try:
            job_uuid = UUID(job_id)
            draft_test = (
                db.query(DraftTest)
                .filter(
                    DraftTest.job_id == job_uuid, DraftTest.organization_id == org_id
                )
                .first()
            )

            if not draft_test:
                job_error_msg: AITestGenServerMessage = create_error_message(
                    "Test generation job not found"
                )
                await websocket.send_json(job_error_msg)
                await websocket.close(code=1008, reason="Job not found")
                return
        except ValueError:
            format_error_msg: AITestGenServerMessage = create_error_message(
                "Invalid job ID format"
            )
            await websocket.send_json(format_error_msg)
            await websocket.close(code=1008, reason="Invalid job ID")
            return

        # Store connection
        _GENERATION_CONNECTIONS[job_id] = websocket

        logger.info(
            "WebSocket connected for test generation job",
            category=LogCategory.AI,
            job_id=job_id,
        )

        # Send initial status
        connected_msg: AITestGenConnectedMessage = {
            "event": "connected",
            "data": {
                "job_id": job_id,
                "status": draft_test.status.value,
                "goal": draft_test.goal,
                "starting_url": draft_test.starting_url,
            },
        }
        await websocket.send_json(connected_msg)

        # If job is already complete, send the results
        if draft_test.status == DraftTestStatus.COMPLETED:
            completed_msg: AITestGenCompletedMessage = {
                "event": "generation_completed",
                "data": {
                    "steps": draft_test.steps,
                    "yaml": draft_test.yaml_content,
                    "draft_test_id": draft_test.id,
                },
            }
            await websocket.send_json(completed_msg)
        elif draft_test.status == DraftTestStatus.FAILED:
            logger.debug("Draft test status is FAILED", job_id=job_id)
            failed_msg: AITestGenFailedMessage = {
                "event": "generation_failed",
                "data": {
                    "error": draft_test.errors[0]
                    if draft_test.errors
                    else "Unknown error"
                },
            }
            await websocket.send_json(failed_msg)

        # Subscribe to Redis channel for cross-process events
        pubsub = await redis_client.pubsub()
        channel = f"ai:test-gen:{job_id}"
        await pubsub.subscribe(channel)

        # Handle messages
        async def handle_redis_messages() -> None:
            """Handle messages from Redis pub/sub."""
            logger.info(
                "Starting Redis listener", category=LogCategory.AI, channel=channel
            )
            async for message in pubsub.listen():
                if message["type"] == "message":
                    try:
                        data = json.loads(message["data"])
                        logger.info(
                            "Forwarding Redis message to WebSocket",
                            category=LogCategory.AI,
                            event=data.get("event"),
                            has_data=bool(data.get("data")),
                            job_id=job_id,
                        )
                        await websocket.send_json(data)
                    except Exception as e:
                        logger.error(
                            "Error forwarding Redis message",
                            category=LogCategory.AI,
                            error=str(e),
                        )

        async def handle_websocket_messages() -> None:
            """Handle messages from the WebSocket client."""
            while True:
                try:
                    data = await websocket.receive_json()

                    # Handle clarification answers
                    if data.get("event") == "clarification_answer":
                        # Forward to Celery task via Redis
                        await redis_client.publish(
                            f"ai:clarification:{job_id}", json.dumps(data)
                        )

                    # Handle other messages (e.g., cancel request)
                    elif data.get("event") == "cancel":
                        # Update job status
                        draft_test.status = DraftTestStatus.CANCELLED
                        db.commit()

                        # Notify Celery task
                        await redis_client.publish(
                            f"ai:control:{job_id}", json.dumps({"command": "cancel"})
                        )

                        cancelled_msg: AITestGenCancelledMessage = {
                            "event": "generation_cancelled",
                            "data": {"message": "Test generation cancelled by user"},
                        }
                        await websocket.send_json(cancelled_msg)
                        break

                except WebSocketDisconnect:
                    break
                except Exception as e:
                    logger.error(
                        "Error handling WebSocket message",
                        category=LogCategory.AI,
                        error=str(e),
                    )

        # Run both handlers concurrently
        await asyncio.gather(handle_redis_messages(), handle_websocket_messages())

    except WebSocketDisconnect:
        logger.info(
            "WebSocket disconnected for job", category=LogCategory.AI, job_id=job_id
        )
    except Exception as e:
        logger.error(
            "WebSocket error for job",
            category=LogCategory.AI,
            job_id=job_id,
            error=str(e),
        )
        try:
            final_error_msg: AITestGenServerMessage = create_error_message(str(e))
            await websocket.send_json(final_error_msg)
        except Exception:
            pass
    finally:
        # Cleanup
        if job_id in _GENERATION_CONNECTIONS:
            del _GENERATION_CONNECTIONS[job_id]
        if "pubsub" in locals():
            await pubsub.unsubscribe(channel)
            await pubsub.close()


async def notify_job_event(job_id: str, event: AITestGenServerMessage) -> None:
    """
    Send an event to the WebSocket connection for a job.

    This is called by the Celery task to send events to the frontend.
    If there's no direct WebSocket connection (different process),
    it publishes to Redis instead.
    """
    # Try direct WebSocket first
    if job_id in _GENERATION_CONNECTIONS:
        ws = _GENERATION_CONNECTIONS[job_id]
        try:
            await ws.send_json(event)
            return
        except Exception:
            # Connection might be closed
            del _GENERATION_CONNECTIONS[job_id]

    # Fall back to Redis pub/sub
    channel = f"ai:test-gen:{job_id}"
    await redis_client.publish(channel, json.dumps(event))
