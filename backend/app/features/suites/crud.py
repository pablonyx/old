from typing import Any, Dict, List, Optional

from sqlalchemy import desc, func, or_
from sqlalchemy.orm import Session, joinedload

from backend.app.features.organizations.models import Organization
from backend.app.features.runs import crud as run_crud
from backend.app.features.runs.crud import get_suite_run_stats
from backend.app.features.suites.models import Schedule, Suite, SuiteRun
from backend.app.features.suites.schemas import (
    SuiteCreate,
    SuiteListItem,
    SuiteUpdate,
    SuiteWithInfo,
)
from backend.app.features.tests.models import (
    TestCase,
)
from backend.app.features.users.models import User


def build_suite_info(db: Session, suite: Suite, org_id: int) -> SuiteWithInfo:
    """
    Build a SuiteWithInfo object for a given suite, enriching it with computed fields.
    """
    # Get tests that belong to this suite directly
    tests = db.query(TestCase).filter(TestCase.suite_id == suite.id).all()
    test_ids = [t.id for t in tests]

    # Count tests
    test_count = len(tests)

    # Get tags (combining tags from all tests)
    tags: list[str] = []
    if test_ids:
        test_cases = db.query(TestCase).filter(TestCase.id.in_(test_ids)).all()
        for test in test_cases:
            default_tags = getattr(test, "default_tags", None)
            if isinstance(default_tags, list):
                tags.extend(tag for tag in default_tags if tag not in tags)

    # Get schedule info
    schedule = (
        db.query(Schedule)
        .filter(Schedule.suite_id == suite.id, Schedule.active.is_(True))
        .first()
    )
    scheduled_run = None
    if schedule:
        # Convert cron expression to a more user-friendly format
        frequency = "custom"
        if schedule.cron == "0 * * * *":
            frequency = "hourly"
        elif schedule.cron.startswith("0 0 "):
            frequency = "daily"
        elif schedule.cron.startswith("0 0 * * 0"):
            frequency = "weekly"
        elif schedule.cron.startswith("0 0 1 "):
            frequency = "monthly"

        scheduled_run = {
            "frequency": frequency,
            "cron": schedule.cron,
            "timezone": schedule.timezone,
        }

    # Get run count for this suite
    run_count = (
        db.query(func.count())
        .select_from(SuiteRun)
        .filter(SuiteRun.suite_id == suite.id)
        .scalar()
        or 0
    )

    # Get latest run info
    latest_run = (
        db.query(SuiteRun)
        .filter(SuiteRun.suite_id == suite.id)
        .order_by(desc(SuiteRun.created_at))
        .first()
    )

    last_run_at = None
    last_run_status = None
    last_run_duration = None
    last_run_passed_tests = None
    last_run_failed_tests = None
    last_run_total_tests = None

    if latest_run:
        last_run_at = latest_run.created_at
        last_run_status = latest_run.status.value if latest_run.status else None
        if latest_run.started_at and latest_run.ended_at:
            last_run_duration = int(
                (latest_run.ended_at - latest_run.started_at).total_seconds() * 1000
            )

        # Get run statistics
        stats = get_suite_run_stats(db, str(latest_run.id))
        last_run_passed_tests = stats["passed_tests"]
        last_run_failed_tests = stats["failed_tests"]
        last_run_total_tests = stats["total_tests"]

    # Get creator name if available
    creator_name = None
    if suite.created_by:
        user = db.query(User).filter(User.id == suite.created_by).first()
        if user:
            name = f"{user.first_name} {user.last_name}".strip()
            if name:
                creator_name = name
            elif isinstance(user.email, str):
                creator_name = user.email
            else:
                creator_name = None

    # Create SuiteWithInfo
    return SuiteWithInfo(
        id=suite.id,
        name=str(suite.name),
        description=str(suite.description) if suite.description is not None else None,
        created_at=suite.created_at,
        updated_at=None,  # We don't track updates yet
        notifications_enabled=suite.notifications_enabled,
        tags=tags,
        test_count=test_count,
        test_ids=test_ids,
        scheduled_run=scheduled_run,
        created_by=creator_name,
        run_count=run_count,
        last_run_at=last_run_at,
        last_run_status=last_run_status,
        last_run_duration=last_run_duration,
        last_run_passed_tests=last_run_passed_tests,
        last_run_failed_tests=last_run_failed_tests,
        last_run_total_tests=last_run_total_tests,
        base_url=suite.base_url.url if suite.base_url else None,
        browser_settings=suite.browser_settings,
        notification_trigger=suite.notification_trigger,
    )


