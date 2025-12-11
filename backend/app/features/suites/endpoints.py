# Import for streaming response
import asyncio
import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import desc, or_
from sqlalchemy.orm import Session

# CI/CD Integration Endpoints
from backend.app.core import settings
from backend.app.db.session import get_db
from backend.app.dependencies import (
    get_current_org,
    get_current_user,
)
from backend.app.features.apikeys.service import validate_api_key_header
from backend.app.features.organizations.schemas import OrganizationRead
from backend.app.features.runs.crud import (
    create_suite_run,
    get_suite_run_stats,
    get_suite_run_with_runs,
    update_suite_run,
)
from backend.app.features.runs.models import RunStatus, RunTrigger
from backend.app.features.runs.schemas import (
    RunListItem,
    RunRequestPayload,
    SuiteRunCreate,
    SuiteRunListItem,
    SuiteRunRead,
    SuiteRunUpdate,
)
from backend.app.features.suites import crud as suite_crud
from backend.app.features.suites.crud import build_suite_info, get_suite_by_id
from backend.app.features.suites.models import Suite
from backend.app.features.suites.schemas import (
    CISuiteRunRequest,
    CISuiteRunResponse,
    CISuiteRunStatus,
    CITestResult,
    ScheduleCreate,
    ScheduleRead,
    SuiteCreate,
    SuiteRead,
    SuiteUpdate,
    SuiteWithInfo,
)
from backend.app.features.users.schemas import SessionResponse
from backend.app.tasks import celery_app

router = APIRouter(prefix="/suites", tags=["suites"])


@router.get("", response_model=List[SuiteWithInfo])
def list_suites(
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
    skip: int = 0,
    limit: int = 100,
    tag: Optional[str] = None,
    search: Optional[str] = None,
) -> List[SuiteWithInfo]:
    """List all suites with their test counts, tags, and schedule info."""
    try:
        # Base query for suites in the organization
        query = db.query(Suite).filter(Suite.organization_id == org.id)

        # Apply search filter if provided
        if search:
            search_pattern = f"%{search}%"
            query = query.filter(
                or_(
                    Suite.name.ilike(search_pattern),
                    Suite.description.ilike(search_pattern),
                )
            )

        # Get all matching suites with pagination
        suites = query.order_by(desc(Suite.created_at)).offset(skip).limit(limit).all()

        # Build rich suite info objects for each suite
        result = []
        for suite in suites:
            suite_info = build_suite_info(db, suite, int(org.id))

            # Filter by tag if provided
            if tag and tag not in suite_info.tags:
                continue

            result.append(suite_info)

        return result
    except Exception as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch suites: {str(e)}",
        ) from e


@router.post("", response_model=SuiteRead, status_code=status.HTTP_201_CREATED)
def create_suite(
    data: SuiteCreate,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> SuiteRead:
    """Create a new suite."""
    try:
        # Get user ID from current user
        user_id = user_data.user.id

        # Create the suite
        suite = suite_crud.create_suite(db, int(org.id), user_id, data)
        return suite
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)
        ) from e


@router.get("/{suite_id}", response_model=SuiteWithInfo)
def get_suite(
    suite_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> SuiteWithInfo:
    """Get a suite by ID with detailed derived information."""
    # Verify this suite exists and belongs to the org
    suite = get_suite_by_id(db, suite_id, int(org.id))

    if not suite:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite with ID {suite_id} not found",
        )

    # Build enriched suite info object
    return build_suite_info(db, suite, int(org.id))


