"""
Service layer for suites feature.
Contains business logic and orchestrates crud operations.
"""
import re
from typing import Any, Dict, List, Optional, Set, Tuple

from fastapi import HTTPException
from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.runs.models import RunStatus, RunTrigger
from backend.app.features.runs.schemas import SuiteRunCreate
from backend.app.features.suites import crud
from backend.app.features.suites.models import Schedule, Suite, SuiteRun
from backend.app.features.suites.schemas import ScheduleCreate, SuiteCreate, SuiteUpdate
from backend.app.features.suites.variable_schemas import VariableConfig
from backend.app.features.tests.models import TestCase
from backend.app.features.tests.service import get_all_dependencies

logger = get_logger(__name__)


def get_suite(suite_id: int, org_id: int, db: Session) -> Optional[Suite]:
    """Get a suite by ID, verifying it belongs to the organization."""
    suite = crud.get_suite_by_id(db, suite_id, org_id)
    if not suite:
        return None
    return suite


def get_suite_with_tests(suite_id: int, org_id: int, db: Session) -> Optional[Suite]:
    """Get a suite with its tests, verifying it belongs to the organization."""
    suite_with_tests = crud.get_suite_with_tests(db, suite_id, org_id)
    if not suite_with_tests or not suite_with_tests["suite"]:
        return None
    suite = suite_with_tests["suite"]
    if suite.organization_id != org_id:
        return None
    return suite


def list_organization_suites(org_id: int, db: Session) -> List[Any]:
    """List all suites for an organization."""
    logger.info(
        "Listing suites for organization",
        category=LogCategory.TEST_EXECUTION,
        org_id=org_id,
    )
    suites: List[Any] = crud.get_suites_with_info(db, org_id)
    return suites


def create_suite(
    org_id: int, user_id: int, suite_data: SuiteCreate, db: Session
) -> Suite:
    """Create a new test suite."""
    logger.info(
        "Creating suite",
        category=LogCategory.TEST_EXECUTION,
        suite_name=suite_data.name,
        org_id=org_id,
    )

    # Set organization ID
    suite_data_with_org = SuiteCreate(
        **suite_data.dict(), organization_id=org_id, created_by=user_id
    )

    try:
        return crud.create_suite(db, org_id, user_id, suite_data_with_org)
    except Exception as e:
        logger.warning(
            "Failed to create suite", category=LogCategory.TEST_EXECUTION, error=str(e)
        )
        raise


def update_suite(
    suite_id: int, org_id: int, suite_data: SuiteUpdate, db: Session
) -> Optional[Suite]:
    """Update a test suite's details."""
    logger.info(
        "Updating suite", category=LogCategory.TEST_EXECUTION, suite_id=suite_id
    )

    # Verify suite belongs to the organization
    suite = get_suite(suite_id, org_id, db)
    if not suite:
        logger.warning(
            "Suite not found in organization",
            category=LogCategory.TEST_EXECUTION,
            suite_id=suite_id,
            org_id=org_id,
        )
        return None

    try:
        return crud.update_suite(db, suite_id, org_id, suite_data)
    except Exception as e:
        logger.warning(
            "Failed to update suite", category=LogCategory.TEST_EXECUTION, error=str(e)
        )
        raise


def delete_suite(suite_id: int, org_id: int, db: Session) -> bool:
    """Delete a test suite."""
    logger.info(
        "Deleting suite", category=LogCategory.TEST_EXECUTION, suite_id=suite_id
    )

    # Verify suite belongs to the organization
    suite = get_suite(suite_id, org_id, db)
    if not suite:
        logger.warning(
            "Suite not found in organization",
            category=LogCategory.TEST_EXECUTION,
            suite_id=suite_id,
            org_id=org_id,
        )
        return False

    try:
        result: bool = crud.delete_suite(db, suite_id, org_id)
        return result
    except Exception as e:
        logger.warning(
            "Failed to delete suite", category=LogCategory.TEST_EXECUTION, error=str(e)
        )
        return False


