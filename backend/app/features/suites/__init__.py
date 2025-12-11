"""
Suites feature - handles the creation and management of test suites.
"""

from backend.app.features.suites.crud import (
    add_tests_to_suite,
    build_suite_info,
    create_or_update_schedule,
    create_suite,
    delete_schedule,
    delete_suite,
    get_suite,
    get_suite_by_id,
    get_suite_with_tests,
    remove_test_from_suite,
    update_suite,
)
from backend.app.features.suites.models import Schedule, Suite, SuiteRun
from backend.app.features.suites.schemas import (
    ScheduleCreate,
    ScheduleRead,
    SuiteBase,
    SuiteCreate,
    SuiteRead,
    SuiteUpdate,
    SuiteWithInfo,
)

__all__ = [
    "build_suite_info",
    "get_suite",
    "get_suite_by_id",
    "get_suite_with_tests",
    "create_suite",
    "update_suite",
    "delete_suite",
    "add_tests_to_suite",
    "remove_test_from_suite",
    "create_or_update_schedule",
    "delete_schedule",
    "SuiteBase",
    "SuiteCreate",
    "SuiteRead",
    "SuiteUpdate",
    "SuiteWithInfo",
    "ScheduleCreate",
    "ScheduleRead",
    "Suite",
    "Schedule",
    "SuiteRun",
]