def get_suites_with_info(
    db: Session,
    org_id: int,
    skip: int = 0,
    limit: int = 100,
    tag: Optional[str] = None,
    search: Optional[str] = None,
) -> List[SuiteListItem]:
    """
    Get all suites with their test counts, tags, and schedule info.
    """
    # Base query for suites in the organization
    query = db.query(Suite).filter(Suite.organization_id == org_id)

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

    # For each suite, get additional info
    result = []
    for suite in suites:
        suite_info = build_suite_info(db, suite, org_id)

        # Filter by tag if provided
        if tag and tag not in suite_info.tags:
            continue

        # Convert to SuiteListItem for backward compatibility
        suite_item = SuiteListItem(
            id=suite_info.id,
            name=suite_info.name,
            description=suite_info.description,
            created_at=suite_info.createdAt,
            updated_at=suite_info.updatedAt,
            tags=suite_info.tags,
            test_count=suite_info.testCount,
            scheduled_run=suite_info.scheduledRun,
            created_by=suite_info.createdBy,
            run_count=suite_info.runCount,
            last_run_at=suite_info.lastRunAt,
            last_run_status=suite_info.lastRunStatus,
            last_run_duration=suite_info.lastRunDuration,
            last_run_id=suite_info.lastRunId,
        )
        result.append(suite_item)

    return result


def get_suite(db: Session, suite_id: int) -> Optional[Suite]:
    """Get a suite by ID."""
    return db.query(Suite).filter(Suite.id == suite_id).first()


def get_suite_by_id(db: Session, suite_id: int, org_id: int) -> Optional[Suite]:
    """Get a suite by ID."""
    return (
        db.query(Suite)
        .filter(Suite.id == suite_id, Suite.organization_id == org_id)
        .first()
    )


def get_suite_with_tests(
    db: Session, suite_id: int, org_id: int
) -> Optional[Dict[str, Any]]:
    """Get a suite with its test IDs."""
    suite = (
        db.query(Suite)
        .options(joinedload(Suite.base_url))
        .filter(Suite.id == suite_id, Suite.organization_id == org_id)
        .first()
    )

    if not suite:
        return None

    # Get test IDs from direct relationship
    test_ids = [
        t.id for t in db.query(TestCase).filter(TestCase.suite_id == suite_id).all()
    ]

    # Get schedule
    schedule = (
        db.query(Schedule)
        .filter(Schedule.suite_id == suite_id, Schedule.active.is_(True))
        .first()
    )

    return {"suite": suite, "test_ids": test_ids, "schedule": schedule}


def create_suite(db: Session, org_id: int, user_id: int, data: SuiteCreate) -> Suite:
    """Create a new suite with optional tests."""
    # Check if organization exists
    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        raise ValueError(f"Organization with ID {org_id} not found")

    # Create suite
    suite = Suite(
        organization_id=org_id,
        name=data.name,
        description=data.description,
        selector_type=data.selector_type,
        selector_value=data.selector_value,
        default_env_id=data.default_env_id,
        created_by=user_id,
        notifications_enabled=data.notifications_enabled,
        base_url_id=data.base_url_id,
    )

    db.add(suite)
    db.flush()  # Flush to get the ID but don't commit yet

    # Update tests to belong to this suite if provided
    if data.test_ids:
        for test_id in data.test_ids:
            # Verify the test exists and belongs to the organization
            test = (
                db.query(TestCase)
                .filter(TestCase.id == test_id, TestCase.organization_id == org_id)
                .first()
            )

            if test:
                test.suite_id = suite.id
                db.add(test)

    db.commit()
    db.refresh(suite)

    # Load the base_url relationship
    suite = (
        db.query(Suite)
        .options(joinedload(Suite.base_url))
        .filter(Suite.id == suite.id)
        .first()
    )

    return suite


def update_suite(
    db: Session,
    suite_id: int,
    org_id: int,
    data: SuiteUpdate,
    sent_fields: Optional[set] = None,
) -> Optional[Suite]:
    """Update a suite."""
    suite = (
        db.query(Suite)
        .filter(Suite.id == suite_id, Suite.organization_id == org_id)
        .first()
    )

    if not suite:
        return None

    # Update fields if provided
    if sent_fields:
        # Use sent_fields to know which fields were explicitly sent
        all_data = data.dict()
        for field_name in sent_fields:
            if field_name in all_data:
                value = all_data[field_name]
                setattr(suite, field_name, value)
    else:
        # Fallback to the old behavior
        update_data = data.dict(exclude_unset=True)
        for key, value in update_data.items():
            setattr(suite, key, value)

    db.commit()
    db.refresh(suite)

    # Load the base_url relationship
    suite = (
        db.query(Suite)
        .options(joinedload(Suite.base_url))
        .filter(Suite.id == suite.id)
        .first()
    )

    return suite


