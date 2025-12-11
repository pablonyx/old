from typing import Any, Dict, List, Optional

from sqlalchemy import case, desc, func
from sqlalchemy.orm import Session

from backend.app.features.runs.models import Run, RunStatus, StepResult
from backend.app.features.runs.schemas import (
    RunCreate,
    RunUpdate,
    StepResultCreate,
    SuiteRunCreate,
    SuiteRunListItem,
    SuiteRunUpdate,
    SuiteRunWithDetails,
)


def list_runs_for_test_by_slug(db: Session, test_slug: str) -> List[Run]:
    """List runs for a test by slug."""
    runs: List[Run] = db.query(Run).filter(Run.test_slug == test_slug).all()
    return runs


def create_run(db: Session, run_data: RunCreate) -> Run:
    """Create a new run record."""
    run = Run(**run_data.dict())
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


def get_run(db: Session, run_id: str, org_id: Optional[int] = None) -> Optional[Run]:
    """Get a run by ID, optionally filtered by organization."""
    query = db.query(Run).filter(Run.id == run_id)
    if org_id is not None:
        query = query.filter(Run.organization_id == org_id)
    return query.first()


def get_run_with_step_results(
    db: Session, run_id: str, org_id: Optional[int] = None
) -> Optional[Run]:
    """Get a run with its step results loaded."""
    query = db.query(Run).filter(Run.id == run_id)
    if org_id is not None:
        query = query.filter(Run.organization_id == org_id)
    run = query.first()
    # if run:
    # Explicitly load step_results
    # This triggers the lazy loading
    return run


def update_run(
    db: Session, run_id: str, org_id: Optional[int], run_update: RunUpdate
) -> Optional[Run]:
    """Update a run record."""
    query = db.query(Run).filter(Run.id == run_id)
    if org_id is not None:
        query = query.filter(Run.organization_id == org_id)

    run = query.first()
    if not run:
        return None

    update_data = run_update.dict(exclude_unset=True)
    for field, value in update_data.items():
        setattr(run, field, value)

    db.add(run)
    db.commit()
    db.refresh(run)
    return run


def get_run_step_counts(db: Session, run_id: str) -> Dict[str, int]:
    """Get step counts for a run."""
    counts = (
        db.query(
            func.count(StepResult.id).label("total"),
            func.sum(case((StepResult.status == "passed", 1), else_=0)).label("passed"),
            func.sum(case((StepResult.status == "failed", 1), else_=0)).label("failed"),
            func.sum(case((StepResult.status == "error", 1), else_=0)).label("error"),
        )
        .filter(StepResult.run_id == run_id)
        .first()
    )

    if counts is None:
        return {
            "total": 0,
            "passed": 0,
            "failed": 0,
            "error": 0,
        }

    return {
        "total": counts.total or 0,
        "passed": counts.passed or 0,
        "failed": counts.failed or 0,
        "error": counts.error or 0,
    }


def create_step_result(db: Session, step_result_data: StepResultCreate) -> StepResult:
    """Create a new step result record."""
    step_result = StepResult(**step_result_data.dict())
    db.add(step_result)
    db.commit()
    db.refresh(step_result)
    return step_result


def get_suite_run_with_runs(db: Session, suite_run_id: str) -> Any:
    """Get a suite run with its associated runs."""
    # Import here to avoid circular imports
    from backend.app.features.suites.models import SuiteRun

    return db.query(SuiteRun).filter(SuiteRun.id == suite_run_id).first()


def update_suite_run(
    db: Session, suite_run_id: str, suite_run_update: SuiteRunUpdate
) -> Any:
    """Update a suite run."""
    # Import here to avoid circular imports
    from backend.app.features.suites.models import SuiteRun

    suite_run = db.query(SuiteRun).filter(SuiteRun.id == suite_run_id).first()
    if not suite_run:
        return None

    update_data = suite_run_update.dict(exclude_unset=True)
    for field, value in update_data.items():
        setattr(suite_run, field, value)

    db.add(suite_run)
    db.commit()
    db.refresh(suite_run)
    return suite_run


def create_suite_run(
    db: Session, suite_run_data: SuiteRunCreate, org_id: Optional[int] = None
) -> Any:
    """Create a suite run and all its individual test runs."""
    # Import here to avoid circular imports
    from backend.app.features.suites.models import SuiteRun
    from backend.app.features.tests.models import TestCase, TestVersion

    # Create a new suite run with the provided data
    suite_run_data_dict = suite_run_data.dict()
    base_url_override = suite_run_data_dict.pop("base_url_override", None)
    suite_run = SuiteRun(
        **suite_run_data_dict,
    )
    db.add(suite_run)
    db.flush()  # Flush to get the suite_run.id but don't commit yet

    # Get the suite and its tests
    suite_id = suite_run_data.suite_id
    if suite_id:
        # Get all tests in this suite (tests now have direct suite_id foreign key)
        test_cases = db.query(TestCase).filter(TestCase.suite_id == suite_id).all()

        # Create runs for each test (with scenario expansion)
        for test_case in test_cases:
            # Get the latest version of the test
            latest_version = (
                db.query(TestVersion)
                .filter(
                    TestVersion.test_id == test_case.id,
                    TestVersion.branch == "main",
                    TestVersion.version_int == 1,
                )
                .first()
            )

            if not latest_version:
                continue

            # Merge ci_meta with base_url_override if provided
            ci_meta = suite_run_data.ci_meta.copy() if suite_run_data.ci_meta else {}
            if base_url_override:
                ci_meta["base_url_override"] = base_url_override

            # Prepare base run data
            base_run_data = {
                "organization_id": test_case.organization_id,
                "test_version_id": latest_version.id,
                "trigger": suite_run_data.trigger,
                "environment_id": suite_run_data.environment_id,
                "status": RunStatus.queued,
                "ci_meta": ci_meta if ci_meta else None,
            }

            # Import the test crud module to use scenario helpers
            from backend.app.features.tests import crud as test_crud

            # Create runs with scenario expansion
            test_crud.create_runs_for_test_scenarios(
                db=db,
                test=test_case,
                base_run_data=base_run_data,
                suite_run_id=str(suite_run.id),
            )

            # Note: runs are already added to session in the helper function

    db.commit()
    db.refresh(suite_run)
    return suite_run


