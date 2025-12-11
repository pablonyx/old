"""WebSocket endpoints for recording feature."""

from typing import Any, Dict

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from backend.app.core.category_logger import get_logger

# Note: WebSocket endpoints don't use regular dependency injection
from .processor import RecordingProcessor
from .schemas import RecordingSessionInfo
from .service import RecordingSessionManager

logger = get_logger(__name__)

router = APIRouter(prefix="/api/v1/recording", tags=["recording"])

# Global session manager
session_manager = RecordingSessionManager()


@router.websocket("/ws/{session_id}")
async def recording_websocket(websocket: WebSocket, session_id: str) -> None:
    """WebSocket endpoint for recording browser interactions.

    This endpoint handles:
    - Recording event processing
    - Real-time step creation
    - Step status updates
    """
    await websocket.accept()

    # Create recording session
    recording_session = await session_manager.create_session(session_id)

    # Create processor for this session
    async def send_to_client(message: Dict[str, Any]) -> None:
        """Send message to client."""
        await websocket.send_json(message)

    processor = RecordingProcessor(send_to_client)

    try:
        while True:
            # Receive message from client
            data = await websocket.receive_json()
            message_type = data.get("type", "")

            if message_type == "process_recording_event":
                # Process recording event
                event_data = data.get("event", {})
                if event_data:
                    await processor.process_event(event_data)
                    recording_session.event_count += 1

            elif message_type == "start_recording":
                # Clear any previous state
                processor.clear()
                await send_to_client(
                    {"type": "recording.started", "data": {"session_id": session_id}}
                )

            elif message_type == "stop_recording":
                # Finalize any pending steps
                await send_to_client(
                    {
                        "type": "recording.stopped",
                        "data": {
                            "session_id": session_id,
                            "event_count": recording_session.event_count,
                            "step_count": recording_session.step_count,
                        },
                    }
                )

            elif message_type == "ping":
                # Keep-alive ping
                await send_to_client({"type": "pong"})

    except WebSocketDisconnect:
        logger.info(f"Recording WebSocket disconnected for session {session_id}")
    except Exception as e:
        logger.error(f"Error in recording WebSocket: {e}")
    finally:
        # Clean up
        processor.clear()
        await session_manager.end_session(session_id)


@router.get("/sessions/{session_id}", response_model=RecordingSessionInfo)
async def get_recording_session(session_id: str) -> RecordingSessionInfo:
    """Get recording session information."""
    session = await session_manager.get_session(session_id)
    if not session:
        return RecordingSessionInfo(error="Session not found")
    return RecordingSessionInfo(**session.dict())
