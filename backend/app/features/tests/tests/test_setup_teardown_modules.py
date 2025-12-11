"""Tests for setup and teardown module functionality."""
import pytest
from sqlalchemy.orm import Session
from backend.app.features.tests.models import TestCase
from backend.app.features.tests.service import get_execution_plan


def test_execution_plan_with_setup_teardown_modules(db_session: Session) -> None:
    """Test that execution plan correctly orders setup, main, and teardown modules."""
    org_id = 1

    # Create setup module
    setup_test = TestCase(
        organization_id=org_id,
        slug="setup-test",
        name="Setup Test",
        suite_id=1,
        is_setup_module=True,
        is_teardown_module=False,
    )
    db_session.add(setup_test)

    # Create main test
    main_test = TestCase(
        organization_id=org_id,
        slug="main-test",
        name="Main Test",
        suite_id=1,
        is_setup_module=False,
        is_teardown_module=False,
    )
    db_session.add(main_test)

    # Create teardown module
    teardown_test = TestCase(
        organization_id=org_id,
        slug="teardown-test",
        name="Teardown Test",
        suite_id=1,
        is_setup_module=False,
        is_teardown_module=True,
    )
    db_session.add(teardown_test)

    db_session.commit()

    # Get execution plan
    test_ids = [setup_test.id, main_test.id, teardown_test.id]
    levels = get_execution_plan(db_session, test_ids)

    # Verify order: setup -> main -> teardown
    assert len(levels) == 3
    assert setup_test.id in levels[0]
    assert main_test.id in levels[1]
    assert teardown_test.id in levels[2]


def test_cannot_be_both_setup_and_teardown(db_session: Session) -> None:
    """Test that a test cannot be both setup and teardown module."""
    from backend.app.features.tests.crud import create_test_case
    from backend.app.features.tests.schemas import TestCaseCreate

    with pytest.raises(ValueError, match="cannot be both a setup and teardown module"):
        test_data = TestCaseCreate(
            slug="invalid-test",
            name="Invalid Test",
            suite_id=1,
            is_setup_module=True,
            is_teardown_module=True,
        )
        create_test_case(db_session, 1, 1, test_data)


def test_multiple_setup_teardown_modules_with_dependencies(db_session: Session) -> None:
    """Test execution plan with multiple setup/teardown modules with dependencies."""
    org_id = 1

    # Create two setup modules with dependency
    setup1 = TestCase(
        organization_id=org_id,
        slug="setup-1",
        name="Setup 1",
        suite_id=1,
        is_setup_module=True,
    )
    db_session.add(setup1)
    db_session.flush()

    setup2 = TestCase(
        organization_id=org_id,
        slug="setup-2",
        name="Setup 2",
        suite_id=1,
        is_setup_module=True,
    )
    db_session.add(setup2)
    db_session.flush()

    # Add dependency: setup2 depends on setup1
    from backend.app.features.tests.models import test_dependencies
    db_session.execute(
        test_dependencies.insert().values(test_id=setup2.id, dependency_id=setup1.id)
    )

    # Create main test
    main_test = TestCase(
        organization_id=org_id,
        slug="main-test",
        name="Main Test",
        suite_id=1,
    )
    db_session.add(main_test)

    # Create two teardown modules with dependency
    teardown1 = TestCase(
        organization_id=org_id,
        slug="teardown-1",
        name="Teardown 1",
        suite_id=1,
        is_teardown_module=True,
    )
    db_session.add(teardown1)
    db_session.flush()

    teardown2 = TestCase(
        organization_id=org_id,
        slug="teardown-2",
        name="Teardown 2",
        suite_id=1,
        is_teardown_module=True,
    )
    db_session.add(teardown2)
    db_session.flush()

    # Add dependency: teardown2 depends on teardown1
    db_session.execute(
        test_dependencies.insert().values(test_id=teardown2.id, dependency_id=teardown1.id)
    )

    db_session.commit()

    # Get execution plan
    test_ids = [setup1.id, setup2.id, main_test.id, teardown1.id, teardown2.id]
    levels = get_execution_plan(db_session, test_ids)

    # Verify setup modules run in dependency order
    setup_phase_complete = False
    main_phase_complete = False

    for level in levels:
        if setup1.id in level or setup2.id in level:
            assert not main_phase_complete, "Setup modules should run before main tests"
            # setup1 should come before setup2 due to dependency
            if setup2.id in level:
                assert setup_phase_complete, "setup1 must complete before setup2"
            if setup1.id in level:
                setup_phase_complete = True

        elif main_test.id in level:
            assert setup_phase_complete, "All setup modules should complete before main test"
            main_phase_complete = True

        elif teardown1.id in level or teardown2.id in level:
            assert main_phase_complete, "Main tests should complete before teardown"
            # In teardown phase, order is reversed - teardown2 should run before teardown1
            # because teardown2 depends on teardown1, so we need to tear down in reverse

    # Ensure all tests are included
    all_test_ids = []
    for level in levels:
        all_test_ids.extend(level)
    assert set(all_test_ids) == set(test_ids)
