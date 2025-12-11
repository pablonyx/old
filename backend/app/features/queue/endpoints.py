import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.app.core.db import get_db
from backend.app.dependencies import get_current_user
from backend.app.features.queue.schemas import (
    QueueRequest,
    QueueResponse,
    RunDetail,
    RunStatus,
)
from backend.app.features.runs.models import Run
from backend.app.features.users.schemas import SessionResponse
from backend.app.tasks import celery_app

router = APIRouter(tags=["queue"])


@router.post("/api/queue", response_model=QueueResponse)
def enqueue_test(
    payload: QueueRequest,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
) -> QueueResponse:
    """Queue a test run in the system"""
    # Extract user and organization data
    user = user_data.user
    current_org = user_data.get("current_org")
    if not current_org:
        raise HTTPException(status_code=403, detail="No current organization")

    # Generate a unique job ID
    job_id = str(uuid.uuid4())

    # Store in DB as a Run record
    db_run = Run(
        id=job_id,
        organization_id=int(current_org.id),
        user_id=int(user.id),
        yaml_content=payload.yaml_content,
        status=RunStatus.queued,
    )
    db.add(db_run)
    db.commit()
    db.refresh(db_run)

    # Send the job to Celery
    celery_app.send_task(
        "backend.app.tasks.run_executor.run_executor", args=[job_id], queue="runs"
    )

    return QueueResponse(
        job_id=job_id,
        status=RunStatus.queued,
        created_at=db_run.created_at
        if isinstance(db_run.created_at, datetime)
        else None,
    )


@router.get("/api/queue/{job_id}", response_model=RunDetail)
def get_queue_status(
    job_id: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
) -> RunDetail:
    """Get the status of a queued test run"""
    # Get current organization
    current_org = user_data.get("current_org")
    if not current_org:
        raise HTTPException(status_code=403, detail="No current organization")

    # Look up the run
    run = db.query(Run).filter(Run.id == job_id).first()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")

    # Check if the run belongs to the user's organization
    if run.organization_id != current_org.id:
        raise HTTPException(status_code=403, detail="Not authorized to access this run")

    # Parse the results JSON if present
    results = None
    if run.results:
        import json

        try:
            results = json.loads(run.results)
        except json.JSONDecodeError:
            results = {"error": "Failed to parse results"}

    if not isinstance(run.created_at, datetime):
        raise HTTPException(status_code=500, detail="Run.created_at is not a datetime")
    return RunDetail(
        id=str(run.id),
        status=RunStatus(run.status.value),
        created_at=run.created_at,
        started_at=run.started_at if isinstance(run.started_at, datetime) else None,
        completed_at=run.completed_at
        if isinstance(run.completed_at, datetime)
        else None,
        results=results,
    )