def validate_suite_dependencies(
    db: Session, suite_id: int, test_ids: List[int]
) -> Tuple[bool, Optional[str], Set[int]]:
    """
    Validate that all dependencies are included when adding tests to a suite.
    Returns (is_valid, error_message, missing_test_ids)
    """
    all_required_tests = set(test_ids)

    # For each test, get all its dependencies
    for test_id in test_ids:
        dependencies = get_all_dependencies(db, test_id, include_auth=True)
        all_required_tests.update(dependencies)

    # Check which tests are already in the suite
    existing_test_ids = {
        test.id
        for test in db.query(TestCase).filter(TestCase.suite_id == suite_id).all()
    }

    # Find missing tests
    missing_tests = all_required_tests - existing_test_ids - set(test_ids)

    if missing_tests:
        # Get test names for error message
        missing_test_objs = (
            db.query(TestCase).filter(TestCase.id.in_(missing_tests)).all()
        )
        missing_names = [t.name for t in missing_test_objs]

        error_msg = f"Cannot add tests without their dependencies. Missing: {', '.join(missing_names)}"
        return False, error_msg, missing_tests

    return True, None, set()


def add_tests_to_suite_with_dependencies(
    db: Session, suite_id: int, test_ids: List[int], auto_add_dependencies: bool = False
) -> Tuple[bool, Optional[str], List[int]]:
    """
    Add tests to suite with dependency validation.
    If auto_add_dependencies is True, automatically add missing dependencies.
    Returns (success, error_message, added_test_ids)
    """
    # Validate dependencies
    is_valid, error_msg, missing_tests = validate_suite_dependencies(
        db, suite_id, test_ids
    )

    if not is_valid and not auto_add_dependencies:
        return False, error_msg, []

    # If auto-adding, include all dependencies
    tests_to_add = set(test_ids)
    if auto_add_dependencies:
        tests_to_add.update(missing_tests)

    # Add all tests
    added_tests = []
    for test_id in tests_to_add:
        # Check if test is already in a suite
        test = db.query(TestCase).filter(TestCase.id == test_id).first()
        if test and test.suite_id != suite_id:
            # Update test to belong to this suite
            test.suite_id = suite_id
            added_tests.append(test_id)

    db.commit()

    return True, None, added_tests


def remove_test_from_suite(
    suite_id: int, org_id: int, test_id: int, db: Session
) -> bool:
    """Remove a test from a suite."""
    logger.info(
        "Removing test from suite",
        category=LogCategory.TEST_EXECUTION,
        test_id=test_id,
        suite_id=suite_id,
    )

    # Verify suite belongs to the organization
    suite = get_suite(suite_id, org_id, db)
    if not suite:
        logger.warning(
            "Suite not found in organization",
            category=LogCategory.TEST_EXECUTION,
            suite_id=suite_id,
            org_id=org_id,
        )
        return False

    try:
        result: bool = crud.remove_test_from_suite(db, suite_id, org_id, test_id)
        return result
    except Exception as e:
        logger.warning(
            "Failed to remove test from suite",
            category=LogCategory.TEST_EXECUTION,
            error=str(e),
        )
        return False


def create_suite_schedule(
    suite_id: int, org_id: int, schedule_data: ScheduleCreate, db: Session
) -> Optional[Schedule]:
    """Create or update a schedule for a suite."""
    logger.info(
        "Creating schedule for suite",
        category=LogCategory.TEST_EXECUTION,
        suite_id=suite_id,
    )

    # Verify suite belongs to the organization
    suite = get_suite(suite_id, org_id, db)
    if not suite:
        logger.warning(
            "Suite not found in organization",
            category=LogCategory.TEST_EXECUTION,
            suite_id=suite_id,
            org_id=org_id,
        )
        return None

    try:
        return crud.create_or_update_schedule(db, suite_id, org_id, schedule_data)
    except Exception as e:
        logger.warning(
            "Failed to create schedule",
            category=LogCategory.TEST_EXECUTION,
            error=str(e),
        )
        raise


def delete_suite_schedule(suite_id: int, org_id: int, db: Session) -> bool:
    """Delete a schedule for a suite."""
    logger.info(
        "Deleting schedule for suite",
        category=LogCategory.TEST_EXECUTION,
        suite_id=suite_id,
    )

    # Verify suite belongs to the organization
    suite = get_suite(suite_id, org_id, db)
    if not suite:
        logger.warning(
            "Suite not found in organization",
            category=LogCategory.TEST_EXECUTION,
            suite_id=suite_id,
            org_id=org_id,
        )
        return False

    try:
        result: bool = crud.delete_schedule(db, suite_id, org_id)
        return result
    except Exception as e:
        logger.warning(
            "Failed to delete schedule",
            category=LogCategory.TEST_EXECUTION,
            error=str(e),
        )
        return False


