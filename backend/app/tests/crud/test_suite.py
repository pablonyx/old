from typing import Any, List

from sqlalchemy.orm import Session

from backend.app.features.suites.crud import build_suite_info
from backend.app.features.suites.models import Suite


def test_build_suite_info_empty_suite(db: Session) -> None:
    """Test that build_suite_info works correctly with an empty suite"""
    # Create a basic suite with no tests
    suite = Suite(
        id=1,
        organization_id=1,
        name="Test Suite",
        description="A test suite",
        created_by=None,
        created_at="2023-01-01T00:00:00Z",
    )

    # Mock the db.query to return empty results
    def mock_query(*args: Any) -> Any:
        class MockQuery:
            def filter(self, *args: Any) -> "MockQuery":
                return self

            def all(self) -> List[Any]:
                return []

            def first(self) -> None:
                return None

            def scalar(self) -> int:
                return 0

            def order_by(self, *args: Any) -> "MockQuery":
                return self

        return MockQuery()

    # Call build_suite_info with our mocked db
    suite_info = build_suite_info(mock_query, suite, 1)

    # Check the results
    assert suite_info.id == "1"
    assert suite_info.name == "Test Suite"
    assert suite_info.description == "A test suite"
    assert suite_info.tags == []
    assert suite_info.testCount == 0
    assert suite_info.test_ids == []
    assert suite_info.scheduledRun is None
    assert suite_info.runCount == 0


def test_build_suite_info_with_tests_and_tags(db: Session) -> None:
    """Test that build_suite_info correctly handles suites with tests and tags"""
    # TODO: Implement a more comprehensive test with mocked database results
    # This would test cases where the suite has:
    # - Multiple tests with various tags
    # - A schedule
    # - Run history
    # - A creator with a name
