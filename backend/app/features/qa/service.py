"""Service layer for QA functionality."""

from typing import Any, Dict, List, Optional
from uuid import UUID

from sqlalchemy import Integer, func
from sqlalchemy.orm import Session, joinedload

from backend.app.features.suites.models import Suite
from backend.app.features.swarm.models import SwarmJob, SwarmJobStatusEnum
from backend.app.features.user_qa_swarm.models import FlowRun
from backend.app.features.user_qa_synth.models import UserFlow


async def get_all_flows_across_suites(
    db: Session,
    organization_ids: List[int],
    suite_ids: Optional[List[int]] = None,
    confidence_min: Optional[float] = None,
    status: Optional[str] = None,
    search: Optional[str] = None,
    skip: int = 0,
    limit: int = 20,
) -> tuple[List[UserFlow], int]:
    """Get all flows across organization with filtering and pagination.

    Args:
        db: Database session
        organization_ids: List of organization IDs the user has access to
        suite_ids: Optional filter by specific suite IDs
        confidence_min: Optional minimum confidence score filter
        status: Optional status filter (Active/Archived)
        search: Optional search term for flow name/description
        skip: Pagination offset
        limit: Pagination limit

    Returns:
        Tuple of (flows list, total count)
    """
    # Build base query
    query = (
        db.query(UserFlow)
        .join(Suite, UserFlow.suite_id == Suite.id)
        .filter(Suite.organization_id.in_(organization_ids))
    )

    # Apply filters
    if suite_ids:
        query = query.filter(UserFlow.suite_id.in_(suite_ids))

    if confidence_min is not None:
        query = query.filter(UserFlow.confidence_score >= confidence_min)

    if search:
        search_term = f"%{search}%"
        query = query.filter(
            (UserFlow.title.ilike(search_term))
            | (UserFlow.description.ilike(search_term))
        )

    # TODO: Add status filter once we have an archived/active field on UserFlow

    # Get total count
    total_count = query.count()

    # Apply pagination and get results
    flows = (
        query.options(joinedload(UserFlow.suite))
        .order_by(UserFlow.created_at.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )

    return flows, total_count


async def get_flow_metrics(db: Session, flow_id: UUID) -> Dict[str, Any]:
    """Get execution metrics for a specific flow.

    Args:
        db: Database session
        flow_id: Flow UUID

    Returns:
        Dictionary with metrics including success_rate, last_run_at, avg_duration_ms
    """
    # Get recent flow runs
    from sqlalchemy import text

    recent_runs = (
        db.query(
            func.count(FlowRun.id).label("total_runs"),
            func.sum(func.cast(FlowRun.status == "completed", Integer)).label(
                "successful_runs"
            ),
            func.max(FlowRun.created_at).label("last_run_at"),
            func.avg(FlowRun.duration_ms).label("avg_duration_ms"),
        )
        .filter(
            FlowRun.user_flow_id == flow_id,
            FlowRun.created_at >= func.now() - text("INTERVAL '7 days'"),
        )
        .first()
    )

    if not recent_runs or not recent_runs.total_runs:
        return {
            "success_rate": None,
            "last_run_at": None,
            "avg_duration_ms": None,
        }

    return {
        "success_rate": (recent_runs.successful_runs or 0) / recent_runs.total_runs,
        "last_run_at": recent_runs.last_run_at,
        "avg_duration_ms": int(recent_runs.avg_duration_ms)
        if recent_runs.avg_duration_ms
        else None,
    }


async def get_active_executions(
    db: Session,
    organization_ids: List[int],
) -> Dict[str, Any]:
    """Get active scout runs and swarm jobs.

    Args:
        db: Database session
        organization_ids: List of organization IDs

    Returns:
        Dictionary with active_scouts and active_swarms lists
    """
    # Get active swarm jobs
    active_swarms = (
        db.query(SwarmJob)
        .join(Suite, SwarmJob.suite_id == Suite.id)
        .filter(
            Suite.organization_id.in_(organization_ids),
            SwarmJob.status.in_(
                [
                    SwarmJobStatusEnum.pending,
                    SwarmJobStatusEnum.recon,
                    SwarmJobStatusEnum.running,
                ]
            ),
        )
        .all()
    )

    # Get active scout runs
    from backend.app.features.user_qa_scout.models import ScoutRun, ScoutRunStatus

    active_scouts = (
        db.query(ScoutRun)
        .filter(
            ScoutRun.organization_id.in_(organization_ids),
            ScoutRun.status.in_(
                [
                    ScoutRunStatus.running,
                    ScoutRunStatus.pending,
                ]
            ),
        )
        .all()
    )

    return {
        "active_scouts": active_scouts,
        "active_swarms": active_swarms,
    }
