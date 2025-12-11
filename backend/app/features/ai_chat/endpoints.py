"""API endpoints for AI chat feature."""


import structlog
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.app.dependencies import get_current_user, get_db
from backend.app.features.ai_chat.schemas import (
    StartChatRequest,
    StartChatResponse,
)
from backend.app.features.ai_chat.service import ChatService
from backend.app.features.users.schemas import SessionResponse

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/ai-chat", tags=["AI Chat"])


@router.post("/start", response_model=StartChatResponse)
async def start_chat_session(
    request: StartChatRequest,
    db: Session = Depends(get_db),
    session: SessionResponse = Depends(get_current_user),
) -> StartChatResponse:
    """Start a new AI chat session.

    This endpoint starts a chat session and optionally initiates an AI test generation
    process if a task_type is specified.
    """
    try:
        # Check if this is for test generation
        if request.task_type == "test_generation" and request.goal:
            # Import here to avoid circular imports
            import uuid

            from backend.app.features.ai.tasks import run_test_generation

            # Generate job ID
            job_id = f"test-gen-{uuid.uuid4().hex}"

            # Start async task
            task = run_test_generation.delay(
                job_id=job_id,
                goal=request.goal,
                organization_id=session.organization_id,
                base_url=request.base_url or "",
                user_id=session.user.id,  # Use the integer user ID
                suite_id=None,  # TODO: Add suite_id to request if needed
                auth_module_id=request.auth_module_id,
            )

            logger.info(
                "Started test generation",
                job_id=job_id,
                task_id=task.id,
                goal=request.goal[:100] if request.goal else "",
                organization_id=session.organization_id,
            )

            # Return chat session info with job_id
            return StartChatResponse(
                job_id=job_id,
                ws_url=f"/api/v1/ws/ai/test-gen/{job_id}",
                message="Test generation started. Connect to WebSocket for real-time updates.",
            )
        else:
            # Start interactive chat session
            service = ChatService(db)
            chat_response = await service.start_chat_session(
                request=request,
                user_id=session.user.id,
                organization_id=session.organization_id,
            )

            logger.info(
                "Started interactive chat session",
                job_id=chat_response.job_id,
                studio_session_id=request.studio_session_id,
                organization_id=session.organization_id,
            )

            return chat_response

    except Exception as e:
        logger.error("Failed to start chat session", error=str(e))
        raise HTTPException(status_code=500, detail=str(e)) from e