def get_suite_run_stats(db: Session, suite_run_id: str) -> Dict[str, int]:
    """Get statistics for a suite run (count of passed/failed tests)."""
    # Count runs associated with this suite run
    counts = (
        db.query(
            func.count(Run.id).label("total"),
            func.sum(case((Run.status == "completed", 1), else_=0)).label("passed"),
            func.sum(case((Run.status == "failed", 1), else_=0)).label("failed"),
        )
        .filter(Run.suite_run_id == suite_run_id)
        .first()
    )

    if counts is None:
        return {
            "total_tests": 0,
            "passed_tests": 0,
            "failed_tests": 0,
        }

    return {
        "total_tests": counts.total or 0,
        "passed_tests": counts.passed or 0,
        "failed_tests": counts.failed or 0,
    }


def list_suite_runs(
    db: Session,
    suite_id: int,
    limit: int = 10,
    offset: int = 0,
    status: Optional[RunStatus] = None,
) -> List[SuiteRunListItem]:
    """List suite runs for a specific suite."""
    # Import here to avoid circular imports
    from backend.app.features.suites.models import SuiteRun

    query = db.query(SuiteRun).filter(SuiteRun.suite_id == suite_id)

    if status:
        query = query.filter(SuiteRun.status == status)

    suite_runs = (
        query.order_by(desc(SuiteRun.created_at)).offset(offset).limit(limit).all()
    )

    # Convert to SuiteRunListItem objects
    result = []
    for suite_run in suite_runs:
        # Calculate duration if possible
        duration_ms = None
        if suite_run.started_at and suite_run.ended_at:
            duration_ms = int(
                (suite_run.ended_at - suite_run.started_at).total_seconds() * 1000
            )

        # Get stats for this suite run
        stats = get_suite_run_stats(db, suite_run.id)

        result.append(
            SuiteRunListItem(
                id=suite_run.id,
                suite_id=suite_run.suite_id,
                trigger=suite_run.trigger,
                status=suite_run.status,
                started_at=suite_run.started_at,
                ended_at=suite_run.ended_at,
                created_at=suite_run.created_at,
                duration_ms=duration_ms,
                total_tests=stats["total_tests"],
                passed_tests=stats["passed_tests"],
                failed_tests=stats["failed_tests"],
            )
        )

    return result


def list_all_suite_runs(
    db: Session,
    org_id: int,
    limit: int = 50,
    offset: int = 0,
    status: Optional[RunStatus] = None,
    trigger: Optional[str] = None,
) -> List[SuiteRunWithDetails]:
    """List all suite runs across all suites for an organization."""
    # Import here to avoid circular imports
    from backend.app.features.suites.models import Suite, SuiteRun

    # Build query joining with Suite to filter by organization
    query = db.query(SuiteRun).join(Suite).filter(Suite.organization_id == org_id)

    if status:
        query = query.filter(SuiteRun.status == status)

    if trigger:
        query = query.filter(SuiteRun.trigger == trigger)

    suite_runs = (
        query.order_by(desc(SuiteRun.created_at)).offset(offset).limit(limit).all()
    )

    # Convert to SuiteRunWithDetails objects with stats
    result = []
    for suite_run in suite_runs:
        # Calculate duration if possible
        duration_ms = None
        if suite_run.started_at and suite_run.ended_at:
            duration_ms = int(
                (suite_run.ended_at - suite_run.started_at).total_seconds() * 1000
            )

        # Get stats for this suite run
        stats = get_suite_run_stats(db, suite_run.id)

        # Generate error summary for failed suite runs
        error_summary = None
        if suite_run.status == RunStatus.failed:
            from backend.app.features.runs.service import generate_suite_error_summary

            error_summary = generate_suite_error_summary(suite_run.id, db)

        result.append(
            SuiteRunWithDetails(
                id=suite_run.id,
                suite_id=suite_run.suite_id,
                suite_name=suite_run.suite.name if suite_run.suite else None,
                suite_description=suite_run.suite.description
                if suite_run.suite
                else None,
                trigger=suite_run.trigger,
                status=suite_run.status,
                started_at=suite_run.started_at,
                ended_at=suite_run.ended_at,
                created_at=suite_run.created_at,
                duration_ms=duration_ms,
                total_tests=stats["total_tests"],
                passed_tests=stats["passed_tests"],
                failed_tests=stats["failed_tests"],
                error_summary=error_summary,
            )
        )

    return result
