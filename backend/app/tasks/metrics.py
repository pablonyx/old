"""
Re-export metrics from features/metrics.

THIS FILE IS DEPRECATED and will be removed in a future version.
Use backend.app.features.metrics.prometheus instead.
"""

# Re-export metrics from the canonical location
from backend.app.features.metrics.prometheus import (
    RUN_DURATION,
    RUN_STEPS_COUNT,
    RUNS_TOTAL,
    SUITE_RUNS_TOTAL,
    TASK_DURATION,
    TASK_FAILED,
    TASK_RETRIED,
    # Metrics
    TASK_STARTED,
    TASK_SUCCEEDED,
    increment_step_status,
    # Helpers
    observe_run_duration,
    task_failure_handler,
    task_postrun_handler,
    # Handlers
    task_prerun_handler,
    task_retry_handler,
    task_success_handler,
    worker_ready_handler,
)

__all__ = [
    "TASK_STARTED",
    "TASK_SUCCEEDED",
    "TASK_FAILED",
    "TASK_RETRIED",
    "TASK_DURATION",
    "RUNS_TOTAL",
    "SUITE_RUNS_TOTAL",
    "RUN_DURATION",
    "RUN_STEPS_COUNT",
    "task_prerun_handler",
    "task_postrun_handler",
    "task_success_handler",
    "task_failure_handler",
    "task_retry_handler",
    "worker_ready_handler",
    "observe_run_duration",
    "increment_step_status",
]
