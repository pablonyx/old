"""API endpoints for suite-scoped QA functionality."""

from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import Integer, func, text
from sqlalchemy.orm import Session, joinedload

from backend.app.db.session import get_db
from backend.app.dependencies import get_current_user
from backend.app.features.organizations.models import Organization
from backend.app.features.qa.schemas import (
    BugAssignRequest,
    BugUpdateRequest,
    BugWithContext,
    FlowDiscoveryRequest,
    QAFlowsResponse,
    QAFlowWithMetrics,
    QASuiteDashboard,
    QASuiteListResponse,
    QASuiteMetrics,
    SuiteSwarmRequest,
)
from backend.app.features.suites.crud import build_suite_info
from backend.app.features.suites.models import Suite
from backend.app.features.swarm.models import BugReport, SwarmJob, SwarmJobStatusEnum
from backend.app.features.tests.models import TestCase
from backend.app.features.user_qa_swarm.models import FlowRun, PersonaType
from backend.app.features.user_qa_synth.models import UserFlow
from backend.app.features.user_qa_synth.schemas import UserFlowRead
from backend.app.features.users.models import User
from backend.app.features.users.schemas import SessionResponse

router = APIRouter(prefix="/qa", tags=["qa"])


def verify_suite_access(suite: Suite, user: SessionResponse) -> None:
    """Verify user has access to a suite through organization membership."""
    if not suite:
        raise HTTPException(status_code=404, detail="Suite not found")

    if not any(m.organization_id == suite.organization_id for m in user.memberships):
        raise HTTPException(status_code=403, detail="Access denied to suite")


def verify_bug_access(bug: BugReport, user: SessionResponse) -> None:
    """Verify user has access to a bug through organization membership."""
    if not bug:
        raise HTTPException(status_code=404, detail="Bug not found")

    if not bug.suite:
        raise HTTPException(status_code=404, detail="Bug has no associated suite")

    if not any(
        m.organization_id == bug.suite.organization_id for m in user.memberships
    ):
        raise HTTPException(status_code=403, detail="Access denied to bug")


@router.get("/suites", response_model=QASuiteListResponse)
async def list_suites_with_qa_metrics(
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
    organization_id: Optional[int] = Query(None),
) -> QASuiteListResponse:
    """List all suites with their QA metrics."""
    # Get user's organizations if no specific org specified
    if organization_id:
        # Verify user has access to this org
        if not any(m.organization_id == organization_id for m in user.memberships):
            raise HTTPException(status_code=403, detail="Access denied to organization")
        org_ids = [organization_id]
    else:
        # Use organizations from memberships
        org_ids = [membership.organization_id for membership in user.memberships]

    # Get all suites for the organizations
    suites = (
        db.query(Suite)
        .options(joinedload(Suite.base_url))
        .filter(Suite.organization_id.in_(org_ids))
        .all()
    )

    # Calculate metrics for each suite
    metrics = {}
    for suite in suites:
        # Count flows
        flow_count = (
            db.query(func.count(UserFlow.id))
            .filter(UserFlow.suite_id == suite.id)
            .scalar()
            or 0
        )

        # Count active swarms
        active_swarms = (
            db.query(func.count(SwarmJob.id))
            .filter(
                SwarmJob.suite_id == suite.id,
                SwarmJob.status.in_(
                    [
                        SwarmJobStatusEnum.pending,
                        SwarmJobStatusEnum.recon,
                        SwarmJobStatusEnum.running,
                    ]
                ),
            )
            .scalar()
            or 0
        )

        # Count bugs
        bug_counts = (
            db.query(
                func.count(BugReport.id),
                func.sum(func.cast(BugReport.severity == "critical", Integer)),
                func.sum(func.cast(BugReport.severity == "high", Integer)),
            )
            .filter(BugReport.suite_id == suite.id)
            .first()
        )

        total_bugs = bug_counts[0] if bug_counts else 0
        critical_bugs = bug_counts[1] if bug_counts and bug_counts[1] else 0
        high_bugs = bug_counts[2] if bug_counts and bug_counts[2] else 0

        # Get last QA run
        last_run = (
            db.query(func.max(SwarmJob.created_at))
            .filter(SwarmJob.suite_id == suite.id)
            .scalar()
        )

        # Calculate success rate from recent flow runs
        recent_runs = (
            db.query(
                func.count(FlowRun.id),
                func.sum(func.cast(FlowRun.status == "completed", Integer)),
            )
            .join(UserFlow)
            .filter(
                UserFlow.suite_id == suite.id,
                FlowRun.created_at >= func.now() - text("interval '7 days'"),
            )
            .first()
        )

        success_rate = None
        if recent_runs and recent_runs[0] and recent_runs[0] > 0:
            success_rate = (recent_runs[1] or 0) / recent_runs[0]

        metrics[suite.id] = QASuiteMetrics(
            suite_id=suite.id,
            flow_count=flow_count,
            active_swarms=active_swarms,
            total_bugs=total_bugs,
            critical_bugs=critical_bugs,
            high_bugs=high_bugs,
            last_qa_run=last_run,
            success_rate=success_rate,
        )

    return QASuiteListResponse(
        suites=[build_suite_info(db, s, s.organization_id) for s in suites],
        metrics=metrics,
    )


