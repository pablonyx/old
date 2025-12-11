"""API endpoints for AI Swarm bug discovery."""

import json
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger
from backend.app.core.db import get_db

logger = get_logger(__name__)
from backend.app.core.security import get_current_user
from backend.app.features.swarm.models import BugSeverityEnum, SwarmJob
from backend.app.features.swarm.schemas import (
    BugReportRead,
    CreateBugReportResponse,
    SwarmJobCreate,
    SwarmJobRead,
)
from backend.app.features.swarm.service import SwarmService
from backend.app.features.swarm.tasks import run_swarm_discovery
from backend.app.features.users.schemas import SessionResponse
from backend.app.middleware.runner_auth import verify_runner_api_key
from backend.app.redis_client import get_redis_sync

router = APIRouter(prefix="/swarms", tags=["Swarm Discovery"])
swarm_service = SwarmService()
redis_client = get_redis_sync()


@router.post("", response_model=SwarmJobRead)
def create_swarm_job(
    data: SwarmJobCreate,
    db: Session = Depends(get_db),
    # current_user: SessionResponse = Depends(get_current_user),
) -> SwarmJobRead:
    organization_id = 1
    user_id = 1
    logger.debug("Creating swarm job", extra={"org_id": organization_id, "user_id": user_id})

    """Create and start a new swarm discovery job."""
    # Create job in database
    swarm_job = swarm_service.create_swarm_job(
        db=db,
        organization_id=organization_id,
        data=data,
    )

    # Queue the discovery task
    run_swarm_discovery.apply_async(
        args=[
            str(swarm_job.id),
            swarm_job.base_url,
            swarm_job.agent_count,
            organization_id,
            user_id,
        ],
        task_id=str(swarm_job.id),
        queue="ai-swarm",
    )

    return swarm_job


@router.get("/{job_id}", response_model=SwarmJobRead)
def get_swarm_job(
    job_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> SwarmJobRead:
    """Get a swarm job by ID."""
    swarm_job = swarm_service.get_swarm_job(
        db=db,
        job_id=job_id,
        organization_id=current_user.organization_id,
    )

    if not swarm_job:
        raise HTTPException(status_code=404, detail="Swarm job not found")

    return swarm_job


@router.get("/{job_id}/bugs", response_model=List[BugReportRead])
def get_swarm_bugs(
    job_id: uuid.UUID,
    severity: Optional[BugSeverityEnum] = Query(None),
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> List[BugReportRead]:
    """Get all bug reports for a swarm job."""
    # Verify job exists
    result = db.execute(select(SwarmJob).where(SwarmJob.id == job_id))
    swarm_job = result.scalar_one_or_none()

    if not swarm_job:
        raise HTTPException(status_code=404, detail="Swarm job not found")

    if swarm_job.organization_id != current_user.organization_id:
        raise HTTPException(status_code=403, detail="Access denied")

    # Get bug reports
    bug_reports = swarm_service.get_bug_reports(
        db=db,
        swarm_job_id=job_id,
        severity=severity,
    )

    return bug_reports  # type: ignore[no-any-return]


@router.post("/{job_id}/bugs", response_model=CreateBugReportResponse)
def create_bug_report(
    job_id: uuid.UUID,
    data: Dict[str, Any],
    db: Session = Depends(get_db),
    runner_api_key: str = Depends(verify_runner_api_key),
) -> CreateBugReportResponse:
    """Create a bug report (called by runner with X-Runner-API-Key)."""
    # Verify job exists
    result = db.execute(select(SwarmJob).where(SwarmJob.id == job_id))
    swarm_job = result.scalar_one_or_none()

    if not swarm_job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Swarm job not found",
        )

    # Create bug report
    bug_report = swarm_service.create_bug_report(
        db,
        swarm_job_id=job_id,
        data=data,
    )

    # Publish Redis event for real-time updates

    redis_client.publish(
        f"ai:swarm:{job_id}",
        json.dumps(
            {
                "event": "bug_found",
                "bug": {
                    "id": str(bug_report.id),
                    "url": bug_report.url,
                    "severity": bug_report.severity.value,
                    "description": bug_report.description,
                    "thumb": next(
                        (
                            e.url
                            for e in bug_report.bug_evidence
                            if e.type.value == "screenshot"
                        ),
                        None,
                    ),
                    "timestamp": bug_report.first_seen_at.isoformat(),
                },
            }
        ),
    )

    return CreateBugReportResponse(id=str(bug_report.id), success=True)