@router.patch("/{suite_id}", response_model=SuiteRead)
async def update_suite(
    suite_id: int,
    data: SuiteUpdate,
    request: Request,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> SuiteRead:
    """Update a suite."""
    # Get the raw JSON to see which fields were actually sent
    raw_data = await request.json()

    # Pass both the validated data and raw field names
    updated_suite = suite_crud.update_suite(
        db, suite_id, int(org.id), data, set(raw_data.keys())
    )

    if not updated_suite:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite with ID {suite_id} not found",
        )

    # Get test IDs to complete the response
    result = suite_crud.get_suite_with_tests(db, suite_id, int(org.id))
    if result:
        # Use the suite from the result which has base_url loaded
        updated_suite = result["suite"]
        updated_suite.test_ids = result.get("test_ids", [])
    else:
        updated_suite.test_ids = []

    return updated_suite


@router.delete("/{suite_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_suite_route(
    suite_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> None:
    """Delete a single suite by ID."""
    success = suite_crud.delete_suite(db, suite_id, int(org.id))

    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite with ID {suite_id} not found",
        )

    return None


@router.delete("", response_model=Dict[str, Any])
def delete_multiple_suites(
    suite_ids: List[int] = Body(...),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Delete multiple suites by their IDs."""
    deleted_count = 0
    errors: List[str] = []

    for suite_id in suite_ids:
        try:
            success = suite_crud.delete_suite(db, int(suite_id), int(org.id))
            if success:
                deleted_count += 1
            else:
                errors.append(f"Suite with ID {suite_id} not found or not accessible")
        except Exception as e:
            errors.append(f"Error deleting suite {suite_id}: {str(e)}")

    return {
        "message": f"Deleted {deleted_count} suite(s)",
        "deleted_count": deleted_count,
        "errors": errors if errors else None,
    }


@router.post("/{suite_id}/tests", status_code=status.HTTP_200_OK)
def add_tests_to_suite(
    suite_id: int,
    test_ids: List[int],
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, str]:
    """Add tests to a suite."""
    try:
        added_count = suite_crud.add_tests_to_suite(db, suite_id, int(org.id), test_ids)
        return {"message": f"Added {added_count} tests to the suite"}
    except ValueError as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)
        ) from e
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to add tests to suite: {str(e)}",
        ) from e


@router.delete("/{suite_id}/tests/{test_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_test_from_suite(
    suite_id: int,
    test_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> None:
    """Remove a test from a suite."""
    success = suite_crud.remove_test_from_suite(db, suite_id, test_id, int(org.id))

    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Test with ID {test_id} not found in suite with ID {suite_id}",
        )

    return None


@router.post("/{suite_id}/schedule", response_model=ScheduleRead)
def create_or_update_schedule(
    suite_id: int,
    data: ScheduleCreate,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> ScheduleRead:
    """Create or update a schedule for a suite."""
    schedule = suite_crud.create_or_update_schedule(
        db, suite_id, int(org.id), data.cron, data.timezone
    )

    if not schedule:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite with ID {suite_id} not found",
        )

    return schedule


@router.delete("/{suite_id}/schedule", status_code=status.HTTP_204_NO_CONTENT)
def delete_schedule(
    suite_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> None:
    """Delete a schedule for a suite."""
    success = suite_crud.delete_schedule(db, suite_id, int(org.id))

    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No active schedule found for suite with ID {suite_id}",
        )

    return None


@router.get("/{suite_id}/runs", response_model=List[SuiteRunListItem])
def get_suite_runs(
    suite_id: int,
    limit: int = 10,
    offset: int = 0,
    run_status: Optional[RunStatus] = None,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> List[SuiteRunListItem]:
    """
    Get paginated run history for a test suite.
    """
    user = current_user.user
    org_id = user.default_org_id

    # First verify this suite exists and belongs to the org
    suite = get_suite_by_id(db, suite_id, org_id)
    if not suite:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite with ID {suite_id} not found",
        )

    # Get suite runs
    from backend.app.features.runs.crud import list_suite_runs

    suite_runs: List[SuiteRunListItem] = list_suite_runs(
        db, suite_id, limit=limit, offset=offset, status=run_status
    )

    # Enhance each suite run with statistics
    for suite_run in suite_runs:
        # Get statistics (total/passed/failed tests)
        stats = get_suite_run_stats(db, suite_run.id)
        suite_run.total_tests = stats["total_tests"]
        suite_run.passed_tests = stats["passed_tests"]
        suite_run.failed_tests = stats["failed_tests"]

        # Calculate duration if we have start and end times
        # if suite_run.started_at and suite_run.ended_at:
        #     suite_run.duration_ms =0
        # int(
        #     (suite_run.ended_at - suite_run.started_at).total_seconds() * 1000
        # )

    return suite_runs


@router.post("/{suite_id}/runs", status_code=202, response_model=SuiteRunRead)
def schedule_suite(
    suite_id: str,
    body: RunRequestPayload,
    db: Session = Depends(get_db),
    usr: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> SuiteRunRead:
    """Schedule a suite run that will execute all tests in the suite.

    Returns 202 Accepted with the SuiteRun object; tests will be run asynchronously.
    """
    now = datetime.now(timezone.utc)
    suite_run_create = SuiteRunCreate(
        suite_id=suite_id,
        trigger=body.trigger,
        environment_id=body.environment_id,
        status=RunStatus.queued,
        started_at=now,
    )

    suite_run = create_suite_run(db, suite_run_create, org.id)

    # Add required statistics fields to meet SuiteRunRead response model requirements
    stats = get_suite_run_stats(db, suite_run.id)
    suite_run.total_tests = stats["total_tests"]
    suite_run.passed_tests = stats["passed_tests"]
    suite_run.failed_tests = stats["failed_tests"]

    # Enqueue the suite orchestrator task
    # suite_orchestrator.apply_async((str(suite_run.id),), queue="suite_runs")
    celery_app.send_task(
        "suite_orchestrator",
        args=[str(suite_run.id)],
        queue="suite_runs",
    )

    return suite_run


@router.get("/{suite_id}/runs/{suite_run_id}", response_model=SuiteRunRead)
def get_suite_run_detail(
    suite_id: int,
    suite_run_id: str,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> SuiteRunRead:
    """
    Get detailed information for a specific suite run.
    """
    user = current_user.user
    org_id = user.default_org_id

    # First verify this suite exists and belongs to the org
    suite = get_suite_by_id(db, suite_id, org_id)
    if not suite:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite with ID {suite_id} not found",
        )

    # Get suite run with related runs
    suite_run = get_suite_run_with_runs(db, suite_run_id)
    if not suite_run or suite_run.suite_id != suite_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite run with ID {suite_run_id} not found",
        )

    # Get statistics
    stats = get_suite_run_stats(db, suite_run_id)
    suite_run.total_tests = stats["total_tests"]
    suite_run.passed_tests = stats["passed_tests"]
    suite_run.failed_tests = stats["failed_tests"]

    # Calculate duration if we have start and end times
    # if suite_run.started_at and suite_run.ended_at:
    #     suite_run.duration_ms  = 0
    # = int(
    #     (suite_run.ended_at - suite_run.started_at).total_seconds() * 1000
    # )

    return suite_run


@router.patch("/{suite_id}/runs/{suite_run_id}", response_model=SuiteRunRead)
def update_suite_run_status(
    suite_id: int,
    suite_run_id: str,
    suite_run_data: SuiteRunUpdate,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> SuiteRunRead:
    """
    Update a specific suite run (typically to update status).
    """
    org_id = current_user.user.default_org_id

    # First verify this suite exists and belongs to the org
    suite = get_suite_by_id(db, suite_id, org_id)
    if not suite:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite with ID {suite_id} not found",
        )

    # Update the suite run
    suite_run = update_suite_run(db, suite_run_id, suite_run_data)
    if not suite_run or suite_run.suite_id != suite_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite run with ID {suite_run_id} not found",
        )

    # Get statistics
    stats = get_suite_run_stats(db, suite_run_id)
    suite_run.total_tests = stats["total_tests"]
    suite_run.passed_tests = stats["passed_tests"]
    suite_run.failed_tests = stats["failed_tests"]

    # Calculate duration if we have start and end times
    # if suite_run.started_at and suite_run.ended_at:
    #     suite_run.duration_ms = 0
    # int(
    #     (suite_run.ended_at - suite_run.started_at).total_seconds() * 1000
    # )

    return suite_run


@router.get("/{suite_id}/runs/{suite_run_id}/runs", response_model=List[RunListItem])
def get_suite_run_test_runs(
    suite_id: int,
    suite_run_id: str,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> List[RunListItem]:
    """
    Get all test runs that are part of a specific suite run.
    """
    org_id = current_user.user.default_org_id

    # First verify this suite exists and belongs to the org
    suite = get_suite_by_id(db, suite_id, org_id)
    if not suite:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite with ID {suite_id} not found",
        )

    # Get suite run with related runs
    suite_run = get_suite_run_with_runs(db, suite_run_id)
    if not suite_run or suite_run.suite_id != suite_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite run with ID {suite_run_id} not found",
        )

    # Enhance runs with test information
    from backend.app.features.runs.crud import get_run_step_counts
    from backend.app.features.tests.models import TestCase, TestVersion

    result = []
    for run in suite_run.runs:
        # Convert to RunListItem
        run_item = RunListItem(
            id=run.id,
            test_version_id=run.test_version_id,
            trigger=run.trigger,
            status=run.status,
            started_at=run.started_at,
            ended_at=run.ended_at,
            duration_ms=run.duration_ms,
            created_at=run.created_at,
            suite_run_id=run.suite_run_id,
            scenario_index=run.scenario_index,
            scenario_name=run.scenario_name,
        )

        # Add step counts
        step_counts = get_run_step_counts(db, run.id)
        run_item.steps_total = step_counts["total"]
        run_item.steps_passed = step_counts["passed"]
        run_item.steps_failed = step_counts["failed"]

        # Add test name if available
        if run.test_version_id:
            test_version = (
                db.query(TestVersion)
                .filter(TestVersion.id == run.test_version_id)
                .first()
            )
            if test_version and test_version.test_id:
                test_case = (
                    db.query(TestCase)
                    .filter(TestCase.id == test_version.test_id)
                    .first()
                )
                if test_case:
                    run_item.test_name = test_case.name

        # Add error summary for failed runs
        if run.status == RunStatus.failed:
            from backend.app.features.runs.service import generate_error_summary

            run_item.error_summary = generate_error_summary(run, db)

        result.append(run_item)

    return result


def get_api_key_from_header(x_api_key: str = Header(None, alias="X-API-Key")) -> str:
    """Extract API key from header."""
    if not x_api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="API key required",
            headers={"WWW-Authenticate": "ApiKey"},
        )
    return x_api_key


@router.post("/{suite_id}/ci/trigger", response_model=CISuiteRunResponse)
async def trigger_ci_suite_run(
    suite_id: int,
    body: CISuiteRunRequest,
    db: Session = Depends(get_db),
    api_key: str = Depends(get_api_key_from_header),
) -> CISuiteRunResponse:
    """
    Trigger a suite run from CI/CD with base URL override.

    Authentication: API Key (X-API-Key header)

    Returns immediately with suite run ID that can be polled for status.
    """
    # Validate API key and get organization
    api_key_obj = validate_api_key_header(db, api_key)
    if not api_key_obj:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key"
        )

    org_id = api_key_obj.organization_id

    # Verify suite exists and belongs to org
    suite = get_suite_by_id(db, suite_id, org_id)
    if not suite:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite with ID {suite_id} not found",
        )

    # Create suite run with CI metadata
    suite_run_create = SuiteRunCreate(
        suite_id=suite_id,
        trigger=RunTrigger.ci_push,
        environment_id=body.environment_id,
        status=RunStatus.queued,
        ci_meta={
            "base_url_override": body.base_url,
            "ci_run_id": body.ci_run_id,
            "branch": body.branch,
            "commit": body.commit,
            "triggered_by": "api_key",
            "api_key_name": api_key_obj.name,
        },
    )

    suite_run = create_suite_run(db, suite_run_create, org_id)

    # Dispatch to Celery
    celery_app.send_task(
        "suite_orchestrator", args=[str(suite_run.id)], queue="suite_runs"
    )

    # Build response
    base_url = settings.FRONTEND_URL or "https://app.keystone.dev"
    return CISuiteRunResponse(
        suite_run_id=str(suite_run.id),
        suite_name=suite.name,
        status="queued",
        message=f"Suite run queued successfully with {len(suite_run.runs)} tests",
        poll_url=f"{settings.BACKEND_URL}/api/v1/suites/ci/{suite_run.id}/status",
        run_url=f"{base_url}/results/suite-runs/{suite_run.id}",
    )


@router.get("/ci/{suite_run_id}/status", response_model=CISuiteRunStatus)
async def get_ci_suite_run_status(
    suite_run_id: str,
    db: Session = Depends(get_db),
    api_key: str = Depends(get_api_key_from_header),
) -> CISuiteRunStatus:
    """
    Get suite run status for CI/CD polling.

    Authentication: API Key (X-API-Key header)

    Includes summary statistics and individual test results.
    """
    # Validate API key
    api_key_obj = validate_api_key_header(db, api_key)
    if not api_key_obj:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key"
        )

    # Get suite run
    suite_run = get_suite_run_with_runs(db, suite_run_id)
    if not suite_run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite run with ID {suite_run_id} not found",
        )

    # Verify suite belongs to the same org as the API key
    suite = get_suite_by_id(db, suite_run.suite_id, api_key_obj.organization_id)
    if not suite:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied to this suite run",
        )

    # Get statistics
    stats = get_suite_run_stats(db, suite_run_id)

    # Build test results
    test_results = []
    base_url = settings.FRONTEND_URL or "https://app.keystone.dev"

    for run in suite_run.runs:
        # Get test details from the run
        test_version = run.test_version
        test_case = test_version.test_case if test_version else None

        test_result = CITestResult(
            test_id=test_case.id if test_case else 0,
            test_name=test_case.name if test_case else "Unknown Test",
            test_slug=test_case.slug if test_case else "",
            status=run.status.value,
            duration_ms=run.duration_ms,
            error_message=None,  # Could extract from step results if needed
            steps_total=run.steps_total,
            steps_passed=run.steps_passed,
            steps_failed=run.steps_failed,
            run_url=f"{base_url}/results/runs/{run.id}",
        )
        test_results.append(test_result)

    # Calculate durations
    duration_ms = None
    if suite_run.started_at and suite_run.ended_at:
        duration_ms = int(
            (suite_run.ended_at - suite_run.started_at).total_seconds() * 1000
        )

    # Count statuses
    running_tests = sum(1 for r in test_results if r.status == "running")
    queued_tests = sum(1 for r in test_results if r.status == "queued")

    return CISuiteRunStatus(
        suite_run_id=str(suite_run.id),
        suite_name=suite.name,
        status=suite_run.status.value,
        started_at=suite_run.started_at,
        ended_at=suite_run.ended_at,
        duration_ms=duration_ms,
        total_tests=stats["total_tests"],
        passed_tests=stats["passed_tests"],
        failed_tests=stats["failed_tests"],
        running_tests=running_tests,
        queued_tests=queued_tests,
        tests=test_results,
        run_url=f"{base_url}/results/suite-runs/{suite_run.id}",
    )


@router.get("/ci/{suite_run_id}/stream")
async def stream_ci_suite_results(
    suite_run_id: str,
    db: Session = Depends(get_db),
    api_key: str = Depends(get_api_key_from_header),
) -> StreamingResponse:
    """
    SSE endpoint for real-time test results streaming.

    Authentication: API Key (X-API-Key header)

    Returns server-sent events as tests complete.
    """
    # Validate API key
    api_key_obj = validate_api_key_header(db, api_key)
    if not api_key_obj:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key"
        )

    # Get suite run
    suite_run = get_suite_run_with_runs(db, suite_run_id)
    if not suite_run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite run with ID {suite_run_id} not found",
        )

    # Verify access
    suite = get_suite_by_id(db, suite_run.suite_id, api_key_obj.organization_id)
    if not suite:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied to this suite run",
        )

    async def event_generator() -> Any:
        """Generate SSE events for suite run status changes."""
        last_status = suite_run.status
        complete_statuses = [RunStatus.completed, RunStatus.failed, RunStatus.aborted]

        # Send initial status
        yield f"data: {json.dumps({'event': 'status', 'status': last_status.value, 'timestamp': datetime.utcnow().isoformat()})}\n\n"

        # Poll for changes
        while last_status not in complete_statuses:
            await asyncio.sleep(2)  # Poll every 2 seconds

            # Get updated suite run
            current_suite_run = get_suite_run_with_runs(db, suite_run_id)
            if not current_suite_run:
                break

            # Check for status change
            if current_suite_run.status != last_status:
                yield f"data: {json.dumps({'event': 'status_change', 'old_status': last_status.value, 'new_status': current_suite_run.status.value, 'timestamp': datetime.utcnow().isoformat()})}\n\n"
                last_status = current_suite_run.status

            # Send test updates
            for run in current_suite_run.runs:
                test_case = run.test_version.test_case if run.test_version else None
                event_data = {
                    "event": "test_update",
                    "test_id": test_case.id if test_case else 0,
                    "test_name": test_case.name if test_case else "Unknown Test",
                    "status": run.status.value,
                    "duration_ms": run.duration_ms,
                    "timestamp": datetime.utcnow().isoformat(),
                }
                yield f"data: {json.dumps(event_data)}\n\n"

        # Send final event
        stats = get_suite_run_stats(db, suite_run_id)
        final_event = {
            "event": "complete",
            "status": last_status.value,
            "total_tests": stats["total_tests"],
            "passed_tests": stats["passed_tests"],
            "failed_tests": stats["failed_tests"],
            "timestamp": datetime.utcnow().isoformat(),
        }
        yield f"data: {json.dumps(final_event)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )


# Variable Management Endpoints
@router.get("/{suite_id}/variables")
async def get_suite_variables(
    suite_id: int,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Get suite variables with usage information."""
    from backend.app.features.suites.service import SuiteVariableService

    service = SuiteVariableService(db)
    result: Dict[str, Any] = await service.get_suite_variables(
        suite_id, current_user.current_org.id
    )
    return result


@router.post("/{suite_id}/variables")
async def create_suite_variable(
    suite_id: int,
    request: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, str]:
    """Create or update a suite variable."""
    from backend.app.features.suites.service import SuiteVariableService
    from backend.app.features.suites.variable_schemas import CreateVariableRequest

    # Validate request
    validated = CreateVariableRequest(**request)

    service = SuiteVariableService(db)
    await service.create_suite_variable(
        suite_id=suite_id,
        var_name=validated.name,
        config=validated.config,
        organization_id=current_user.organization_id,
    )

    return {"status": "success", "message": f"Variable {validated.name} created"}


@router.delete("/{suite_id}/variables/{var_name}")
async def delete_suite_variable(
    suite_id: int,
    var_name: str,
    db: Session = Depends(get_db),
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, str]:
    """Delete a suite variable."""
    from backend.app.features.suites.service import SuiteVariableService

    service = SuiteVariableService(db)
    await service.delete_suite_variable(
        suite_id=suite_id,
        var_name=var_name,
        organization_id=current_user["organization_id"],
    )

    return {"status": "success", "message": f"Variable {var_name} deleted"}
