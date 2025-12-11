"""API endpoints for Scout runs."""

from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger
from backend.app.dependencies import get_current_user, get_db

logger = get_logger(__name__)
from backend.app.features.user_qa_scout.schemas import (
    ScoutRunCreate,
    ScoutRunRead,
)
from backend.app.features.user_qa_scout.service import scout_service
from backend.app.features.users.schemas import SessionResponse
from backend.app.redis_client import get_redis

router = APIRouter(prefix="/user-qa/scout", tags=["User QA Scout"])


class DiscoverFlowsRequest(BaseModel):
    """Request to discover flows for a suite."""

    auth_module_id: Optional[int] = None
    max_pages: int = 200


@router.post("", response_model=ScoutRunRead, status_code=status.HTTP_201_CREATED)
async def create_scout_run(
    data: ScoutRunCreate,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> ScoutRunRead:
    """Start a new scout run to explore a website."""
    if not current_user.organization_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User must belong to an organization",
        )

    # Create the scout run
    scout_run = scout_service.create_scout_run(
        db=db,
        organization_id=current_user.organization_id,
        data=data,
    )

    # Trigger async execution via Celery
    scout_service.trigger_scout_run(scout_run.id)

    return ScoutRunRead.model_validate(scout_run)


@router.post("/suite/{suite_id}/discover-flows", response_model=Dict[str, Any])
async def discover_flows(
    suite_id: int,
    data: DiscoverFlowsRequest,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Start flow discovery for a suite with optional auth module."""
    if not current_user.organization_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User must belong to an organization",
        )

    # Get suite to verify it exists and get base URL
    from backend.app.features.suites.models import Suite

    suite = (
        db.query(Suite)
        .filter(
            Suite.id == suite_id, Suite.organization_id == current_user.organization_id
        )
        .first()
    )

    if not suite:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Suite not found",
        )

    if not suite.base_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Suite must have a base URL configured",
        )

    # Create scout run with suite context
    scout_run_data = ScoutRunCreate(
        entry_url=suite.base_url.url, max_pages=data.max_pages
    )

    scout_run = scout_service.create_scout_run(
        db=db,
        organization_id=current_user.organization_id,
        data=scout_run_data,
        suite_id=suite_id,
        auth_module_id=data.auth_module_id,
    )

    # MOCK: Instead of triggering real scout run, just mark it as running
    # This creates a mock "generating" entry that persists in the database
    from datetime import datetime

    from backend.app.features.user_qa_scout.models import ScoutRun, ScoutRunStatus

    # Update the scout run to "running" status with mock metadata
    scout_run_obj = db.query(ScoutRun).filter(ScoutRun.id == scout_run.id).first()
    if scout_run_obj:
        scout_run_obj.status = ScoutRunStatus.RUNNING
        scout_run_obj.started_at = datetime.utcnow()
        scout_run_obj.run_metadata = {
            "mock": True,
            "discovery_type": "end-to-end",  # Can expand this later
            "config": {
                "max_pages": data.max_pages,
                "auth_module_id": data.auth_module_id,
            },
        }
        db.commit()

    # Comment out real execution for mock
    # from backend.app.features.user_qa_scout.tasks import execute_scout_run
    # execute_scout_run.delay(str(scout_run.id), suite_id)

    return {
        "scout_run_id": str(scout_run.id),
        "status": "started",
        "message": "Flow discovery started (mock)",
    }


@router.get("/{run_id}", response_model=ScoutRunRead)
async def get_scout_run(
    run_id: UUID,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> ScoutRunRead:
    """Get details of a specific scout run."""
    scout_run = scout_service.get_scout_run(
        db=db,
        run_id=run_id,
        organization_id=current_user.organization_id,
    )

    if not scout_run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scout run not found",
        )

    return ScoutRunRead.model_validate(scout_run)


@router.get("", response_model=List[ScoutRunRead])
async def list_scout_runs(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> List[ScoutRunRead]:
    """List scout runs for the current organization."""
    if not current_user.organization_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User must belong to an organization",
        )

    scout_runs = scout_service.list_scout_runs(
        db=db,
        organization_id=current_user.organization_id,
        limit=limit,
        offset=offset,
    )

    return [ScoutRunRead.model_validate(run) for run in scout_runs]


@router.websocket("/ws/{run_id}")
async def scout_progress_websocket(
    websocket: WebSocket,
    run_id: UUID,
) -> None:
    """WebSocket endpoint for real-time scout progress updates."""
    await websocket.accept()

    redis = await get_redis()

    # Subscribe to Redis channel
    pubsub = redis.pubsub()
    channel = f"scout:progress:{run_id}"
    await pubsub.subscribe(channel)

    try:
        # Send updates to client
        async for message in pubsub.listen():
            if message["type"] == "message":
                data = message["data"]
                if isinstance(data, bytes):
                    data = data.decode("utf-8")
                await websocket.send_text(data)
    except Exception as e:
        logger.error("WebSocket error", error=str(e))
    finally:
        await pubsub.unsubscribe(channel)
        await pubsub.close()
