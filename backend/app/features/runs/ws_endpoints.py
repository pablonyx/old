"""WebSocket endpoints for real-time run updates."""
import logging
from typing import Optional

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from backend.app.core.db import get_db
from backend.app.dependencies import get_current_user
from backend.app.features.runs.crud import get_run
from backend.app.features.users.models import User
from backend.app.shared.ws_manager import subscribe_to_run
from backend.app.shared.ws_types import (
    RunWebSocketMessage,
    create_error_message,
    create_run_connected_message,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ws", tags=["runs-ws"])


@router.websocket("/runs/{run_id}")
async def run_updates_websocket(
    websocket: WebSocket,
    run_id: str,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user),
) -> None:
    """WebSocket endpoint for real-time run updates.

    Streams NL execution events and other run updates to connected clients.
    """
    await websocket.accept()

    try:
        # Verify the user has access to this run
        run = get_run(
            db,
            run_id,
            org_id=current_user.organization_id if current_user else None,
        )
        if not run:
            error_msg: RunWebSocketMessage = create_error_message(
                "Run not found or access denied"
            )
            await websocket.send_json(error_msg)
            await websocket.close()
            return

        logger.info(f"WebSocket connected for run {run_id}")

        # Send initial connection status
        connected_msg: RunWebSocketMessage = create_run_connected_message(
            run_id=run_id,
            status=run.status,
            execution_mode=getattr(run, "execution_mode", None),
        )
        await websocket.send_json(connected_msg)

        # Subscribe to run events
        async for event in subscribe_to_run(run_id):
            try:
                await websocket.send_json(event)
                logger.debug(f"Sent event to client: {event.get('event')}")
            except Exception as e:
                logger.error(f"Error sending event: {e}")
                break

    except WebSocketDisconnect:
        logger.info(f"WebSocket disconnected for run {run_id}")
    except Exception as e:
        logger.error(f"WebSocket error for run {run_id}: {e}", exc_info=True)
        try:
            final_error_msg: RunWebSocketMessage = create_error_message(str(e))
            await websocket.send_json(final_error_msg)
        except Exception:
            pass
    finally:
        try:
            await websocket.close()
        except Exception:
            pass