def delete_suite(db: Session, suite_id: int, org_id: int) -> bool:
    """Delete a suite."""
    suite = (
        db.query(Suite)
        .filter(Suite.id == suite_id, Suite.organization_id == org_id)
        .first()
    )

    if not suite:
        return False

    db.delete(suite)
    db.commit()
    return True


def get_organization_suites(db: Session, org_id: int) -> List[SuiteListItem]:
    """Backward compatibility: call get_suites_with_info."""
    return get_suites_with_info(db, org_id)


def add_tests_to_suite(
    db: Session, suite_id: int, org_id: int, test_ids: List[int]
) -> List[TestCase]:
    """Move tests to a suite. Returns list of tests that were moved."""
    suite = (
        db.query(Suite)
        .filter(Suite.id == suite_id, Suite.organization_id == org_id)
        .first()
    )
    if not suite:
        raise ValueError(f"Suite with ID {suite_id} not found in organization {org_id}")

    moved_tests = []
    for test_id in test_ids:
        test = (
            db.query(TestCase)
            .filter(TestCase.id == test_id, TestCase.organization_id == org_id)
            .first()
        )
        if test:
            # Check if test has compatible base URL or no base URL requirement
            if suite.base_url_id and test.suite and test.suite.base_url_id:
                if test.suite.base_url_id != suite.base_url_id:
                    continue  # Skip tests with incompatible base URLs

            test.suite_id = suite_id
            moved_tests.append(test)

    if moved_tests:
        db.commit()
    return moved_tests


def remove_test_from_suite(
    db: Session, suite_id: int, test_id: int, org_id: int
) -> bool:
    """Remove a test from a suite by moving it to Uncategorized."""
    # Verify the test exists and belongs to this suite
    test = (
        db.query(TestCase)
        .filter(
            TestCase.id == test_id,
            TestCase.suite_id == suite_id,
            TestCase.organization_id == org_id,
        )
        .first()
    )

    if not test:
        return False

    # Find or create the Uncategorized suite for this org
    uncategorized_suite = (
        db.query(Suite)
        .filter(Suite.organization_id == org_id, Suite.name == "Uncategorized")
        .first()
    )

    if not uncategorized_suite:
        uncategorized_suite = Suite(
            organization_id=org_id,
            name="Uncategorized",
            description="Tests without a specific suite",
            selector_type="list",
        )
        db.add(uncategorized_suite)
        db.flush()

    # Move test to Uncategorized
    test.suite_id = uncategorized_suite.id
    db.commit()
    return True


def create_or_update_schedule(
    db: Session, suite_id: int, org_id: int, cron: str, timezone: str = "UTC"
) -> Optional[Schedule]:
    """Create or update a schedule for a suite."""
    # Verify the suite exists and belongs to the organization
    suite = (
        db.query(Suite)
        .filter(Suite.id == suite_id, Suite.organization_id == org_id)
        .first()
    )

    if not suite:
        return None

    # Find existing schedule
    schedule = (
        db.query(Schedule)
        .filter(Schedule.suite_id == suite_id, Schedule.active.is_(True))
        .first()
    )

    if schedule:
        # Update existing schedule
        schedule.cron = cron
        schedule.timezone = timezone
    else:
        # Create new schedule
        schedule = Schedule(
            suite_id=suite_id, cron=cron, timezone=timezone, active=True
        )
        db.add(schedule)

    db.commit()
    if schedule in db.new or schedule in db.dirty:
        db.refresh(schedule)

    return schedule


def delete_schedule(db: Session, suite_id: int, org_id: int) -> bool:
    """Delete a schedule for a suite."""
    # Verify the suite exists and belongs to the organization
    suite = (
        db.query(Suite)
        .filter(Suite.id == suite_id, Suite.organization_id == org_id)
        .first()
    )

    if not suite:
        return False

    # Find and deactivate the schedule
    schedule = (
        db.query(Schedule)
        .filter(Schedule.suite_id == suite_id, Schedule.active.is_(True))
        .first()
    )

    if not schedule:
        return False

    schedule.active = False
    db.commit()
    return True


def create_suite_run(db: Session, suite_run_data: Any) -> SuiteRun:
    return run_crud.create_suite_run(db, suite_run_data)


def get_suite_run_with_runs(db: Session, suite_run_id: str) -> Optional[SuiteRun]:
    return run_crud.get_suite_run_with_runs(db, suite_run_id)


def update_suite_run_status(
    db: Session, suite_run_id: str, suite_run_update: Any
) -> None:
    run_crud.update_suite_run(db, suite_run_id, suite_run_update)


def get_suite_run(db: Session, suite_run_id: str) -> Optional[SuiteRun]:
    return run_crud.get_suite_run(db, suite_run_id)
