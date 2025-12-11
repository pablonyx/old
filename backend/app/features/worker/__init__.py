"""Worker feature module."""

from backend.app.features.worker.endpoints import router
from backend.app.features.worker.schemas import (
    StartWorkerRequest,
    WebsocketMessage,
    WorkerMetadata,
    WorkerStatusResponse,
)
from backend.app.features.worker.service import (
    get_session_metadata,
    restart_worker,
    start_worker_session,
    stop_worker_session,
)
from backend.app.features.worker.startup import (
    handle_control_websocket,
    handle_steps_websocket,
)
from backend.app.generated.command_models import CLICKCommand  # noqa: F401

__all__ = [
    "router",
    "StartWorkerRequest",
    "WorkerMetadata",
    "WorkerStatusResponse",
    "WebsocketMessage",
    "start_worker_session",
    "stop_worker_session",
    "restart_worker",
    "handle_control_websocket",
    "handle_steps_websocket",
    "get_session_metadata",
]
