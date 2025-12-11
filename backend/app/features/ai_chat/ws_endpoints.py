"""WebSocket endpoints for AI chat feature."""

import asyncio
import json
from typing import Dict

import structlog
from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from backend.app.dependencies import get_db
from backend.app.features.ai_chat.service import ChatService
from backend.app.shared.ws_types import (
    AIChatServerMessage,
    AIChatUserMessage,
)

logger = structlog.get_logger(__name__)

router = APIRouter()

# Active WebSocket connections
_CONNECTIONS: Dict[str, WebSocket] = {}


@router.websocket("/ai/chat/ws/{job_id}")
async def chat_websocket(
    websocket: WebSocket, job_id: str, db: Session = Depends(get_db)
) -> None:
    """WebSocket endpoint for AI chat communication."""
    logger.info(f"[CHAT WS] New WebSocket connection attempt for job_id={job_id}")
    logger.info(f"[CHAT WS] Headers: {dict(websocket.headers)}")

    try:
        await websocket.accept()
        logger.info(f"[CHAT WS] WebSocket accepted for job_id={job_id}")
    except Exception as e:
        logger.error(f"[CHAT WS] Failed to accept WebSocket: {e}")
        raise

    _CONNECTIONS[job_id] = websocket

    logger.info(
        f"[CHAT WS] WebSocket connected and stored for chat session job_id={job_id}"
    )

    # Create service instance
    service = ChatService(db)

    # Create tasks for bidirectional communication

    try:
        # Task 1: Forward client messages to agent
        async def forward_client_messages() -> None:
            try:
                while True:
                    data = await websocket.receive_text()
                    message = json.loads(data)

                    logger.debug("Received from client", job_id=job_id, message=message)

                    if message.get("type") == "user_message":
                        user_msg = AIChatUserMessage(
                            type="user_message",
                            text=message.get("text", ""),
                            context=message.get("context"),
                        )
                        # Send to agent via service
                        await service.send_user_message(
                            job_id=job_id,
                            message=user_msg["text"],
                            context=user_msg["context"],
                        )

            except WebSocketDisconnect:
                logger.info("Client disconnected", job_id=job_id)
            except Exception as e:
                logger.error(
                    "Error handling client message", job_id=job_id, error=str(e)
                )

        # Task 2: Stream agent events to client
        async def stream_agent_events() -> None:
            try:
                async for event in service.stream_chat_events(job_id):
                    # Don't echo back user messages
                    if event.get("origin") != "ui":
                        # Type the event as server message
                        server_msg: AIChatServerMessage = event
                        await websocket.send_json(server_msg)

                        # Check for completion
                        if event.get("event") == "chat_complete":
                            break

            except Exception as e:
                logger.error("Error streaming events", job_id=job_id, error=str(e))

        # Run both tasks concurrently
        await asyncio.gather(forward_client_messages(), stream_agent_events())

    except Exception as e:
        logger.error("WebSocket error", job_id=job_id, error=str(e))
    finally:
        # Clean up
        if job_id in _CONNECTIONS:
            del _CONNECTIONS[job_id]

        # Stop the chat session
        try:
            await service.stop_chat_session(job_id)
        except Exception:
            pass

        logger.info("WebSocket connection closed", job_id=job_id)