def create_suite_run(
    suite_id: int,
    org_id: int,
    user_id: Optional[int],
    environment_id: Optional[int],
    db: Session,
) -> SuiteRun:
    """Create a suite run and all its individual test runs."""
    logger.info(
        "Creating suite run", category=LogCategory.TEST_EXECUTION, suite_id=suite_id
    )
    suite = get_suite_with_tests(suite_id, org_id, db)
    if not suite:
        logger.warning(
            "Suite not found in organization",
            category=LogCategory.TEST_EXECUTION,
            suite_id=suite_id,
            org_id=org_id,
        )
        raise ValueError(f"Suite {suite_id} not found in organization {org_id}")
    if not environment_id and suite.default_env_id:
        environment_id = suite.default_env_id
    run_create = SuiteRunCreate(
        suite_id=suite_id,
        trigger=RunTrigger.manual,
        status=RunStatus.queued,
        environment_id=environment_id,
        created_by_id=user_id,
    )
    try:
        return crud.create_suite_run(db, run_create)
    except Exception as e:
        logger.warning(
            "Failed to create suite run",
            category=LogCategory.TEST_EXECUTION,
            error=str(e),
        )
        raise


def get_suite_run(suite_run_id: str, db: Session) -> Optional[SuiteRun]:
    """Get a suite run by ID."""
    return crud.get_suite_run(db, suite_run_id)


def get_suite_run_with_runs(suite_run_id: str, db: Session) -> Optional[SuiteRun]:
    """Get a suite run with all its individual test runs."""
    return crud.get_suite_run_with_runs(db, suite_run_id)


class SuiteVariableService:
    """Service for managing suite-level variables."""

    def __init__(self, db: Session):
        self.db = db

    async def get_suite_variables(
        self, suite_id: int, organization_id: int
    ) -> Dict[str, Any]:
        """Get suite variables with usage information."""
        # Get suite
        suite = (
            self.db.query(Suite)
            .filter_by(id=suite_id, organization_id=organization_id)
            .first()
        )

        if not suite:
            raise HTTPException(404, "Suite not found")

        # Get organization variables (we'll implement this later)
        org_vars: Dict[str, Any] = {}  # TODO: Get from organization service

        # Get usage data (TODO: implement background analysis)
        usage: Dict[str, List[Any]] = {}

        return {"defined": suite.variables or {}, "inherited": org_vars, "usage": usage}

    async def create_suite_variable(
        self, suite_id: int, var_name: str, config: VariableConfig, organization_id: int
    ) -> None:
        """Create or update a suite variable."""
        # Validate variable name
        if not re.match(r"^[A-Z][A-Z0-9_]*$", var_name):
            raise HTTPException(
                400, "Variable names must be UPPERCASE_WITH_UNDERSCORES"
            )

        # Get suite
        suite = (
            self.db.query(Suite)
            .filter_by(id=suite_id, organization_id=organization_id)
            .first()
        )

        if not suite:
            raise HTTPException(404, "Suite not found")

        # Update variables
        if not suite.variables:
            suite.variables = {}

        suite.variables[var_name] = config.dict()
        self.db.commit()

        logger.info(
            "Created or updated suite variable",
            category=LogCategory.TEST_EXECUTION,
            var_name=var_name,
            suite_id=suite_id,
        )

    async def delete_suite_variable(
        self, suite_id: int, var_name: str, organization_id: int
    ) -> None:
        """Delete a suite variable."""
        # Get suite
        suite = (
            self.db.query(Suite)
            .filter_by(id=suite_id, organization_id=organization_id)
            .first()
        )

        if not suite:
            raise HTTPException(404, "Suite not found")

        if not suite.variables or var_name not in suite.variables:
            raise HTTPException(404, f"Variable {var_name} not found")

        # Delete variable
        del suite.variables[var_name]
        self.db.commit()

        logger.info(
            "Deleted suite variable",
            category=LogCategory.TEST_EXECUTION,
            var_name=var_name,
            suite_id=suite_id,
        )
