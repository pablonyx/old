from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple, cast

import yaml
from sqlalchemy import desc, func, or_
from sqlalchemy import text as sa_text
from sqlalchemy.orm import Session, selectinload

from backend.app.features.files.models import FileLibrary, FileReference
from backend.app.features.organizations.models import Organization
from backend.app.features.runs.models import Run, RunStatus
from backend.app.features.suites.models import Suite
from backend.app.features.tests.models import (
    BaseUrl,
    Step,
    StepType,
    TestCase,
    TestVersion,
    test_dependencies,
)
from backend.app.features.tests.schemas import (
    BaseUrlCreate,
    BaseUrlRead,
    BaseUrlUpdate,
    FileRead,
    RunStatusEnum,
    StepCreate,
    SuiteInfo,
    TestCaseCreate,
    TestCaseUpdate,
    TestListItem,
    TestVersionCreate,
)
from backend.app.features.tests.service import (
    validate_auth_module_compatibility,
    validate_no_circular_dependencies,
)

# ────────────────────────────────────────────────────────────────────────────
#  File-Test Association CRUD operations
# ────────────────────────────────────────────────────────────────────────────


def associate_files_with_test(
    db: Session, test_id: int, file_ids: List[str], org_id: int
) -> bool:
    """Associate files with a test case."""
    # Verify test exists and belongs to org
    test_case = (
        db.query(TestCase)
        .filter(TestCase.id == test_id, TestCase.organization_id == org_id)
        .first()
    )
    if not test_case:
        return False

    # Verify all files exist and belong to org
    from uuid import UUID

    uuid_file_ids = [UUID(fid) for fid in file_ids]
    files = (
        db.query(FileLibrary)
        .filter(
            FileLibrary.id.in_(uuid_file_ids), FileLibrary.organization_id == org_id
        )
        .all()
    )
    if len(files) != len(file_ids):
        return False

    # Clear existing file references for this test
    db.query(FileReference).filter(FileReference.test_id == test_id).delete()

    # Add new file references
    if file_ids:
        import uuid

        for file_id in uuid_file_ids:
            file_ref = FileReference(
                file_id=file_id,
                test_id=test_id,
                step_id=uuid.uuid4(),  # Use a placeholder step_id for test-level associations
            )
            db.add(file_ref)

    db.commit()
    return True


def get_test_files(db: Session, test_id: int, org_id: int) -> List[FileLibrary]:
    """Get all files associated with a test case."""
    files: List[FileLibrary] = (
        db.query(FileLibrary)
        .join(FileReference)
        .join(TestCase)
        .filter(
            FileReference.test_id == test_id,
            TestCase.organization_id == org_id,
        )
        .all()
    )
    return files


def remove_file_from_test(db: Session, test_id: int, file_id: str, org_id: int) -> bool:
    """Remove a file association from a test case."""
    # Verify test exists and belongs to org
    test_case = (
        db.query(TestCase)
        .filter(TestCase.id == test_id, TestCase.organization_id == org_id)
        .first()
    )
    if not test_case:
        return False

    # Remove the file reference
    from uuid import UUID

    result: int = (
        db.query(FileReference)
        .filter(
            FileReference.test_id == test_id,
            FileReference.file_id == UUID(file_id),
        )
        .delete()
    )

    db.commit()
    return result > 0


# ────────────────────────────────────────────────────────────────────────────
#  Base URL CRUD operations
# ────────────────────────────────────────────────────────────────────────────


def get_base_urls(db: Session, org_id: int) -> List[BaseUrl]:
    """Get all base URLs for an organization."""
    base_urls: List[BaseUrl] = (
        db.query(BaseUrl).filter(BaseUrl.organization_id == org_id).all()
    )
    return base_urls


def get_base_url(db: Session, org_id: int, base_url_id: int) -> Optional[BaseUrl]:
    """Get a specific base URL by ID within an organization."""
    return (
        db.query(BaseUrl)
        .filter(BaseUrl.organization_id == org_id, BaseUrl.id == base_url_id)
        .first()
    )


def get_base_url_from_test(
    db: Session, org_id: int, test_slug: str
) -> Optional[BaseUrl]:
    """Get a specific base URL by test slug within an organization."""
    return (
        db.query(BaseUrl)
        .join(Suite, BaseUrl.id == Suite.base_url_id)
        .join(TestCase, TestCase.suite_id == Suite.id)
        .filter(BaseUrl.organization_id == org_id, TestCase.slug == test_slug)
        .first()
    )


def create_base_url(db: Session, org_id: int, data: BaseUrlCreate) -> BaseUrl:
    """Create a new base URL."""
    # Check if organization exists
    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        raise ValueError(f"Organization with ID {org_id} not found")

    # Check if URL is already used in this organization
    existing = (
        db.query(BaseUrl)
        .filter(BaseUrl.organization_id == org_id, BaseUrl.url == data.url)
        .first()
    )
    if existing:
        raise ValueError(f"Base URL '{data.url}' already exists")

    base_url = BaseUrl(
        organization_id=org_id,
        url=data.url,
    )

    db.add(base_url)
    db.commit()
    db.refresh(base_url)
    return base_url


def update_base_url(
    db: Session, org_id: int, base_url_id: int, data: BaseUrlUpdate
) -> Optional[BaseUrl]:
    """Update a base URL."""
    base_url = get_base_url(db, org_id, base_url_id)
    if not base_url:
        return None

    # Check URL uniqueness if URL is being updated
    if data.url is not None and data.url != base_url.url:
        existing = (
            db.query(BaseUrl)
            .filter(
                BaseUrl.organization_id == org_id,
                BaseUrl.url == data.url,
                BaseUrl.id != base_url_id,
            )
            .first()
        )
        if existing:
            raise ValueError(f"Base URL '{data.url}' already exists")

    # Update URL if provided
    if data.url is not None:
        base_url.url = data.url

    db.commit()
    db.refresh(base_url)
    return base_url


