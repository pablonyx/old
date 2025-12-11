"""
Service layer for tests feature.
Contains business logic and orchestrates crud operations.
"""
from datetime import datetime
from typing import Any, Dict, List, Optional, Set, Tuple, Union

import networkx as nx
from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.tests import crud
from backend.app.features.tests.models import Step, TestCase, TestVersion

logger = get_logger(__name__)
from backend.app.features.tests.schemas import (
    BaseUrlRead,
    BaseUrlTestStats,
    FileRead,
    TestCaseCreate,
    TestCaseUpdate,
    TestStatsByBaseUrlResponse,
    TestVersionCreate,
)


def list_tests(
    org_id: int,
    db: Session,
    skip: int = 0,
    limit: int = 100,
    tag: Optional[str] = None,
    search: Optional[str] = None,
    base_url_filter: Optional[int] = None,
) -> List[Any]:
    """Get all tests for an organization with their latest version info."""
    logger.info(
        "Listing tests for organization",
        category=LogCategory.TEST_EXECUTION,
        org_id=org_id,
        base_url_filter=base_url_filter,
    )
    tests: List[Any] = crud.get_tests_with_latest_info(
        db,
        org_id,
        skip=skip,
        limit=limit,
        tag=tag,
        search=search,
        base_url_filter=base_url_filter,
    )
    return tests


def get_test_case(test_id: int, org_id: int, db: Session) -> Optional[TestCase]:
    """Get a test case by ID, verifying it belongs to the organization."""
    return crud.get_test_case_by_id(db, org_id, test_id)


def get_test_case_by_slug(slug: str, org_id: int, db: Session) -> Optional[TestCase]:
    """Get a test case by slug, verifying it belongs to the organization."""
    return crud.get_test_case_by_slug(db, org_id, slug)


def get_test_with_latest_version(
    slug: str, org_id: int, db: Session, branch: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    """Get a test with its latest version on a specific branch."""
    logger.info(
        "Getting test with latest version",
        category=LogCategory.TEST_EXECUTION,
        slug=slug,
        branch=branch,
    )
    test_data: Optional[Dict[str, Any]] = crud.get_test_by_slug_with_latest_version(
        db, org_id, slug, branch
    )
    return test_data


def create_test_case(
    org_id: int, user_id: int, test_data: TestCaseCreate, db: Session
) -> TestCase:
    """Create a new test case."""
    logger.info(
        "Creating test case",
        category=LogCategory.TEST_EXECUTION,
        test_name=test_data.name,
        org_id=org_id,
    )

    return crud.create_test_case(db, org_id, user_id, test_data)


def update_test_case(
    test_id: int, org_id: int, update_data: TestCaseUpdate, db: Session
) -> Optional[TestCase]:
    """Update a test case's details."""
    logger.info(
        "Updating test case", category=LogCategory.TEST_EXECUTION, test_id=test_id
    )

    # Verify test belongs to the organization
    test = get_test_case(test_id, org_id, db)
    if not test:
        logger.warning(
            "Test case not found in organization",
            category=LogCategory.TEST_EXECUTION,
            test_id=test_id,
            org_id=org_id,
        )
        return None

    return crud.update_test_case(db, test_id, org_id, update_data)


def delete_test_case(test_id: int, org_id: int, db: Session) -> bool:
    """Delete a test case and all its versions."""
    logger.info(
        "Deleting test case", category=LogCategory.TEST_EXECUTION, test_id=test_id
    )

    # Verify test belongs to the organization
    test = get_test_case(test_id, org_id, db)
    if not test:
        logger.warning(
            "Test case not found in organization",
            category=LogCategory.TEST_EXECUTION,
            test_id=test_id,
            org_id=org_id,
        )
        return False

    result: bool = crud.delete_test_case(db, test_id, org_id)
    return result


def get_test_version(
    version_id: int, org_id: int, db: Session
) -> Optional[TestVersion]:
    """Get a test version by ID, verifying it belongs to the organization."""
    version = crud.get_test_version(db, version_id)
    if not version or version.organization_id != org_id:
        return None
    return version


def get_latest_test_version(
    test_id: int, org_id: int, db: Session, branch: Optional[str] = None
) -> Optional[TestVersion]:
    """Get the single version of a test (branch parameter ignored)."""
    # Verify test belongs to the organization
    test = get_test_case(test_id, org_id, db)
    if not test:
        return None

    return crud.get_latest_test_version(db, test_id, branch)


def create_test_version(
    test_id: int,
    org_id: int,
    user_id: int,
    version_data: TestVersionCreate,
    db: Session,
) -> Optional[TestVersion]:
    """Create or update the single version of a test case."""
    logger.info(
        "Creating or updating test version",
        category=LogCategory.TEST_EXECUTION,
        test_id=test_id,
    )

    # Verify test belongs to the organization
    test = get_test_case(test_id, org_id, db)
    if not test:
        logger.warning(
            "Test case not found in organization",
            category=LogCategory.TEST_EXECUTION,
            test_id=test_id,
            org_id=org_id,
        )
        return None

    return crud.update_or_create_single_version(
        db, test_id, org_id, user_id, version_data
    )


def parse_yaml_to_version(
    yaml_content: str,
    test_id: int,
    org_id: int,
    user_id: int,
    branch: str = "main",
    db: Optional[Session] = None,
) -> Union[TestVersionCreate, TestVersion]:
    """Parse YAML content to a test version object.

    If db is provided, creates the version in the database.
    Otherwise, returns a TestVersionCreate object.
    """
    logger.info(
        "Parsing YAML for test", category=LogCategory.TEST_EXECUTION, test_id=test_id
    )

    version_create, _ = crud.yaml_to_version_create(yaml_content)

    if db:
        return crud.create_test_version(
            db, test_id, org_id, user_id, TestVersionCreate(**version_create)
        )
    return TestVersionCreate(**version_create)


# ────────────────────────────────────────────────────────────────────────────
#  File-Test Association Services
# ────────────────────────────────────────────────────────────────────────────


def get_test_files(test_id: int, org_id: int, db: Session) -> List[FileRead]:
    """Get all files associated with a test case."""
    logger.info(
        "Getting files for test case",
        category=LogCategory.TEST_EXECUTION,
        test_id=test_id,
    )

    files = crud.get_test_files(db, test_id, org_id)
    return [
        FileRead(
            id=str(file.id) if file and hasattr(file, "id") else "",
            filename=getattr(file, "file_name", "unknown") if file else "unknown",
            content_type=getattr(file, "content_type", "") if file else "",
            size=getattr(file, "size_bytes", 0) if file else 0,
            created_at=getattr(file, "created_at", datetime.now())
            if file
            else datetime.now(),
            organization_id=getattr(file, "organization_id", org_id)
            if file
            else org_id,
        )
        for file in files
        if file and hasattr(file, "id")  # Only include if file has required data
    ]


def get_test_files_by_slug(slug: str, org_id: int, db: Session) -> List[FileRead]:
    """Get all files associated with a test case by slug."""
    logger.info(
        "Getting files for test case by slug",
        category=LogCategory.TEST_EXECUTION,
        slug=slug,
    )

    test_case = get_test_case_by_slug(slug, org_id, db)
    if not test_case:
        logger.warning(
            "Test case with slug not found in organization",
            category=LogCategory.TEST_EXECUTION,
            slug=slug,
            org_id=org_id,
        )
        return []

    return get_test_files(test_case.id, org_id, db)


def associate_files_with_test(
    test_id: int, file_ids: List[str], org_id: int, db: Session
) -> bool:
    """Associate files with a test case."""
    logger.info(
        "Associating files with test case",
        category=LogCategory.TEST_EXECUTION,
        file_count=len(file_ids),
        test_id=test_id,
    )

    # Verify test exists
    test = get_test_case(test_id, org_id, db)
    if not test:
        logger.warning(
            "Test case not found in organization",
            category=LogCategory.TEST_EXECUTION,
            test_id=test_id,
            org_id=org_id,
        )
        return False

    result: bool = crud.associate_files_with_test(db, test_id, file_ids, org_id)
    return result


def remove_file_from_test(test_id: int, file_id: str, org_id: int, db: Session) -> bool:
    """Remove a file association from a test case."""
    logger.info(
        "Removing file from test case",
        category=LogCategory.TEST_EXECUTION,
        file_id=file_id,
        test_id=test_id,
    )

    result: bool = crud.remove_file_from_test(db, test_id, file_id, org_id)
    return result


def get_available_files_for_upload_step(
    test_slug: str, org_id: int, db: Session
) -> List[FileRead]:
    """Get files available for FILE_UPLOAD steps in a test.

    Returns files associated with the test for selection in FILE_UPLOAD steps.
    """
    logger.info(
        "Getting available files for FILE_UPLOAD step",
        category=LogCategory.TEST_EXECUTION,
        test_slug=test_slug,
    )

    return get_test_files_by_slug(test_slug, org_id, db)


def get_test_with_steps(
    slug: str, org_id: int, db: Session
) -> Optional[Dict[str, Any]]:
    """Get a test with its saved steps (no version concept exposed)."""
    logger.info(
        "Getting test with steps", category=LogCategory.TEST_EXECUTION, slug=slug
    )
    test_data: Optional[Dict[str, Any]] = crud.get_test_with_saved_steps(
        db, org_id, slug
    )
    return test_data


def save_test(
    test_id: int,
    org_id: int,
    user_id: int,
    test_data: TestVersionCreate,
    db: Session,
) -> bool:
    """Save test steps (no version concept exposed)."""
    logger.info("Saving test", category=LogCategory.TEST_EXECUTION, test_id=test_id)

    # Verify test belongs to the organization
    test = get_test_case(test_id, org_id, db)
    if not test:
        logger.warning(
            "Test case not found in organization",
            category=LogCategory.TEST_EXECUTION,
            test_id=test_id,
            org_id=org_id,
        )
        return False

    result: bool = crud.save_test_steps(db, test_id, org_id, user_id, test_data)
    return result


def get_tests_by_base_url(org_id: int, db: Session) -> Dict[str, Any]:
    """Get all tests grouped by their base URL."""
    logger.info(
        "Getting tests grouped by base URL",
        category=LogCategory.TEST_EXECUTION,
        org_id=org_id,
    )

    # Get all tests
    all_tests = crud.get_tests_with_latest_info(db, org_id, limit=1000)

    # Group tests by base URL
    grouped_tests: Dict[str, Any] = {"no_base_url": [], "by_base_url": {}}

    for test in all_tests:
        if test.base_url:
            base_url_key = test.base_url.url
            if base_url_key not in grouped_tests["by_base_url"]:
                grouped_tests["by_base_url"][base_url_key] = {
                    "base_url": test.base_url,
                    "tests": [],
                }
            grouped_tests["by_base_url"][base_url_key]["tests"].append(test)
        else:
            grouped_tests["no_base_url"].append(test)

    return grouped_tests


def get_test_stats_by_base_url(org_id: int, db: Session) -> TestStatsByBaseUrlResponse:
    """Get test count statistics grouped by base URL."""
    logger.info(
        "Getting test statistics by base URL",
        category=LogCategory.TEST_EXECUTION,
        org_id=org_id,
    )

    # Get all base URLs
    base_urls = crud.get_base_urls(db, org_id)

    # Get test counts for each base URL
    stats = []
    for base_url in base_urls:
        test_count = len(
            crud.get_tests_with_latest_info(
                db, org_id, base_url_filter=base_url.id, limit=1000
            )
        )
        stats.append(
            BaseUrlTestStats(
                base_url=BaseUrlRead(
                    id=base_url.id,
                    organization_id=base_url.organization_id,
                    url=base_url.url,
                    created_at=base_url.created_at,
                ),
                test_count=test_count,
            )
        )

    # Get count of tests without base URL
    tests_without_base_url = crud.get_tests_with_latest_info(
        db, org_id, base_url_filter=0, limit=1000
    )
    no_base_url_count = sum(
        1 for test in tests_without_base_url if test.base_url is None
    )

    return TestStatsByBaseUrlResponse(
        base_url_stats=stats,
        no_base_url_count=no_base_url_count,
        total_tests=sum(s.test_count for s in stats) + no_base_url_count,
    )


def convert_saved_steps_to_drafts(saved_steps: List[Step]) -> List[Dict[str, Any]]:
    """Convert saved Step objects to draft format for Redis storage.

    Args:
        saved_steps: List of Step model instances

    Returns:
        List of dictionaries in draft format
    """
    drafts = []
    for step in saved_steps:
        draft_data = {
            "type": step.type.value,
            "payload": step.payload,
            "timestamp": datetime.now().isoformat(),
        }
        drafts.append(draft_data)
    return drafts


def load_saved_steps_as_drafts_if_needed(
    test_case: TestCase,
    org_id: int,
    user_id: int,
    slug: str,
    db: Session,
    redis_client: Any,
) -> bool:
    """Load saved steps as drafts if no drafts exist.

    Args:
        test_case: The test case to load steps from
        org_id: Organization ID
        user_id: User ID
        slug: Test slug
        db: Database session
        redis_client: Redis client for draft storage

    Returns:
        True if steps were loaded, False otherwise
    """
    # Check if drafts already exist
    existing_drafts = redis_client.get_step_drafts(org_id, user_id, slug)
    if existing_drafts:
        return False

    # Get latest version with saved steps
    latest_version = crud.get_latest_test_version(db, test_case.id)
    if not latest_version:
        return False

    # Get saved steps
    saved_steps = crud.get_steps(db, latest_version.id)
    if not saved_steps:
        return False

    logger.info(
        "Loading saved steps as drafts",
        category=LogCategory.TEST_EXECUTION,
        step_count=len(saved_steps),
        slug=slug,
    )

    # Convert and store as drafts
    for step in saved_steps:
        draft_data = {
            "type": step.type.value,
            "payload": step.payload,
            "timestamp": datetime.now().isoformat(),
        }
        redis_client.add_step_draft(org_id, user_id, slug, draft_data)

    return True


def validate_no_circular_dependencies(
    db: Session, test_id: int, new_dependency_ids: List[int]
) -> Tuple[bool, Optional[str]]:
    """Check for circular dependencies using graph theory."""
    # Build dependency graph
    graph = nx.DiGraph()

    # Add all existing dependencies
    all_tests = db.query(TestCase).all()
    for test in all_tests:
        for dep in test.dependencies:
            graph.add_edge(test.id, dep.id)

    # Add proposed new dependencies
    for dep_id in new_dependency_ids:
        graph.add_edge(test_id, dep_id)

    # Check for cycles
    try:
        cycles = list(nx.simple_cycles(graph))
        if cycles:
            # Find test names for better error message
            cycle_names = []
            for test_id in cycles[0]:
                test = db.query(TestCase).filter(TestCase.id == test_id).first()
                if test:
                    cycle_names.append(test.name)
            cycle_str = " → ".join(cycle_names + [cycle_names[0]])
            return False, f"Circular dependency detected: {cycle_str}"
    except Exception as e:
        logger.error(
            "Exception during circular dependency check",
            category=LogCategory.TEST_EXECUTION,
            error=str(e),
        )
        pass

    return True, None


def validate_auth_module_compatibility(
    db: Session, test: TestCase, dependency_ids: List[int]
) -> Tuple[bool, Optional[str]]:
    """Ensure dependencies have compatible auth modules."""
    # Auth modules cannot have dependencies
    if test.is_auth_module and dependency_ids:
        return False, "Auth modules cannot have dependencies"

    # If test has no auth module, dependencies can have any auth module
    if not test.auth_module_id:
        return True, None

    # Test has an auth module - all dependencies must have same auth module or no auth module
    test_auth_id = test.auth_module_id

    for dep_id in dependency_ids:
        dep = db.query(TestCase).filter(TestCase.id == dep_id).first()
        if not dep:
            return False, f"Dependency with ID {dep_id} not found"

        # Dependency must have no auth module OR the same auth module as the test
        if dep.auth_module_id and dep.auth_module_id != test_auth_id:
            return (
                False,
                f"Dependency '{dep.name}' uses a different auth module. All dependencies must use the same auth module or no auth module.",
            )

    return True, None


def get_execution_plan(db: Session, test_ids: List[int]) -> List[List[int]]:
    """
    Returns tests grouped by execution level.
    Tests in same level can run in parallel.

    The execution order is:
    1. Setup modules (in dependency order)
    2. Main tests with their dependencies and auth modules
    3. Teardown modules (in reverse dependency order)
    """
    logger.info(
        "Starting execution plan generation",
        category=LogCategory.TEST_EXECUTION,
        test_ids=test_ids,
    )

    # Build full dependency graph
    graph = nx.DiGraph()
    test_map = {}
    setup_modules = set()
    teardown_modules = set()
    main_tests = set()

    logger.info("Building dependency graph", category=LogCategory.TEST_EXECUTION)

    # Recursively add all dependencies
    to_process = set(test_ids)
    processed = set()

    while to_process:
        current_id = to_process.pop()
        if current_id in processed:
            logger.debug(
                "Test already processed, skipping",
                category=LogCategory.TEST_EXECUTION,
                test_id=current_id,
            )
            continue

        test = db.query(TestCase).filter(TestCase.id == current_id).first()
        if not test:
            logger.warning(
                "Test not found in database, skipping",
                category=LogCategory.TEST_EXECUTION,
                test_id=current_id,
            )
            continue

        processed.add(current_id)
        test_map[current_id] = test
        graph.add_node(current_id)

        logger.debug(
            "Processing test for execution plan",
            category=LogCategory.TEST_EXECUTION,
            test_name=test.name,
            test_id=current_id,
        )

        # Categorize tests
        if test.is_setup_module:
            setup_modules.add(current_id)
            logger.debug(
                "Test categorized as setup module",
                category=LogCategory.TEST_EXECUTION,
                test_id=current_id,
            )
        elif test.is_teardown_module:
            teardown_modules.add(current_id)
            logger.debug(
                "Test categorized as teardown module",
                category=LogCategory.TEST_EXECUTION,
                test_id=current_id,
            )
        else:
            main_tests.add(current_id)
            logger.debug(
                "Test categorized as main test",
                category=LogCategory.TEST_EXECUTION,
                test_id=current_id,
            )

        # Add auth module if exists
        if test.auth_module_id:
            logger.debug(
                "Adding auth module to execution plan",
                category=LogCategory.TEST_EXECUTION,
                test_id=current_id,
                auth_module_id=test.auth_module_id,
            )
            to_process.add(test.auth_module_id)
            graph.add_edge(test.auth_module_id, current_id)

        # Add dependencies
        for dep in test.dependencies:
            logger.debug(
                "Adding dependency to execution plan",
                category=LogCategory.TEST_EXECUTION,
                dependency_name=dep.name,
                dependency_id=dep.id,
            )
            to_process.add(dep.id)
            graph.add_edge(dep.id, current_id)

    logger.info(
        "Graph building complete",
        category=LogCategory.TEST_EXECUTION,
        total_nodes=len(graph.nodes()),
    )
    logger.info(
        "Test categorization complete",
        category=LogCategory.TEST_EXECUTION,
        setup_module_count=len(setup_modules),
        main_test_count=len(main_tests),
        teardown_module_count=len(teardown_modules),
    )

    # Build execution plan
    levels = []

    # Phase 1: Setup modules (in dependency order)
    if setup_modules:
        logger.info(
            "Phase 1: Processing setup modules",
            category=LogCategory.TEST_EXECUTION,
            setup_module_count=len(setup_modules),
        )
        setup_graph = graph.subgraph(setup_modules)
        setup_levels = _get_topological_levels(setup_graph, test_map)
        levels.extend(setup_levels)
        logger.info(
            "Setup modules organized into levels",
            category=LogCategory.TEST_EXECUTION,
            level_count=len(setup_levels),
        )

    # Phase 2: Main tests (normal execution)
    main_graph_nodes = main_tests.copy()
    # Include auth modules and dependencies that aren't setup/teardown
    for node in graph.nodes():
        if node not in setup_modules and node not in teardown_modules:
            main_graph_nodes.add(node)

    if main_graph_nodes:
        logger.info(
            "Phase 2: Processing main test nodes",
            category=LogCategory.TEST_EXECUTION,
            node_count=len(main_graph_nodes),
        )
        main_graph = graph.subgraph(main_graph_nodes)
        main_levels = _get_topological_levels(main_graph, test_map)
        levels.extend(main_levels)
        logger.info(
            "Main tests organized into levels",
            category=LogCategory.TEST_EXECUTION,
            level_count=len(main_levels),
        )

    # Phase 3: Teardown modules (in reverse dependency order)
    if teardown_modules:
        logger.info(
            "Phase 3: Processing teardown modules",
            category=LogCategory.TEST_EXECUTION,
            teardown_module_count=len(teardown_modules),
        )
        teardown_graph = graph.subgraph(teardown_modules)
        teardown_levels = _get_topological_levels(teardown_graph, test_map)
        # Reverse the order for teardown
        teardown_levels.reverse()
        levels.extend(teardown_levels)
        logger.info(
            "Teardown modules organized into levels",
            category=LogCategory.TEST_EXECUTION,
            level_count=len(teardown_levels),
            note="reversed order",
        )

    logger.info(
        "Execution plan complete",
        category=LogCategory.TEST_EXECUTION,
        total_levels=len(levels),
    )
    for i, level in enumerate(levels):
        logger.debug(
            "Execution level details",
            category=LogCategory.TEST_EXECUTION,
            level_number=i,
            test_count=len(level),
        )

    return levels


def _get_topological_levels(
    graph: nx.DiGraph, test_map: Dict[int, TestCase]
) -> List[List[int]]:
    """Helper to get topological levels from a graph."""
    levels = []
    remaining = set(graph.nodes())

    # Handle isolated nodes
    isolated = {n for n in remaining if graph.degree(n) == 0}
    if isolated:
        # Sort isolated tests: auth modules first
        isolated_sorted = sorted(
            isolated,
            key=lambda x: (not getattr(test_map.get(x), "is_auth_module", False), x),
        )
        levels.append(list(isolated_sorted))
        remaining -= isolated

    while remaining:
        # Find nodes with no dependencies in remaining set
        current_level = []
        for node in remaining:
            predecessors = set(graph.predecessors(node))
            if not predecessors.intersection(remaining):
                current_level.append(node)

        if not current_level:
            raise ValueError("Circular dependency detected in execution plan")

        # Sort within level: auth modules first
        current_level.sort(
            key=lambda x: (not getattr(test_map.get(x), "is_auth_module", False), x)
        )

        levels.append(current_level)
        remaining -= set(current_level)

    return levels


def get_all_dependencies(
    db: Session, test_id: int, include_auth: bool = True
) -> Set[int]:
    """Get all dependencies recursively for a test."""
    dependencies = set()
    to_process = [test_id]

    while to_process:
        current_id = to_process.pop()
        if current_id in dependencies:
            continue

        test = db.query(TestCase).filter(TestCase.id == current_id).first()
        if not test or test.id == test_id:  # Don't include the test itself
            continue

        dependencies.add(current_id)

        # Add auth module
        if include_auth and test.auth_module_id:
            to_process.append(test.auth_module_id)

        # Add dependencies
        for dep in test.dependencies:
            to_process.append(dep.id)

    # Remove the original test if it somehow got included
    dependencies.discard(test_id)

    return dependencies


def can_use_as_auth_module(
    db: Session, test_id: int, for_test_id: Optional[int] = None
) -> Tuple[bool, Optional[str]]:
    """Check if a test can be used as an auth module."""
    test = db.query(TestCase).filter(TestCase.id == test_id).first()
    if not test:
        return False, "Test not found"

    if not test.is_auth_module:
        return False, "Test is not marked as an auth module"

    # Check if it has dependencies (auth modules can't have dependencies)
    if test.dependencies.count() > 0:
        return False, "Auth modules cannot have dependencies"

    # If checking for a specific test, ensure no circular dependency
    if for_test_id:
        potential_test = db.query(TestCase).filter(TestCase.id == for_test_id).first()
        if potential_test and potential_test.auth_module_id == test_id:
            # Already using this auth module, that's fine
            return True, None

        # Check if adding this would create a cycle
        if test.auth_module_id == for_test_id:
            return False, "This would create a circular auth dependency"

    return True, None


def generate_unique_slug(name: str, org_id: int, db: Session) -> str:
    """Generate a unique slug for a test based on its name."""
    import re

    # Create base slug from name - simple slugification
    base_slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    if not base_slug:
        base_slug = "test"

    # Check if slug exists
    counter = 0
    slug = base_slug

    while True:
        # Check if this slug already exists
        existing = (
            db.query(TestCase)
            .filter(TestCase.slug == slug, TestCase.organization_id == org_id)
            .first()
        )

        if not existing:
            return slug

        # Increment counter and try again
        counter += 1
        slug = f"{base_slug}-{counter}"
