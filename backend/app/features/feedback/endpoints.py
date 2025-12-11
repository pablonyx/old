from fastapi import APIRouter, Depends, HTTPException

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.dependencies import SessionResponse, get_current_user

from .schemas import FeedbackCreate, FeedbackResponse
from .service import FeedbackService

logger = get_logger(__name__)

router = APIRouter(prefix="/feedback", tags=["feedback"])


@router.post("", response_model=FeedbackResponse)
async def submit_feedback(
    data: FeedbackCreate,
    session: SessionResponse = Depends(get_current_user),
    service: FeedbackService = Depends(),
) -> FeedbackResponse:
    """Submit user feedback or bug report."""
    try:
        await service.send_feedback_email(session.user, data)
        return FeedbackResponse(success=True)
    except Exception as e:
        logger.error(
            "Failed to submit feedback", category=LogCategory.API, error=str(e)
        )
        raise HTTPException(
            status_code=500, detail="Failed to submit feedback. Please try again later."
        ) from e