def delete_base_url(db: Session, org_id: int, base_url_id: int) -> bool:
    """Delete a base URL if it's not being used by any tests."""
    base_url = get_base_url(db, org_id, base_url_id)
    if not base_url:
        return False

    # Check if any suites are using this base URL
    suites_using_url = db.query(Suite).filter(Suite.base_url_id == base_url_id).count()
    if suites_using_url > 0:
        raise ValueError(
            f"Cannot delete base URL '{base_url.url}' because it's being used by {suites_using_url} suite(s)"
        )

    db.delete(base_url)
    db.commit()
    return True


def get_tests_with_latest_info(
    db: Session,
    org_id: int,
    skip: int = 0,
    limit: int = 100,
    tag: Optional[str] = None,
    search: Optional[str] = None,
    base_url_filter: Optional[int] = None,
    is_step_module: Optional[bool] = None,
    suite_id: Optional[int] = None,
) -> List[TestListItem]:
    """
    Get all tests with their latest version info and run status for the test list page.

    This joins the TestCase table with the latest TestVersion for each test,
    and the latest Run for each test to get status information.
    """
    # Base query for test cases in the organization with suite, base_url and file_references relationships
    query = (
        db.query(TestCase)
        .options(
            selectinload(TestCase.suite).selectinload(Suite.base_url),
            selectinload(TestCase.file_references).selectinload(FileReference.file),
            selectinload(TestCase.suite),
        )
        .filter(TestCase.organization_id == org_id)
    )

    # Apply suite filter if provided
    if suite_id is not None:
        query = query.filter(TestCase.suite_id == suite_id)

    # Apply base URL filter if provided (now through suite)
    if base_url_filter is not None:
        query = query.join(Suite).filter(Suite.base_url_id == base_url_filter)

    # Apply step module filter if provided
    if is_step_module is not None:
        query = query.filter(TestCase.is_step_module == is_step_module)

    # Apply tag filter if provided
    if tag:
        query = query.filter(TestCase.default_tags.contains([tag]))

    # Apply search filter if provided
    if search:
        search_pattern = f"%{search}%"
        # Create a subquery to find test cases that have steps matching the search
        matching_steps = (
            db.query(Step.version_id)
            .join(TestVersion, TestVersion.id == Step.version_id)
            .join(TestCase, TestCase.id == TestVersion.test_id)
            .filter(
                sa_text(
                    "to_tsvector('english', steps.description) @@ plainto_tsquery('english', :search)"
                )
            )
            .params(search=search)
            .subquery()
        )

        # Find test cases that either match directly or have matching steps
        query = query.filter(
            or_(
                TestCase.name.ilike(search_pattern),
                TestCase.description.ilike(search_pattern),
                TestCase.slug.ilike(search_pattern),
                TestCase.id.in_(
                    db.query(TestVersion.test_id).filter(
                        TestVersion.id.in_(matching_steps)
                    )
                ),
            )
        )

    # Get all matching test cases with pagination
    test_cases: List[TestCase] = (
        query.order_by(desc(TestCase.created_at)).offset(skip).limit(limit).all()
    )

    # For each test case, get the latest version and run info
    result: List[TestListItem] = []
    for test in test_cases:
        # Get latest version
        latest_version = (
            db.query(TestVersion)
            .filter(TestVersion.test_id == test.id)
            .order_by(desc(TestVersion.created_at))
            .first()
        )

        updated_at = latest_version.created_at if latest_version else None

        # Get latest run
        latest_run = (
            db.query(Run)
            .filter(
                Run.test_version_id.in_(
                    db.query(TestVersion.id).filter(TestVersion.test_id == test.id)
                )
            )
            .order_by(desc(Run.created_at))
            .first()
        )

        # Get run count for this test
        run_count = (
            db.query(func.count())
            .select_from(Run)
            .filter(
                Run.test_version_id.in_(
                    db.query(TestVersion.id).filter(TestVersion.test_id == test.id)
                )
            )
            .scalar()
            or 0
        )

        # Get success rate from last 10 runs
        recent_runs = (
            db.query(Run)
            .filter(
                Run.test_version_id.in_(
                    db.query(TestVersion.id).filter(TestVersion.test_id == test.id)
                )
            )
            .order_by(desc(Run.created_at))
            .limit(10)
            .all()
        )

        success_rate = None
        if recent_runs:
            successful_runs = sum(
                1 for run in recent_runs if run.status == RunStatus.completed
            )
            success_rate = f"{int((successful_runs / len(recent_runs)) * 100)}%"

        # Determine status based on latest run
        status = RunStatusEnum.NOT_RUN
        if latest_run:
            if latest_run.status == RunStatus.completed:
                # Check if flaky based on recent runs
                if recent_runs and len(recent_runs) >= 3:
                    failures = sum(
                        1 for run in recent_runs if run.status != RunStatus.completed
                    )
                    if failures > 0 and failures < len(recent_runs) / 2:
                        status = RunStatusEnum.FLAKY
                    else:
                        status = RunStatusEnum.SUCCESS
                else:
                    status = RunStatusEnum.SUCCESS
            elif (
                latest_run.status == RunStatus.failed
                or latest_run.status == RunStatus.aborted
            ):
                status = RunStatusEnum.FAILED

        # Calculate duration if available
        duration = None
        if latest_run and latest_run.started_at and latest_run.ended_at:
            duration_seconds = (
                latest_run.ended_at - latest_run.started_at
            ).total_seconds()
            minutes = int(duration_seconds // 60)
            seconds = int(duration_seconds % 60)
            duration = f"{minutes}m {seconds}s"

        # Get creator name if available
        creator_name = None
        if test.created_by:
            # This would ideally use a join to get the user name
            # For now, just use a placeholder
            creator_name = "User"  # placeholder

        # Convert files to FileRead objects
        files = [
            FileRead(
                id=str(ref.file.id) if ref.file and hasattr(ref.file, "id") else "",
                file_name=getattr(ref.file, "file_name", "unknown")
                if ref.file
                else "unknown",
                content_type=getattr(ref.file, "content_type", "") if ref.file else "",
                size_bytes=getattr(ref.file, "size_bytes", 0) if ref.file else 0,
                created_at=getattr(ref.file, "created_at", datetime.now())
                if ref.file
                else datetime.now(),
                organization_id=getattr(ref.file, "organization_id", org_id)
                if ref.file
                else org_id,
            )
            for ref in test.file_references
            if ref
            and ref.file
            and hasattr(ref.file, "id")  # Only include if file has required data
        ]

        # Get suite info from direct relationship
        suite_info = None
        if test.suite:
            suite_info = SuiteInfo(
                id=test.suite.id,
                name=test.suite.name,
                description=test.suite.description,
            )
        dependency_ids = [
            dependency.id for dependency in test.dependencies if dependency is not None
        ]

        # Calculate scenario count
        scenario_count = 0
        if test.scenario_table_data:
            scenario_count = len(
                [s for s in test.scenario_table_data if s.get("enabled", True)]
            )

        # Create TestListItem
        test_item = TestListItem(
            id=str(test.id),
            name=str(test.name),
            description=str(test.description) if test.description is not None else None,
            business_logic_description=str(test.business_logic_description)
            if test.business_logic_description is not None
            else None,
            created_at=cast(datetime, test.created_at),
            updated_at=cast(Optional[datetime], updated_at),
            tags=list(test.default_tags) if test.default_tags else [],
            status=status,
            last_run_id=str(latest_run.id) if latest_run else None,
            last_run_at=cast(Optional[datetime], latest_run.created_at)
            if latest_run
            else None,
            duration=duration,
            successRate=success_rate,
            created_by=creator_name,
            slug=test.slug,
            runCount=run_count,
            base_url=BaseUrlRead(
                id=test.suite.base_url.id,
                organization_id=test.suite.base_url.organization_id,
                url=test.suite.base_url.url,
                created_at=test.suite.base_url.created_at,
            )
            if test.suite and test.suite.base_url
            else None,
            files=files,
            suite=suite_info,
            is_auth_module=test.is_auth_module,
            is_step_module=test.is_step_module,
            is_setup_module=test.is_setup_module,
            is_teardown_module=test.is_teardown_module,
            dependency_ids=dependency_ids,
            is_dev_branch_test=test.is_dev_branch_test,
            first_saved_at=test.first_saved_at,
            has_draft=False,  # Will be populated by the endpoint
            expected_redirect_url=test.expected_redirect_url,
            login_start_url=test.login_start_url,
            scenario_table_enabled=test.scenario_table_enabled,
            scenario_count=scenario_count,
            execution_mode=test.execution_mode,
        )
        result.append(test_item)

    return result


def get_test_by_id(db: Session, test_id: int) -> Optional[TestCase]:
    """Get a test case by ID."""
    return db.query(TestCase).filter(TestCase.id == test_id).first()


def get_test_case(db: Session, test_id: int) -> Optional[TestCase]:
    """Get a test case by ID."""
    return (
        db.query(TestCase)
        .options(
            selectinload(TestCase.file_references).selectinload(FileReference.file)
        )
        .filter(TestCase.id == test_id)
        .first()
    )


def get_test_case_by_slug(db: Session, org_id: int, slug: str) -> Optional[TestCase]:
    """Get a test case by slug within an organization."""
    return (
        db.query(TestCase)
        .options(
            selectinload(TestCase.file_references).selectinload(FileReference.file),
            selectinload(TestCase.suite).selectinload(Suite.base_url),
        )
        .filter(TestCase.organization_id == org_id, TestCase.slug == slug)
        .first()
    )


def get_test_case_by_id(db: Session, org_id: int, id: int) -> Optional[TestCase]:
    """Get a test case by slug within an organization."""
    return (
        db.query(TestCase)
        .options(
            selectinload(TestCase.file_references).selectinload(FileReference.file),
            selectinload(TestCase.suite).selectinload(Suite.base_url),
        )
        .filter(TestCase.organization_id == org_id, TestCase.id == id)
        .first()
    )


def get_test_cases(
    db: Session,
    org_id: int,
    skip: int = 0,
    limit: int = 100,
    is_step_module: Optional[bool] = None,
) -> List[TestCase]:
    """Get all test cases for an organization with pagination."""
    query = (
        db.query(TestCase)
        .options(
            selectinload(TestCase.file_references).selectinload(FileReference.file)
        )
        .filter(TestCase.organization_id == org_id)
    )

    # Filter by is_step_module if specified
    if is_step_module is not None:
        query = query.filter(TestCase.is_step_module == is_step_module)

    test_cases: List[TestCase] = query.offset(skip).limit(limit).all()
    return test_cases


def create_test_case(
    db: Session, org_id: int, user_id: int, data: TestCaseCreate
) -> TestCase:
    """Create a new test case."""
    # Check if organization exists
    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        raise ValueError(f"Organization with ID {org_id} not found")

    # Check if slug is already used
    existing = get_test_case_by_slug(db, org_id, data.slug)
    if existing:
        raise ValueError(f"Test with slug '{data.slug}' already exists")

    # Verify files exist and belong to org
    if data.file_ids:
        from uuid import UUID

        uuid_file_ids = [UUID(fid) for fid in data.file_ids]
        files = (
            db.query(FileLibrary)
            .filter(
                FileLibrary.id.in_(uuid_file_ids), FileLibrary.organization_id == org_id
            )
            .all()
        )
        if len(files) != len(data.file_ids):
            raise ValueError(
                "One or more specified files do not exist or do not belong to this organization"
            )

    # Validate setup/teardown module flags
    if data.is_setup_module and data.is_teardown_module:
        raise ValueError("A test cannot be both a setup and teardown module")

    # Create test case
    test_case = TestCase(
        organization_id=org_id,
        slug=data.slug,
        name=data.name,
        description=data.description,
        business_logic_description=data.business_logic_description,
        default_tags=data.default_tags or [],
        suite_id=data.suite_id,  # Now required
        auth_module_id=data.auth_module_id,
        is_step_module=data.is_step_module,
        step_module_params=data.step_module_params,
        is_setup_module=data.is_setup_module,
        is_teardown_module=data.is_teardown_module,
        created_by=user_id,
    )

    db.add(test_case)
    db.flush()  # Get the test_case.id

    # Associate files if provided
    if data.file_ids:
        associate_files_with_test(db, test_case.id, data.file_ids, org_id)

    # After checking auth_module_id is not None
    if data.auth_module_id is not None:
        if data.auth_module_id:  # Non-zero ID
            auth_module = get_test_case_by_id(db, org_id, data.auth_module_id)
            if not auth_module:
                raise ValueError(f"Auth module with ID {data.auth_module_id} not found")
            # Check if auth module belongs to a suite with the same base URL
            if auth_module.suite_id != test_case.suite_id:
                # Different suites - check if they have the same base URL
                auth_suite = (
                    db.query(Suite).filter(Suite.id == auth_module.suite_id).first()
                )
                test_suite = (
                    db.query(Suite).filter(Suite.id == test_case.suite_id).first()
                )
                if (
                    auth_suite
                    and test_suite
                    and auth_suite.base_url_id != test_suite.base_url_id
                ):
                    raise ValueError(
                        "Auth module must belong to a suite with the same base URL as the test case's suite"
                    )

    db.commit()
    db.refresh(test_case)
    return test_case


def update_test_case(
    db: Session, test_id: int, org_id: int, data: TestCaseUpdate
) -> Optional[TestCase]:
    """Update a test case."""
    test_case = (
        db.query(TestCase)
        .options(
            selectinload(TestCase.file_references).selectinload(FileReference.file),
            selectinload(TestCase.suite).selectinload(Suite.base_url),
            selectinload(TestCase.auth_module),
        )
        .filter(TestCase.id == test_id, TestCase.organization_id == org_id)
        .first()
    )

    if not test_case:
        return None

    # Update fields if provided

    if data.name is not None:
        test_case.name = data.name

    test_case.description = data.description

    if data.business_logic_description is not None:
        test_case.business_logic_description = data.business_logic_description
    if data.default_tags is not None:
        test_case.default_tags = data.default_tags
    if data.suite_id is not None:
        test_case.suite_id = data.suite_id
    if data.auth_module_id is not None:
        test_case.auth_module_id = data.auth_module_id
    if data.is_auth_module is not None:
        test_case.is_auth_module = data.is_auth_module
    if data.is_step_module is not None:
        test_case.is_step_module = data.is_step_module
    if data.step_module_params is not None:
        test_case.step_module_params = data.step_module_params
    if data.is_setup_module is not None:
        test_case.is_setup_module = data.is_setup_module
    if data.is_teardown_module is not None:
        test_case.is_teardown_module = data.is_teardown_module

    # Validate setup/teardown module flags after all updates
    if test_case.is_setup_module and test_case.is_teardown_module:
        raise ValueError("A test cannot be both a setup and teardown module")

    if data.execution_mode is not None:
        test_case.execution_mode = data.execution_mode

    if data.expected_redirect_url is not None:
        test_case.expected_redirect_url = data.expected_redirect_url
    if data.login_start_url is not None:
        test_case.login_start_url = data.login_start_url
    if data.dependency_ids is not None:
        """Update dependency list with validation to avoid self-links and cycles."""

        # Self-dependency guard (enforces DB constraint at application level)
        if test_id in data.dependency_ids:
            raise ValueError("A test cannot depend on itself")

        # Run compatibility + circular validation helpers used elsewhere
        valid, error = validate_auth_module_compatibility(
            db, test_case, data.dependency_ids
        )
        if not valid:
            raise ValueError(error)

        valid, error = validate_no_circular_dependencies(
            db, test_id, data.dependency_ids
        )
        if not valid:
            raise ValueError(error)

        # Clear existing dependencies
        db.execute(
            test_dependencies.delete().where(test_dependencies.c.test_id == test_id)
        )

        # Insert new dependencies
        for dep_id in data.dependency_ids:
            db.execute(
                test_dependencies.insert().values(test_id=test_id, dependency_id=dep_id)
            )

    # Update file associations if provided
    if data.file_ids is not None:
        # Verify files exist and belong to org
        if data.file_ids:
            from uuid import UUID

            uuid_file_ids = [UUID(fid) for fid in data.file_ids]
            files = (
                db.query(FileLibrary)
                .filter(
                    FileLibrary.id.in_(uuid_file_ids),
                    FileLibrary.organization_id == org_id,
                )
                .all()
            )
            if len(files) != len(data.file_ids):
                raise ValueError(
                    "One or more specified files do not exist or do not belong to this organization"
                )

        associate_files_with_test(db, test_id, data.file_ids, org_id)

    db.commit()
    db.refresh(test_case)

    # Re-fetch with all relationships loaded for the response
    test_case = (
        db.query(TestCase)
        .options(
            selectinload(TestCase.file_references).selectinload(FileReference.file),
            selectinload(TestCase.suite).selectinload(Suite.base_url),
            selectinload(TestCase.auth_module),
        )
        .filter(TestCase.id == test_id)
        .first()
    )

    return test_case


def delete_test_case(db: Session, test_id: int, org_id: int) -> bool:
    """Delete a test case."""
    test_case = (
        db.query(TestCase)
        .filter(TestCase.id == test_id, TestCase.organization_id == org_id)
        .first()
    )
    if not test_case:
        return False
    db.delete(test_case)
    db.commit()
    return True


def update_or_create_single_version(
    db: Session, test_id: int, org_id: int, user_id: int, data: TestVersionCreate
) -> TestVersion:
    """Update existing version or create the single version for a test."""
    # Always work with version_int=1 on main branch
    existing = (
        db.query(TestVersion)
        .filter(
            TestVersion.test_id == test_id,
            TestVersion.branch == "main",
            TestVersion.version_int == 1,
        )
        .first()
    )

    if existing:
        # Update existing version
        existing.yaml_blob = data.yaml_blob
        existing.author_id = user_id

        # Delete old steps
        db.query(Step).filter(Step.version_id == existing.id).delete()

        # Add new steps
        for _i, step_data in enumerate(data.steps):
            # Make a defensive copy of the payload to avoid modifying the original
            payload = step_data.payload.copy() if step_data.payload else {}

            # Fix for schema mismatch - ensure payload has both command and playwright fields if needed
            if "schema" in payload and payload.get("schema") == "1.0.0":
                # Ensure the playwright field exists (may be called command in some cases)
                if "command" in payload and "playwright" not in payload:
                    # Copy command to playwright
                    payload["playwright"] = payload["command"]
                elif "playwright" in payload and "command" not in payload:
                    # Copy playwright to command for backward compatibility
                    payload["command"] = payload["playwright"]

            # Create step record
            step = Step(
                version_id=existing.id,
                order=step_data.order,  # Use the order field from step_data
                type=step_data.type,
                payload=payload,
            )
            db.add(step)

        db.commit()
        db.refresh(existing)
        return existing
    else:
        # Create first version using existing logic
        return create_test_version(db, test_id, org_id, user_id, data)


def get_latest_test_version(
    db: Session,
    test_id: int,
    branch: Optional[str] = None,
) -> Optional[TestVersion]:
    """
    Return the single version for the test (always version_int=1 on main).
    Branch parameter is kept for compatibility but ignored.
    """

    # First check what versions exist for this test
    db.query(TestVersion).filter(TestVersion.test_id == test_id).all()

    # Now get the specific version we're looking for
    version = (
        db.query(TestVersion)
        .filter(
            TestVersion.test_id == test_id,
            TestVersion.branch == "main",
            TestVersion.version_int == 1,
        )
        .first()
    )

    return version


def get_test_version(db: Session, version_id: int) -> Optional[TestVersion]:
    """Get a specific test version by ID."""
    return db.query(TestVersion).filter(TestVersion.id == version_id).first()


def create_test_version(
    db: Session, test_id: int, org_id: int, user_id: int, data: TestVersionCreate
) -> TestVersion:
    """Create a new test version with steps."""
    # Check if test exists
    test_case = get_test_case(db, test_id)
    if not test_case or test_case.organization_id != org_id:
        raise ValueError(
            f"Test case with ID {test_id} not found in organization {org_id}"
        )

    # Create test version
    test_version = TestVersion(
        test_id=test_id,
        organization_id=org_id,
        branch=data.branch,
        yaml_blob=data.yaml_blob,
        author_id=user_id,
    )

    db.add(test_version)
    db.flush()  # Flush to get the new ID but don't commit yet

    # Create steps
    for _i, step_data in enumerate(data.steps):
        # Make a defensive copy of the payload to avoid modifying the original
        payload = step_data.payload.copy() if step_data.payload else {}

        # Fix for schema mismatch - ensure payload has both command and playwright fields if needed
        if "schema" in payload and payload.get("schema") == "1.0.0":
            # Ensure the playwright field exists (may be called command in some cases)
            if "command" in payload and "playwright" not in payload:
                # Copy command to playwright
                payload["playwright"] = payload["command"]
            elif "playwright" in payload and "command" not in payload:
                # Copy playwright to command for backward compatibility
                payload["command"] = payload["playwright"]

        # Create step record
        step = Step(
            version_id=test_version.id,
            order=step_data.order,  # Use the order field from step_data
            type=step_data.type,
            payload=payload,
        )
        db.add(step)

    db.commit()
    db.refresh(test_version)
    return test_version


def get_steps(db: Session, version_id: int) -> List[Step]:
    """Get all steps for a test version."""
    steps: List[Step] = (
        db.query(Step).filter(Step.version_id == version_id).order_by(Step.order).all()
    )
    return steps


def yaml_to_version_create(
    yaml_content: str,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """Convert YAML content to a TestVersionCreate schema with steps.
    Returns a tuple of (version_data, steps_data)
    """
    try:
        parsed = yaml.safe_load(yaml_content)

        # Extract steps from YAML
        steps = []
        yaml_steps = parsed.get("steps", [])

        for i, step_data in enumerate(yaml_steps):
            step_type = step_data.get("type", "").upper()
            # Validate step type
            try:
                step_type_enum = StepType[step_type]
            except KeyError as e:
                raise ValueError(f"Invalid step type: {step_type}") from e

            steps.append({"order": i, "type": step_type_enum, "payload": step_data})

        # Create version data
        version_data = {
            "yaml_blob": yaml_content,
            "branch": parsed.get("branch", "main"),
        }

        return version_data, steps
    except yaml.YAMLError as e:
        raise ValueError(f"Invalid YAML format: {str(e)}") from e


def get_test_by_slug_with_latest_version(
    db: Session,
    org_id: int,
    slug: str,
    branch: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Get a test case by slug with its latest version on a branch."""
    test_case = get_test_case_by_slug(db, org_id, slug)

    if not test_case:
        return None

    # Get the latest version
    latest_version = get_latest_test_version(db, int(test_case.id), branch)

    if not latest_version:
        return {"test": test_case, "version": None, "steps": []}

    # Get steps
    steps = get_steps(db, int(latest_version.id))
    return {"test": test_case, "version": latest_version, "steps": steps}


def get_test_with_saved_steps(
    db: Session, org_id: int, slug: str
) -> Optional[Dict[str, Any]]:
    """Get a test case with its saved steps (hides version concept)."""
    # Internally uses version but presents a simplified interface
    return get_test_by_slug_with_latest_version(db, org_id, slug, "main")


def get_saved_steps(db: Session, test_id: int) -> List[Step]:
    """Get saved steps for a test (from its single version)."""
    version = get_latest_test_version(db, test_id, "main")
    if version:
        return get_steps(db, version.id)
    return []


def save_test_steps(
    db: Session, test_id: int, org_id: int, user_id: int, data: TestVersionCreate
) -> bool:
    """Save test steps (internally uses version but hides the concept)."""
    try:
        update_or_create_single_version(db, test_id, org_id, user_id, data)
        return True
    except Exception:
        return False


def create_test_with_dependencies(
    db: Session, test_data: TestCaseCreate, org_id: int
) -> TestCase:
    """Create test with dependency validation."""
    # Validate auth module selection
    if test_data.is_auth_module and test_data.dependency_ids:
        raise ValueError("Auth modules cannot have dependencies")

    if test_data.auth_module_id:
        # First check if the test case exists at all
        test_exists = (
            db.query(TestCase)
            .filter(
                TestCase.id == test_data.auth_module_id,
                TestCase.organization_id == org_id,
            )
            .first()
        )

        if not test_exists:
            raise ValueError(
                f"Test case with ID {test_data.auth_module_id} not found in organization {org_id}"
            )

        # Now check if it's marked as an auth module
        if not test_exists.is_auth_module:
            raise ValueError(
                f"Test case with ID {test_data.auth_module_id} exists but is not marked as an auth module"
            )

        # Query should have found it, use the existing test
        auth_module = test_exists

        # Validate that auth module and test belong to suites with same base URL
        if auth_module.suite_id != test_data.suite_id:
            # Different suites - check if they have the same base URL
            auth_suite = (
                db.query(Suite).filter(Suite.id == auth_module.suite_id).first()
            )
            test_suite = db.query(Suite).filter(Suite.id == test_data.suite_id).first()
            if (
                auth_suite
                and test_suite
                and auth_suite.base_url_id != test_suite.base_url_id
            ):
                raise ValueError(
                    f"Auth module belongs to suite '{auth_suite.name}' with different base URL than target suite '{test_suite.name}'. "
                    f"Auth module and test case must use the same base URL."
                )

    # Validate setup/teardown module flags
    if test_data.is_setup_module and test_data.is_teardown_module:
        raise ValueError("A test cannot be both a setup and teardown module")

    # Create test
    test = TestCase(
        organization_id=org_id,
        name=test_data.name,
        slug=test_data.slug,
        description=test_data.description,
        business_logic_description=test_data.business_logic_description,
        suite_id=test_data.suite_id,
        auth_module_id=test_data.auth_module_id,
        expected_redirect_url=test_data.expected_redirect_url,
        is_auth_module=test_data.is_auth_module,
        is_step_module=test_data.is_step_module,
        step_module_params=test_data.step_module_params,
        is_setup_module=test_data.is_setup_module,
        is_teardown_module=test_data.is_teardown_module,
        is_dev_branch_test=test_data.is_dev_branch_test,
        default_tags=test_data.default_tags,
        execution_mode=test_data.execution_mode,
    )
    db.add(test)
    db.flush()  # Get the ID without committing

    # Add dependencies if provided
    if test_data.dependency_ids:
        # Validate dependencies
        valid, error = validate_auth_module_compatibility(
            db, test, test_data.dependency_ids
        )
        if not valid:
            db.rollback()
            raise ValueError(error)

        valid, error = validate_no_circular_dependencies(
            db, test.id, test_data.dependency_ids
        )
        if not valid:
            db.rollback()
            raise ValueError(error)

        # Add dependency relationships
        for dep_id in test_data.dependency_ids:
            db.execute(
                test_dependencies.insert().values(test_id=test.id, dependency_id=dep_id)
            )

    # Handle file associations
    if test_data.file_ids:
        import uuid
        from uuid import UUID

        for file_id in test_data.file_ids:
            db.add(
                FileReference(
                    test_id=test.id,
                    file_id=UUID(file_id),
                    step_id=uuid.uuid4(),  # Use a placeholder step_id for test-level associations
                )
            )

    db.commit()

    # Re-fetch with all relationships loaded for the response
    test = (
        db.query(TestCase)
        .options(
            selectinload(TestCase.file_references).selectinload(FileReference.file),
            selectinload(TestCase.suite).selectinload(Suite.base_url),
            selectinload(TestCase.auth_module),
        )
        .filter(TestCase.id == test.id)
        .first()
    )

    return test


def update_test_dependencies(
    db: Session, test_id: int, dependency_ids: List[int], org_id: int
) -> TestCase:
    """Update test dependencies with validation."""
    test = (
        db.query(TestCase)
        .filter(TestCase.id == test_id, TestCase.organization_id == org_id)
        .first()
    )

    if not test:
        raise ValueError("Test not found")

    # Validate
    valid, error = validate_auth_module_compatibility(db, test, dependency_ids)
    if not valid:
        raise ValueError(error)

    valid, error = validate_no_circular_dependencies(db, test_id, dependency_ids)
    if not valid:
        raise ValueError(error)

    # Clear existing dependencies
    db.execute(test_dependencies.delete().where(test_dependencies.c.test_id == test_id))

    # Add new dependencies
    for dep_id in dependency_ids:
        db.execute(
            test_dependencies.insert().values(test_id=test_id, dependency_id=dep_id)
        )

    db.commit()

    # Re-fetch with all relationships loaded for the response
    test = (
        db.query(TestCase)
        .options(
            selectinload(TestCase.file_references).selectinload(FileReference.file),
            selectinload(TestCase.suite).selectinload(Suite.base_url),
            selectinload(TestCase.auth_module),
        )
        .filter(TestCase.id == test_id)
        .first()
    )

    return test


# ────────────────────────────────────────────────────────────────────────────
#  Scenario Table Helper Functions
# ────────────────────────────────────────────────────────────────────────────


def get_all_scenarios_for_test(db: Session, test: TestCase) -> List[Dict[str, Any]]:
    """
    Get all enabled scenarios for a test from both embedded and linked tables.
    Returns list of scenario dictionaries with standardized format.
    """
    import logging

    logger = logging.getLogger(__name__)
    from sqlalchemy.orm import joinedload

    from backend.app.features.scenario_tables.models import TestScenarioTableLink

    all_scenarios = []
    logger.info(
        f"[SCENARIO DEBUG] Getting all scenarios for test {test.id} ({test.name})"
    )

    # 1. Add embedded scenarios
    if test.scenario_table_enabled and test.scenario_table_data:
        logger.info("[SCENARIO DEBUG] Test has embedded scenarios enabled")
        logger.info(
            f"[SCENARIO DEBUG] Embedded scenario data: {test.scenario_table_data}"
        )
        embedded_enabled_count = 0
        for idx, scenario in enumerate(test.scenario_table_data):
            is_enabled = scenario.get("enabled", True)
            logger.info(
                f"[SCENARIO DEBUG] Embedded scenario {idx}: enabled={is_enabled}, name={scenario.get('name', 'unnamed')}"
            )
            if is_enabled:
                embedded_enabled_count += 1
                all_scenarios.append(
                    {
                        "index": idx,
                        "name": scenario.get("name", f"Embedded Scenario {idx + 1}"),
                        "data": scenario.get("data", {}),
                        "source": "embedded",
                        "table_id": None,
                        "table_name": "Embedded",
                    }
                )
        logger.info(
            f"[SCENARIO DEBUG] Added {embedded_enabled_count} enabled embedded scenarios"
        )
    else:
        logger.info(
            f"[SCENARIO DEBUG] No embedded scenarios (enabled={test.scenario_table_enabled}, has_data={bool(test.scenario_table_data)})"
        )

    # 2. Add linked organizational scenarios
    # First check ALL links
    all_links_check = (
        db.query(TestScenarioTableLink)
        .filter(TestScenarioTableLink.test_id == test.id)
        .all()
    )
    logger.info(
        f"[SCENARIO DEBUG] Total links for test (before filtering): {len(all_links_check)}"
    )

    links = (
        db.query(TestScenarioTableLink)
        .options(joinedload(TestScenarioTableLink.scenario_table))
        .filter(
            TestScenarioTableLink.test_id == test.id,
            TestScenarioTableLink.enabled == True,  # noqa: E712
        )
        .all()
    )

    logger.info(f"[SCENARIO DEBUG] Found {len(links)} enabled linked scenario tables")

    for link in links:
        logger.info(
            f"[SCENARIO DEBUG] Processing linked table: {link.scenario_table.name if link.scenario_table else 'unnamed'} (id={link.scenario_table_id})"
        )
        if link.scenario_table and link.scenario_table.scenarios:
            table_scenarios = link.scenario_table.scenarios or []
            logger.info(
                f"[SCENARIO DEBUG] Table has {len(table_scenarios)} total scenarios"
            )
            table_enabled_count = 0
            for idx, scenario in enumerate(table_scenarios):
                is_enabled = scenario.get("enabled", True)
                logger.info(
                    f"[SCENARIO DEBUG] Linked scenario {idx}: enabled={is_enabled}, name={scenario.get('name', 'unnamed')}"
                )
                if is_enabled:
                    table_enabled_count += 1
                    all_scenarios.append(
                        {
                            "index": idx,
                            "name": scenario.get(
                                "name",
                                f"{link.scenario_table.name} - Scenario {idx + 1}",
                            ),
                            "data": scenario.get("data", {}),
                            "source": "linked",
                            "table_id": link.scenario_table_id,
                            "table_name": link.scenario_table.name,
                        }
                    )
            logger.info(
                f"[SCENARIO DEBUG] Added {table_enabled_count} enabled scenarios from table {link.scenario_table.name}"
            )
        else:
            logger.info(
                "[SCENARIO DEBUG] Linked table has no scenarios or table is None"
            )

    logger.info(f"[SCENARIO DEBUG] Total scenarios found: {len(all_scenarios)}")
    return all_scenarios


def should_expand_scenarios_for_test(db: Session, test: TestCase) -> bool:
    """Check if a test has any scenarios that need expansion."""
    import logging

    logger = logging.getLogger(__name__)
    from backend.app.features.scenario_tables.models import TestScenarioTableLink

    logger.info(
        f"[SCENARIO DEBUG] Checking if test {test.id} ({test.name}) should expand scenarios"
    )
    logger.info(
        f"[SCENARIO DEBUG] Test scenario_table_enabled: {test.scenario_table_enabled}"
    )
    logger.info(
        f"[SCENARIO DEBUG] Test has scenario_table_data: {bool(test.scenario_table_data)}"
    )

    # Check embedded scenarios
    if test.scenario_table_enabled and test.scenario_table_data:
        enabled_count = len(
            [s for s in test.scenario_table_data if s.get("enabled", True)]
        )
        logger.info(
            f"[SCENARIO DEBUG] Found {enabled_count} enabled embedded scenarios"
        )
        if enabled_count > 0:
            logger.info(
                "[SCENARIO DEBUG] → Should expand: YES (has embedded scenarios)"
            )
            return True

    # Check linked scenarios
    # First, let's see ALL links for this test
    all_links = (
        db.query(TestScenarioTableLink)
        .filter(TestScenarioTableLink.test_id == test.id)
        .all()
    )
    logger.info(
        f"[SCENARIO DEBUG] Found {len(all_links)} total linked scenario tables (enabled and disabled)"
    )

    for link in all_links:
        logger.info(
            f"[SCENARIO DEBUG] Link: table_id={link.scenario_table_id}, enabled={link.enabled}"
        )

    linked_query = db.query(TestScenarioTableLink).filter(
        TestScenarioTableLink.test_id == test.id,
        TestScenarioTableLink.enabled == True,  # noqa: E712
    )
    linked_count = linked_query.count()
    logger.info(f"[SCENARIO DEBUG] Found {linked_count} ENABLED linked scenario tables")

    # Let's also check with different syntax
    enabled_links = [link for link in all_links if link.enabled]
    logger.info(
        f"[SCENARIO DEBUG] Double-check: {len(enabled_links)} links have enabled=True"
    )

    has_linked = linked_count > 0
    logger.info(
        f"[SCENARIO DEBUG] → Should expand: {'YES' if has_linked else 'NO'} (based on linked tables)"
    )

    return bool(has_linked)


def create_runs_for_test_scenarios(
    db: Session,
    test: TestCase,
    base_run_data: Dict[str, Any],
    suite_run_id: Optional[str] = None,
) -> List[Run]:
    """
    Create multiple runs for a test based on its scenarios.
    Returns list of created Run objects.
    """
    import logging

    logger = logging.getLogger(__name__)
    from backend.app.features.runs.models import Run

    logger.info(f"[SCENARIO DEBUG] Creating runs for test {test.id} ({test.name})")
    logger.info(f"[SCENARIO DEBUG] Base run data keys: {list(base_run_data.keys())}")
    logger.info(f"[SCENARIO DEBUG] Suite run ID: {suite_run_id}")

    runs = []
    scenarios = get_all_scenarios_for_test(db, test)

    if not scenarios:
        logger.info("[SCENARIO DEBUG] No scenarios found - creating single run")
        # No scenarios - create single run
        run_data = base_run_data.copy()
        if suite_run_id:
            run_data["suite_run_id"] = suite_run_id
        run = Run(**run_data)
        db.add(run)
        runs.append(run)
        logger.info(f"[SCENARIO DEBUG] Created single run with ID: {run.id}")
    else:
        logger.info(
            f"[SCENARIO DEBUG] Found {len(scenarios)} scenarios - creating multiple runs"
        )
        # Create one run per scenario
        for _scenario_idx, scenario in enumerate(scenarios):
            logger.info(
                f"[SCENARIO DEBUG] Creating run for scenario: {scenario['name']} (source: {scenario['source']})"
            )
            run_data = base_run_data.copy()

            # Add scenario metadata to ci_meta
            ci_meta = (
                run_data.get("ci_meta", {}).copy() if run_data.get("ci_meta") else {}
            )
            ci_meta["scenario_variables"] = scenario["data"]
            ci_meta["scenario_source"] = scenario["source"]
            if scenario["table_id"]:
                ci_meta["scenario_table_id"] = scenario["table_id"]
                ci_meta["scenario_table_name"] = scenario["table_name"]

            # Update run data with scenario info
            run_data["ci_meta"] = ci_meta
            run_data["scenario_index"] = scenario["index"]
            run_data["scenario_name"] = scenario["name"]
            run_data["scenario_data"] = scenario["data"]

            if suite_run_id:
                run_data["suite_run_id"] = suite_run_id

            logger.info(f"[SCENARIO DEBUG] Scenario variables: {scenario['data']}")
            run = Run(**run_data)
            db.add(run)
            runs.append(run)
            logger.info(
                f"[SCENARIO DEBUG] Created run with ID: {run.id} for scenario: {scenario['name']}"
            )

    return runs


def duplicate_test_case(
    db: Session, test_id: int, org_id: int, user_id: int, new_name: Optional[str] = None
) -> TestCase:
    """Duplicate a test case with all its data."""
    # 1. Fetch original with relationships
    orig = (
        db.query(TestCase)
        .options(
            selectinload(TestCase.file_references),
            # Remove selectinload for dependencies - it's a dynamic relationship
        )
        .filter(TestCase.id == test_id, TestCase.organization_id == org_id)
        .first()
    )
    if not orig:
        raise ValueError("Test not found")

    # 2. Build new slug & name
    from backend.app.features.tests import service

    base_name = new_name or f"{orig.name} (copy)"
    slug = service.generate_unique_slug(base_name, org_id, db)

    # 3. Shallow-copy TestCase fields
    clone = TestCase(
        organization_id=org_id,
        slug=slug,
        name=base_name,
        description=orig.description,
        business_logic_description=orig.business_logic_description,
        suite_id=orig.suite_id,
        default_tags=orig.default_tags,
        auth_module_id=orig.auth_module_id,
        is_auth_module=orig.is_auth_module,
        is_step_module=orig.is_step_module,
        step_module_params=orig.step_module_params,
        is_setup_module=orig.is_setup_module,
        is_teardown_module=orig.is_teardown_module,
        is_dev_branch_test=orig.is_dev_branch_test,
        expected_redirect_url=orig.expected_redirect_url,
        scenario_table_enabled=orig.scenario_table_enabled,
        scenario_table_columns=orig.scenario_table_columns,
        scenario_table_data=orig.scenario_table_data,
        created_by=user_id,  # Use the current user as creator
    )
    db.add(clone)
    db.flush()  # gives clone.id

    # 4. Copy dependencies (will load lazily)
    for dep in orig.dependencies:
        db.execute(
            test_dependencies.insert().values(test_id=clone.id, dependency_id=dep.id)
        )

    # 5. Copy file references
    for ref in orig.file_references:
        import uuid

        db.add(
            FileReference(
                file_id=ref.file_id,
                test_id=clone.id,
                step_id=uuid.uuid4(),  # New UUID for the reference
            )
        )

    # 6. Copy version & steps
    version = get_latest_test_version(db, orig.id)
    if version:
        steps = get_steps(db, version.id)
        new_ver = create_test_version(
            db=db,
            test_id=clone.id,
            org_id=org_id,
            user_id=user_id,  # Use the current user as author
            data=TestVersionCreate(
                branch="main",
                yaml_blob=version.yaml_blob,
                name=clone.name,
                description=clone.description,
                slug=clone.slug,
                steps=[
                    StepCreate(
                        type=s.type,
                        payload=s.payload,
                        order=s.order,
                    )
                    for s in steps
                ],
            ),
        )
        clone.first_saved_at = new_ver.created_at

    db.commit()
    db.refresh(clone)
    return clone