@router.get("/suites/{suite_id}/dashboard", response_model=QASuiteDashboard)
async def get_suite_qa_dashboard(
    suite_id: int,
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> QASuiteDashboard:
    """Get complete QA dashboard data for a suite."""
    # Verify access
    suite = (
        db.query(Suite)
        .options(joinedload(Suite.base_url))
        .filter(Suite.id == suite_id)
        .first()
    )

    verify_suite_access(suite, user)

    # Get metrics (reuse logic from above)
    flow_count = (
        db.query(func.count(UserFlow.id)).filter(UserFlow.suite_id == suite.id).scalar()
        or 0
    )

    active_swarms_count = (
        db.query(func.count(SwarmJob.id))
        .filter(
            SwarmJob.suite_id == suite.id,
            SwarmJob.status.in_(
                [
                    SwarmJobStatusEnum.pending,
                    SwarmJobStatusEnum.recon,
                    SwarmJobStatusEnum.running,
                ]
            ),
        )
        .scalar()
        or 0
    )

    bug_counts = (
        db.query(
            func.count(BugReport.id),
            func.sum(func.cast(BugReport.severity == "critical", Integer)),
            func.sum(func.cast(BugReport.severity == "high", Integer)),
        )
        .filter(BugReport.suite_id == suite.id)
        .first()
    )

    metrics = QASuiteMetrics(
        suite_id=suite.id,
        flow_count=flow_count,
        active_swarms=active_swarms_count,
        total_bugs=bug_counts[0] if bug_counts else 0,
        critical_bugs=bug_counts[1] if bug_counts and bug_counts[1] else 0,
        high_bugs=bug_counts[2] if bug_counts and bug_counts[2] else 0,
    )

    # Get recent flows with metrics
    (
        db.query(UserFlow)
        .filter(UserFlow.suite_id == suite_id)
        .order_by(UserFlow.created_at.desc())
        .limit(10)
        .all()
    )

    # Get active swarms
    (
        db.query(SwarmJob)
        .filter(
            SwarmJob.suite_id == suite_id,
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

    # Get recent completed swarms
    (
        db.query(SwarmJob)
        .filter(
            SwarmJob.suite_id == suite_id,
            SwarmJob.status.in_(
                [SwarmJobStatusEnum.finished, SwarmJobStatusEnum.FAILED]
            ),
        )
        .order_by(SwarmJob.finished_at.desc())
        .limit(10)
        .all()
    )

    # Get recent bugs
    (
        db.query(BugReport)
        .options(joinedload(BugReport.user_flow), joinedload(BugReport.assigned_to))
        .filter(BugReport.suite_id == suite_id)
        .order_by(BugReport.created_at.desc())
        .limit(20)
        .all()
    )

    # TODO: Convert to proper response models with calculated fields
    return QASuiteDashboard(
        suite=build_suite_info(db, suite, suite.organization_id),
        metrics=metrics,
        recent_flows=[],  # TODO: Implement FlowWithMetrics conversion
        active_swarms=[],  # TODO: Implement ActiveSwarmRun conversion
        recent_completed_swarms=[],  # TODO: Implement CompletedSwarmRun conversion
        recent_bugs=[],  # TODO: Implement BugWithContext conversion
    )


@router.post("/suites/{suite_id}/flows/discover")
async def discover_flows_for_suite(
    suite_id: int,
    request: FlowDiscoveryRequest,
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Start scout run to discover flows for a suite."""
    # Verify access
    suite = db.query(Suite).filter(Suite.id == suite_id).first()

    verify_suite_access(suite, user)

    # Get tests to analyze
    if request.test_ids:
        tests = (
            db.query(TestCase)
            .filter(TestCase.suite_id == suite_id, TestCase.id.in_(request.test_ids))
            .all()
        )
    else:
        tests = db.query(TestCase).filter(TestCase.suite_id == suite_id).all()

    if not tests:
        raise HTTPException(status_code=400, detail="No tests found for suite")

    # Create scout run with suite context
    from backend.app.features.user_qa_scout.schemas import ScoutRunCreate
    from backend.app.features.user_qa_scout.service import scout_service

    # Use suite's base URL or default
    base_url = suite.base_url.url if suite.base_url else "http://localhost:3000"

    # Create scout run with suite context and auth module
    scout_data = ScoutRunCreate(
        entry_url=base_url,
        max_pages=request.max_flows * 10,  # Estimate pages to explore
    )

    # Use auth module from request or fall back to suite default
    auth_module_id = request.auth_module_id
    auth_variables = request.auth_module_variables

    # If no auth module specified in request, use suite default if enabled
    if auth_module_id is None and suite.enable_auth_module_reuse:
        auth_module_id = suite.default_auth_module_id
        auth_variables = suite.auth_module_variables

    scout_run = scout_service.create_scout_run(
        db=db,
        organization_id=suite.organization_id,
        data=scout_data,
        suite_id=suite_id,
        auth_module_id=auth_module_id,
        auth_variables=auth_variables,
    )

    # MOCK: Instead of triggering real scout run, just mark it as running
    from datetime import datetime

    from backend.app.features.user_qa_scout.models import ScoutRun, ScoutRunStatus

    # Update the scout run to "running" status with mock metadata
    scout_run_obj = db.query(ScoutRun).filter(ScoutRun.id == scout_run.id).first()
    if scout_run_obj:
        scout_run_obj.status = ScoutRunStatus.RUNNING
        scout_run_obj.started_at = datetime.utcnow()
        scout_run_obj.run_metadata = {
            "mock": True,
            "discovery_type": "end-to-end",
            "config": {
                "max_flows": request.max_flows,
                "min_confidence": request.min_confidence,
                "test_ids": request.test_ids,
                "auth_module_id": auth_module_id,
            },
        }
        db.commit()

    # Comment out real execution for mock
    # scout_service.trigger_scout_run(scout_run.id)

    return {
        "message": "Flow discovery started",
        "scout_run_id": str(scout_run.id),
        "test_count": len(tests),
    }


@router.get("/suites/{suite_id}/flows")
async def get_suite_flows(
    suite_id: int,
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
) -> List[UserFlowRead]:
    """Get all flows for a suite."""
    # Verify access
    suite = db.query(Suite).filter(Suite.id == suite_id).first()

    verify_suite_access(suite, user)

    flows = (
        db.query(UserFlow)
        .filter(UserFlow.suite_id == suite_id)
        .offset(skip)
        .limit(limit)
        .all()
    )

    return [UserFlowRead.model_validate(flow) for flow in flows]


@router.post("/suites/{suite_id}/swarm")
async def run_swarm_for_suite(
    suite_id: int,
    request: SuiteSwarmRequest,
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Start swarm execution for suite flows."""
    # Verify access
    suite = db.query(Suite).filter(Suite.id == suite_id).first()

    verify_suite_access(suite, user)

    # Verify flows belong to suite
    flows = (
        db.query(UserFlow)
        .filter(UserFlow.id.in_(request.flow_ids), UserFlow.suite_id == suite_id)
        .all()
    )

    if len(flows) != len(request.flow_ids):
        raise HTTPException(
            status_code=400, detail="Some flows not found or don't belong to suite"
        )

    # Create swarm job with suite context
    from backend.app.features.swarm.models import SwarmJob

    # Always use suite's base URL
    base_url = suite.base_url.url if suite.base_url else "http://localhost:3000"

    # Create swarm job with auth module info
    swarm_job = SwarmJob(
        organization_id=suite.organization_id,
        suite_id=suite_id,
        base_url=base_url,
        agent_count=len(request.personas) * request.iterations_per_flow,
        flow_ids=[str(f.id) for f in flows],
    )

    # Use auth module from request or fall back to suite default
    auth_module_id = request.auth_module_id
    auth_variables = request.auth_module_variables

    # If no auth module specified in request, use suite default if enabled
    if auth_module_id is None and suite.enable_auth_module_reuse:
        auth_module_id = suite.default_auth_module_id
        auth_variables = suite.auth_module_variables

    # Store auth module info in metadata
    if auth_module_id:
        swarm_job.job_metadata = {
            "auth_module_id": auth_module_id,
            "auth_variables": auth_variables or {},
        }

    db.add(swarm_job)
    db.commit()
    db.refresh(swarm_job)

    # Start swarm execution via Celery tasks
    from backend.app.features.user_qa_swarm.tasks import execute_swarm_job

    execute_swarm_job.delay(
        str(swarm_job.id),
        [str(f.id) for f in flows],
        request.iterations_per_flow,
    )

    return {
        "message": "Swarm execution started",
        "swarm_job_id": str(swarm_job.id),
        "flow_count": len(flows),
        "total_iterations": len(request.personas or list(PersonaType))
        * request.iterations_per_flow
        * len(flows),
    }


@router.get("/suites/{suite_id}/bugs", response_model=List[BugWithContext])
async def get_suite_bugs(
    suite_id: int,
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
    severity: Optional[str] = Query(None),
    assigned_to: Optional[int] = Query(None),
    flow_id: Optional[UUID] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
) -> List[BugWithContext]:
    """Get bugs for a suite with filtering options."""
    # Verify access
    suite = db.query(Suite).filter(Suite.id == suite_id).first()

    verify_suite_access(suite, user)

    # Build query
    query = (
        db.query(BugReport)
        .options(joinedload(BugReport.user_flow), joinedload(BugReport.assigned_to))
        .filter(BugReport.suite_id == suite_id)
    )

    if severity:
        query = query.filter(BugReport.severity == severity)

    if assigned_to is not None:
        if assigned_to == 0:
            query = query.filter(BugReport.assigned_to_user_id.is_(None))
        else:
            query = query.filter(BugReport.assigned_to_user_id == assigned_to)

    if flow_id:
        query = query.filter(BugReport.flow_id == flow_id)

    bugs = query.order_by(BugReport.created_at.desc()).offset(skip).limit(limit).all()

    # Convert to response model
    result = []
    for bug in bugs:
        bug_dict = BugWithContext.model_validate(bug)
        if bug.user_flow:
            bug_dict.flow_title = bug.user_flow.title
        if bug.assigned_to:
            bug_dict.assigned_to_name = bug.assigned_to.name
        result.append(bug_dict)

    return result


@router.patch("/bugs/{bug_id}")
async def update_bug(
    bug_id: UUID,
    request: BugUpdateRequest,
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    """Update bug information."""
    # Get bug and verify access through suite
    bug = db.query(BugReport).join(Suite).filter(BugReport.id == bug_id).first()

    verify_bug_access(bug, user)

    # Update fields
    if request.severity is not None:
        bug.severity = request.severity

    if request.assigned_to_user_id is not None:
        # Verify user exists and belongs to org
        if request.assigned_to_user_id > 0:
            assignee = (
                db.query(User)
                .join(Organization.users)
                .filter(
                    User.id == request.assigned_to_user_id,
                    Organization.id == bug.suite.organization_id,
                )
                .first()
            )
            if not assignee:
                raise HTTPException(status_code=400, detail="Invalid assignee")
        bug.assigned_to_user_id = (
            request.assigned_to_user_id if request.assigned_to_user_id > 0 else None
        )

    if request.error_type is not None:
        bug.error_type = request.error_type

    if request.step_info is not None:
        bug.step_info = request.step_info

    db.commit()
    db.refresh(bug)

    return {"message": "Bug updated successfully"}


@router.post("/bugs/{bug_id}/assign")
async def assign_bug(
    bug_id: UUID,
    request: BugAssignRequest,
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    """Assign a bug to a user."""
    # Get bug and verify access through suite
    bug = db.query(BugReport).join(Suite).filter(BugReport.id == bug_id).first()

    verify_bug_access(bug, user)

    # Verify assignee belongs to organization
    assignee = (
        db.query(User)
        .join(Organization.users)
        .filter(
            User.id == request.user_id, Organization.id == bug.suite.organization_id
        )
        .first()
    )

    if not assignee:
        raise HTTPException(status_code=400, detail="User not found in organization")

    bug.assigned_to_user_id = request.user_id
    db.commit()

    return {"message": f"Bug assigned to {assignee.name}"}


@router.get("/flows", response_model=QAFlowsResponse)
async def get_all_flows(
    user: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
    suite_ids: Optional[str] = Query(None, description="Comma-separated suite IDs"),
    confidence_min: Optional[float] = Query(None, ge=0.0, le=1.0),
    status: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    page: int = Query(0, ge=0, description="Page number (0-based)"),
    page_size: int = Query(20, ge=1, le=100),
) -> QAFlowsResponse:
    """Get all flows across the organization with filtering and pagination."""
    from backend.app.features.qa.service import (
        get_all_flows_across_suites,
        get_flow_metrics,
    )

    # Get user's organization IDs
    org_ids = [membership.organization_id for membership in user.memberships]

    # Parse suite_ids if provided
    suite_id_list = None
    if suite_ids:
        try:
            suite_id_list = [
                int(sid.strip()) for sid in suite_ids.split(",") if sid.strip()
            ]
        except ValueError as err:
            raise HTTPException(
                status_code=400, detail="Invalid suite_ids format"
            ) from err

    # Calculate pagination
    skip = page * page_size

    # Get flows
    flows, total_count = await get_all_flows_across_suites(
        db=db,
        organization_ids=org_ids,
        suite_ids=suite_id_list,
        confidence_min=confidence_min,
        status=status,
        search=search,
        skip=skip,
        limit=page_size,
    )

    # Build response with metrics
    flow_responses = []
    for flow in flows:
        metrics = await get_flow_metrics(db, flow.id)

        flow_dict = QAFlowWithMetrics(
            id=flow.id,
            title=flow.title,
            description=flow.description,
            suite_id=flow.suite_id,
            suite_name=flow.suite.name if flow.suite else None,
            confidence_score=flow.confidence_score,
            step_count=flow.step_count,
            created_at=flow.created_at,
            last_run_at=metrics.get("last_run_at"),
            success_rate=metrics.get("success_rate"),
            avg_duration_ms=metrics.get("avg_duration_ms"),
        )
        flow_responses.append(flow_dict)

    # Calculate total pages
    total_pages = (total_count + page_size - 1) // page_size

    return QAFlowsResponse(
        flows=flow_responses,
        total_count=total_count,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )
