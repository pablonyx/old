import asyncio
import json
import time
import traceback
from datetime import datetime
from typing import Any, AsyncGenerator, Dict, List, Optional

import boto3
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import desc
from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.config import settings
from backend.app.db.session import get_db
from backend.app.dependencies import get_current_org, get_current_user
from backend.app.features.integrations.schemas import (
    CreateIssueFromRunRequest,
    LinearIssueResponse,
)
from backend.app.features.organizations.schemas import OrganizationRead
from backend.app.features.runs.crud import (
    create_run,
    get_run,
    get_run_step_counts,
    get_run_with_step_results,
    list_all_suite_runs,
)
from backend.app.features.runs.execution_state import (
    ExecutionState,
    get_execution_state,
)
from backend.app.features.runs.models import Run, RunStatus, RunTrigger
from backend.app.features.runs.schemas import (
    FrameManifest,
    ReplayManifest,
    ReplayTimeline,
    RunCreate,
    RunRead,
    RunRequestPayload,
    SuiteRunWithDetails,
)
from backend.app.features.runs.service import (
    get_console_stream,
    get_frame_manifest_from_s3,
    get_frame_url,
    get_network_stream,
    get_replay_manifest,
    get_rrweb_stream,
    get_screenshot_url,
    get_timeline_from_s3,
    schedule_run,
)
from backend.app.features.users.schemas import SessionResponse
from backend.app.middleware.runner_auth import verify_runner_api_key
from backend.app.tasks import celery_app

router = APIRouter(prefix="/runs", tags=["runs"])
logger = get_logger(__name__)


class LegacyRunRequestPayload(BaseModel):
    """Request body for creating a new background run for a single test."""

    test_id: int
    environment_id: Optional[int] = None
    trigger: RunTrigger = RunTrigger.manual
    ci_meta: Optional[Dict[str, Any]] = None


@router.get("/suite-runs", response_model=List[SuiteRunWithDetails])
def list_suite_runs(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=1000),
    status: Optional[str] = Query(None),
    trigger: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> List[SuiteRunWithDetails]:
    """
    List all suite runs across all suites with filtering.

    Args:
        skip: Number of suite runs to skip
        limit: Maximum number of suite runs to return
        status: Filter by status
        trigger: Filter by trigger
        db: Database session
        org: Current organization

    Returns:
        List of suite runs with details
    """
    suite_runs: List[SuiteRunWithDetails] = list_all_suite_runs(
        db=db,
        org_id=org.id,
        limit=limit,
        offset=skip,
        status=status,
        trigger=trigger,
    )

    return suite_runs


@router.post("", response_model=RunRead, status_code=status.HTTP_201_CREATED)
def create_new_run(
    payload: LegacyRunRequestPayload,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> RunRead:
    """
    Create a new run immediately.

    Args:
        payload: Run creation payload
        db: Database session
        user_data: Current user session
        org: Current organization

    Returns:
        Created run data
    """
    try:
        # Extract test details for the run creation
        test_id = payload.test_id

        # Create run record
        run_data = RunCreate(
            organization_id=org.id,
            test_version_id=test_id,
            trigger=payload.trigger,
            environment_id=payload.environment_id,
            user_id=user_data.user.id,
            ci_meta=payload.ci_meta,
        )

        run = create_run(db, run_data)

        # Dispatch to background task
        try:
            # Use v2 executor if RUNNER_VERSION is v2
            task_name = (
                "backend.app.tasks.run_executor_v2.run_executor_v2"
                if settings.RUNNER_VERSION == "v2"
                else "backend.app.tasks.run_executor.run_executor"
            )
            logger.info(
                "Dispatching run to task",
                category=LogCategory.TEST_EXECUTION,
                run_id=run.id,
                task_name=task_name,
                runner_version=settings.RUNNER_VERSION,
            )
            celery_app.send_task(
                task_name,
                args=[str(run.id)],
                queue="runs",
            )
        except Exception as e:
            # If we can't dispatch to background, at least we have the record
            logger.error("Failed to dispatch run to background", error=str(e), run_id=run.id, exc_info=True)

        return RunRead.from_db(run)

    except Exception as e:
        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create run: {str(e)}",
        ) from e


@router.post(
    "/background", response_model=RunRead, status_code=status.HTTP_202_ACCEPTED
)
def create_background_run(
    payload: RunRequestPayload,
    test_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> RunRead:
    """
    Create a background run for a test.

    Args:
        payload: Run creation payload
        test_id: Test ID to run
        db: Database session
        user_data: Current user session
        org: Current organization

    Returns:
        Accepted run data
    """
    try:
        run = schedule_run(
            db=db,
            org_id=org.id,
            payload=payload,
            test_version_id=test_id,
            user_id=user_data.user.id,
        )

        # Dispatch to Celery
        # Use v2 executor if RUNNER_VERSION is v2
        task_name = (
            "backend.app.tasks.run_executor_v2.run_executor_v2"
            if settings.RUNNER_VERSION == "v2"
            else "backend.app.tasks.run_executor.run_executor"
        )
        logger.info(
            "Dispatching background run to task",
            category=LogCategory.TEST_EXECUTION,
            run_id=run.id,
            task_name=task_name,
            runner_version=settings.RUNNER_VERSION,
        )
        celery_app.send_task(
            task_name,
            args=[str(run.id)],
            queue="runs",
        )

        return RunRead.from_db(run)

    except Exception as e:
        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to schedule run: {str(e)}",
        ) from e


@router.get("/{run_id}", response_model=RunRead)
def get_run_by_id(
    run_id: str,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> RunRead:
    """
    Get a run by ID.

    Args:
        run_id: Run ID
        db: Database session
        org: Current organization

    Returns:
        Run data
    """
    run = get_run_with_step_results(db, run_id, org.id)
    if not run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Run not found"
        )

    # Convert to RunRead to ensure all fields are available
    run_read = RunRead.from_db(run)

    # Add step counts to the response
    step_counts = get_run_step_counts(db, run_id)
    run_read.steps_total = step_counts["total"]
    run_read.steps_passed = step_counts["passed"]
    run_read.steps_failed = step_counts["failed"]

    # Add test information if available
    from backend.app.features.tests.models import TestCase, TestVersion

    if run.test_version_id:
        test_version = (
            db.query(TestVersion).filter(TestVersion.id == run.test_version_id).first()
        )
        if test_version and test_version.test_id:
            test_case = (
                db.query(TestCase).filter(TestCase.id == test_version.test_id).first()
            )
            if test_case:
                run_read.test_name = test_case.name
                run_read.test_slug = test_case.slug

    # Generate step summary
    if run.status == RunStatus.completed:
        run_read.step_summary = (
            f"{step_counts['passed']}/{step_counts['total']} steps passed"
        )
    elif run.status == RunStatus.failed and step_counts["failed"] > 0:
        # Try to get the first failed step for context
        from backend.app.features.runs.models import StepResult

        failed_step = (
            db.query(StepResult)
            .filter(StepResult.run_id == run.id, StepResult.status == "failed")
            .order_by(StepResult.order)
            .first()
        )

        if failed_step and failed_step.description:
            run_read.step_summary = f"Failed at: {failed_step.description}"
        else:
            run_read.step_summary = (
                f"{step_counts['failed']}/{step_counts['total']} steps failed"
            )
    logger.debug("Returning run read", run_id=run_id)
    return run_read


@router.put("/{run_id}/complete", response_model=RunRead)
def update_run_complete(
    run_id: str,
    data: Dict[str, Any],
    request: Request,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> RunRead:
    """
    Mark a run as completed with results.

    Args:
        run_id: Run ID
        data: Completion data
        request: HTTP request
        db: Database session
        current_user: Current user

    Returns:
        Updated run data
    """
    run = get_run(db, run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")

    if "artefacts_url" in data:
        run.artefacts_url = data["artefacts_url"]
        db.commit()

    return RunRead.from_db(run)


@router.get("/{run_id}/logs")
def get_run_logs(
    run_id: str,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Response:
    """
    Get logs for a run.

    Args:
        run_id: Run ID
        db: Database session
        current_user: Current user

    Returns:
        Run logs
    """
    run = get_run(db, run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")

    if not run.artefacts_url:
        raise HTTPException(status_code=404, detail="Logs not available")

    try:
        # Parse S3 URL (in format s3://bucket/key)
        s3_parts = run.artefacts_url.replace("s3://", "").split("/", 1)
        bucket = s3_parts[0]
        key_prefix = s3_parts[1]

        # Get object from S3
        s3 = boto3.client("s3")
        response = s3.get_object(Bucket=bucket, Key=f"{key_prefix}/logs.ndjson")
        content = response["Body"].read().decode("utf-8")

        # Return NDJSON content
        return Response(content=content, media_type="application/x-ndjson")
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Error fetching logs: {str(e)}"
        ) from e


@router.get("/{run_id}/network")
def get_run_network(
    run_id: str,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Response:
    """
    Get network events for a run.

    Args:
        run_id: Run ID
        db: Database session
        current_user: Current user

    Returns:
        Network events
    """
    run = get_run(db, run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")

    if not run.artefacts_url:
        raise HTTPException(status_code=404, detail="Network events not available")

    try:
        # Parse S3 URL (in format s3://bucket/key)
        s3_parts = run.artefacts_url.replace("s3://", "").split("/", 1)
        bucket = s3_parts[0]
        key_prefix = s3_parts[1]

        # Get object from S3
        s3 = boto3.client("s3")
        response = s3.get_object(Bucket=bucket, Key=f"{key_prefix}/network.ndjson")
        content = response["Body"].read().decode("utf-8")

        # Return NDJSON content
        return Response(content=content, media_type="application/x-ndjson")
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Error fetching network events: {str(e)}"
        ) from e


@router.get("/{run_id}/events")
async def stream_run_events(
    run_id: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> StreamingResponse:
    """
    Stream run events in real-time.

    Args:
        run_id: Run ID
        db: Database session
        user_data: Current user session
        org: Current organization

    Returns:
        Streaming response with events
    """
    # Verify run exists and user has access
    run = get_run(db, run_id, org.id)
    if not run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Run not found"
        )

    async def event_generator() -> AsyncGenerator[str, None]:
        # Send initial alive event
        yield f"data: {json.dumps({'type': 'alive', 'timestamp': time.time()})}\n\n"

        # Poll for run status changes
        last_status = run.status
        while True:
            await asyncio.sleep(1)

            # Check current status
            current_run = get_run(db, run_id, org.id)
            if current_run and current_run.status != last_status:
                yield f"data: {json.dumps({'type': 'status_change', 'status': current_run.status.value, 'timestamp': time.time()})}\n\n"
                last_status = current_run.status

                # Stop streaming if run is finished
                if current_run.status in [
                    RunStatus.completed,
                    RunStatus.failed,
                    RunStatus.aborted,
                ]:
                    break

    return StreamingResponse(
        event_generator(),
        media_type="text/plain",
        headers={"Cache-Control": "no-cache"},
    )


@router.get("", response_model=List[RunRead])
def list_runs(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    test_version_id: Optional[int] = Query(None),
    slug: Optional[str] = Query(None, description="Test case slug to filter runs"),
    status: Optional[str] = Query(None),
    trigger: Optional[str] = Query(None),
    from_: Optional[datetime] = Query(None, alias="from"),
    to: Optional[datetime] = Query(None),
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> List[RunRead]:
    """
    List runs with filtering.

    Args:
        skip: Number of runs to skip
        limit: Maximum number of runs to return
        test_version_id: Filter by test version ID (deprecated, use slug instead)
        slug: Filter by test case slug
        status: Filter by status
        trigger: Filter by trigger
        from_: Filter by start date
        to: Filter by end date
        db: Database session
        org: Current organization

    Returns:
        List of runs
    """
    logger.debug("Listing runs", org_id=org.id)
    """List runs with optional filtering and pagination."""
    # Import locally to avoid circular imports
    from backend.app.features.tests.models import TestCase, TestVersion

    query = db.query(Run).filter(Run.organization_id == org.id)

    # Handle slug-based filtering
    if slug is not None:
        # Find the test case by slug
        test_case = (
            db.query(TestCase)
            .filter(TestCase.organization_id == org.id, TestCase.slug == slug)
            .first()
        )

        if test_case:
            # Get all version IDs for this test case
            version_ids = (
                db.query(TestVersion.id)
                .filter(TestVersion.test_id == test_case.id)
                .subquery()
            )

            # Filter runs by these version IDs
            query = query.filter(Run.test_version_id.in_(version_ids))
        else:
            # If test case not found, return empty list
            return []
    elif test_version_id is not None:
        # Keep backward compatibility with test_version_id
        query = query.filter(Run.test_version_id == test_version_id)

    if status is not None:
        query = query.filter(Run.status == status)
    if trigger is not None:
        query = query.filter(Run.trigger == trigger)
    if from_ is not None:
        query = query.filter(Run.created_at >= from_)
    if to is not None:
        query = query.filter(Run.created_at <= to)

    runs = query.order_by(desc(Run.created_at)).offset(skip).limit(limit).all()

    # Enrich with step counts and test information
    result: List[RunRead] = []
    for run in runs:
        run_read = RunRead.from_db(run)

        # Add step counts
        step_counts = get_run_step_counts(db, run.id)
        run_read.steps_total = step_counts["total"]
        run_read.steps_passed = step_counts["passed"]
        run_read.steps_failed = step_counts["failed"]

        # Add test information if available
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
                    run_read.test_name = test_case.name
                    run_read.test_slug = test_case.slug

        # Generate step summary
        if run.status == RunStatus.completed:
            run_read.step_summary = (
                f"{step_counts['passed']}/{step_counts['total']} steps passed"
            )
        elif run.status == RunStatus.failed and step_counts["failed"] > 0:
            # Try to get the first failed step for context
            from backend.app.features.runs.models import StepResult

            failed_step = (
                db.query(StepResult)
                .filter(StepResult.run_id == run.id, StepResult.status == "failed")
                .order_by(StepResult.order)
                .first()
            )

            if failed_step and failed_step.description:
                run_read.step_summary = f"Failed at: {failed_step.description}"
            else:
                run_read.step_summary = (
                    f"{step_counts['failed']}/{step_counts['total']} steps failed"
                )

        # Add error summary for failed or system_exception runs
        if run.status in [RunStatus.failed, RunStatus.system_exception]:
            from backend.app.features.runs.service import generate_error_summary

            run_read.error_summary = generate_error_summary(run, db)

        result.append(run_read)
    return result


@router.post("", status_code=202, response_model=RunRead)
def schedule_single_run(
    body: RunRequestPayload,
    db: Session = Depends(get_db),
    usr: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> RunRead:
    """Schedule a single run."""
    # This endpoint needs implementation - for now raise not implemented
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="This endpoint is not yet implemented",
    )


@router.get("/{run_id}/replay/manifest", response_model=ReplayManifest)
async def get_replay_manifest_endpoint(
    run_id: str,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> ReplayManifest:
    """
    Get replay manifest for a run.

    Args:
        run_id: Run ID
        db: Database session
        org: Current organization

    Returns:
        Replay manifest
    """
    manifest = await get_replay_manifest(db, run_id, org.id)
    if not manifest:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Replay manifest not found for this run",
        )
    return manifest


@router.get("/{run_id}/replay/screenshot/{step_id}/{timing}")
async def get_screenshot(
    run_id: str,
    step_id: str,
    timing: str,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> Response:
    """Get a specific screenshot."""
    url = await get_screenshot_url(db, run_id, step_id, timing, org.id)
    logger.debug("Screenshot URL", url=url, run_id=run_id, step_id=step_id)
    if not url:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Screenshot not found"
        )

    return Response(
        status_code=302, headers={"Location": url, "Cache-Control": "max-age=3600"}
    )


@router.get("/{run_id}/replay/network")
async def get_network_har(
    run_id: str,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> Response:
    """Get network HAR file."""
    return StreamingResponse(
        get_network_stream(db, run_id, org.id),
        media_type="application/json",
        headers={
            "Content-Disposition": f"attachment; filename=run-{run_id}-network.har"
        },
    )


@router.get("/{run_id}/replay/console")
async def get_console_logs_endpoint(
    run_id: str,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> Response:
    """Get console logs."""
    return StreamingResponse(
        get_console_stream(db, run_id, org.id),
        media_type="application/x-ndjson",
        headers={
            "Content-Disposition": f"attachment; filename=run-{run_id}-console.ndjson"
        },
    )


@router.get("/{run_id}/replay/rrweb")
async def get_rrweb_recording(
    run_id: str,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> Response:
    """Get rrweb recording data."""
    return StreamingResponse(
        get_rrweb_stream(db, run_id, org.id),
        media_type="application/x-ndjson",
        headers={
            "Content-Encoding": "identity",
            "Content-Disposition": f"attachment; filename=run-{run_id}-rrweb.ndjson",
        },
    )


# NEW: Frame replay endpoints
@router.get("/{run_id}/replay/frames/manifest", response_model=FrameManifest)
async def get_frame_manifest(
    run_id: str,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> FrameManifest:
    logger.debug("Getting frame manifest", run_id=run_id)
    """Get frame manifest for replay."""
    manifest = await get_frame_manifest_from_s3(db, run_id, org.id)
    if not manifest:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Frame data not found for this run",
        )
    return manifest


@router.get("/{run_id}/replay/frames/{frame_number}")
async def get_frame(
    run_id: str,
    frame_number: int,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> Response:
    """Get a specific frame with caching headers."""
    frame_url = await get_frame_url(db, run_id, frame_number, org.id)
    if not frame_url:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Frame not found"
        )

    # Return redirect with aggressive caching
    return Response(
        status_code=302,
        headers={
            "Location": frame_url,
            "Cache-Control": "public, max-age=31536000, immutable",
        },
    )


@router.get("/{run_id}/replay/timeline", response_model=ReplayTimeline)
async def get_replay_timeline(
    run_id: str,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> ReplayTimeline:
    """Get synchronized timeline data for replay."""
    timeline = await get_timeline_from_s3(db, run_id, org.id)
    if not timeline:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Timeline not found"
        )
    return timeline


@router.get("/{run_id}/debug-data")
async def get_debug_data(
    run_id: str,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Single endpoint to fetch all debug view data efficiently."""
    # Get run with all related data in one query
    run = get_run_with_step_results(db, run_id, org.id)
    if not run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Run not found"
        )

    # Get step counts
    step_counts = get_run_step_counts(db, run_id)

    # Get manifest
    manifest = await get_replay_manifest(db, run_id, org.id)

    # Build combined response
    return {
        "run": RunRead.from_db(run),
        "stepCounts": step_counts,
        "manifest": manifest,
        "hasFrames": bool(run.frames_url),
        "hasReplayData": manifest is not None and manifest.stepsCount > 0,
    }


@router.post(
    "/{run_id}/healing",
    dependencies=[Depends(verify_runner_api_key)],
    include_in_schema=False,
)
async def persist_healing_info(
    run_id: str,
    healing_data: Dict[str, Any],
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    """Persist healing information for a step."""
    # This endpoint is called by the runner to record healing info
    # The actual healing record is already created by the AI endpoint
    # This is just for logging purposes - no duplicate record creation

    # Log the healing for observability
    logger.info(
        "Healing info persisted",
        category=LogCategory.TEST_EXECUTION,
        run_id=run_id,
        step_id=healing_data.get("step_id"),
        original=healing_data.get("original"),
        healed=healing_data.get("healed"),
    )

    return {"status": "success"}


@router.post("/{run_id}/create-linear-issue")
async def create_linear_issue_from_run(
    run_id: str,
    issue_request: CreateIssueFromRunRequest,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
    user_data: SessionResponse = Depends(get_current_user),
) -> LinearIssueResponse:
    """Create a Linear issue from a failed test run."""
    from backend.app.features.integrations.service import create_linear_issue_from_run

    try:
        # Create the issue using the integration service
        issue = await create_linear_issue_from_run(org.id, run_id, issue_request, db)
        return issue
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to create Linear issue: {str(e)}"
        ) from e


@router.get("/{run_id}/steps/{step_id}/substeps")
async def get_step_substeps(
    run_id: str,
    step_id: str,
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """
    Get AI_NL substeps for a specific step.

    Returns the substeps stored in the StepResult's store field.
    """
    from backend.app.features.runs.models import StepResult

    # Find the step result for this run and step
    step_result = (
        db.query(StepResult)
        .filter(
            StepResult.run_id == run_id, StepResult.action_id.like(f"step-{step_id}-%")
        )
        .first()
    )

    if not step_result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Step result not found"
        )

    # Check if this step has substeps in the store field
    if not step_result.store or "substeps" not in step_result.store:
        return {"substeps": []}

    return {"substeps": step_result.store["substeps"]}


@router.get("/{run_id}/execution-state", response_model=Optional[ExecutionState])
async def get_run_execution_state(
    run_id: str,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Optional[ExecutionState]:
    """
    Get current execution state for a running test.

    This endpoint returns the real-time execution state stored in Redis,
    which includes the current step being executed, progress information,
    and status of each step.

    Args:
        run_id: Run ID
        db: Database session
        current_user: Current user

    Returns:
        ExecutionState if available, None if not found or test not running
    """
    # Verify run exists and user has access
    run = get_run(db, run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")

    # Get execution state from Redis
    state = await get_execution_state(run_id)
    return state
