"""
Metrics collection for test execution using Prometheus.

This module sets up Prometheus metrics for tracking:
- Task execution counts (by status)
- Task duration
- Failure rates
"""
from typing import Any, Optional

from celery.signals import (
    task_failure,
    task_postrun,
    task_prerun,
    task_retry,
    task_success,
    worker_ready,
)
from prometheus_client import Counter, Gauge, Histogram, Summary

from backend.app.core.category_logger import get_logger

logger = get_logger(__name__)

# Define metrics
TASK_STARTED = Counter(
    "celery_tasks_started_total",
    "Number of Celery tasks started",
    ["task_name", "queue"],
)

TASK_SUCCEEDED = Counter(
    "celery_tasks_succeeded_total",
    "Number of Celery tasks completed successfully",
    ["task_name", "queue"],
)

TASK_FAILED = Counter(
    "celery_tasks_failed_total", "Number of Celery tasks failed", ["task_name", "queue"]
)

TASK_RETRIED = Counter(
    "celery_tasks_retried_total",
    "Number of Celery tasks retried",
    ["task_name", "queue"],
)

TASK_DURATION = Histogram(
    "celery_task_duration_seconds",
    "Task execution time in seconds",
    ["task_name", "queue"],
    buckets=(0.1, 0.25, 0.5, 0.75, 1.0, 2.5, 5.0, 7.5, 10, 15, 30, 60, 120, 300, 600),
)

RUNS_TOTAL = Counter("test_runs_total", "Total number of test runs", ["status"])

SUITE_RUNS_TOTAL = Counter("suite_runs_total", "Total number of suite runs", ["status"])

# New metrics for the background execution flow
RUN_DURATION = Summary(
    "test_run_duration_ms",
    "Duration of test runs in milliseconds",
    ["trigger", "status"],
)

RUN_STEPS_COUNT = Counter(
    "test_run_steps_total", "Count of test steps by status", ["status"]
)

# Runner pool metrics
runner_pool_idle = Gauge("runner_pool_idle", "Number of idle runners in pool")
runner_pool_leased = Gauge("runner_pool_leased", "Number of leased runners in pool")
runner_pool_launch_total = Counter(
    "runner_pool_launch_total", "Total number of runner tasks launched for pool"
)
runner_pool_drain_total = Counter(
    "runner_pool_drain_total", "Total number of runner tasks drained from pool"
)
runner_launch_fail_total = Counter(
    "runner_launch_fail_total", "Total number of failed runner task launches"
)


# Get queue from task request or default to "unknown"
def get_queue(task: Any) -> str:
    """Extract queue name from task."""
    try:
        # Try to get queue from request
        queue = getattr(task.request, "delivery_info", {}).get("routing_key", "unknown")
        return str(queue)
    except (AttributeError, KeyError):
        return "unknown"


# Register signal handlers
@task_prerun.connect
def task_prerun_handler(
    sender: Optional[Any] = None,
    task_id: Optional[str] = None,
    task: Optional[Any] = None,
    args: Optional[tuple[Any, ...]] = None,
    kwargs: Optional[dict[str, Any]] = None,
    **kw: Any,
) -> None:
    """Handle task_prerun signal."""
    if task is not None:
        TASK_STARTED.labels(task_name=task.name, queue=get_queue(task)).inc()


@task_postrun.connect
def task_postrun_handler(
    sender: Optional[Any] = None,
    task_id: Optional[str] = None,
    task: Optional[Any] = None,
    args: Optional[tuple[Any, ...]] = None,
    kwargs: Optional[dict[str, Any]] = None,
    retval: Optional[Any] = None,
    state: Optional[str] = None,
    **kw: Any,
) -> None:
    """Handle task_postrun signal."""
    # Track specific metrics for test runs
    if task is not None and getattr(task, "name", None) in (
        "run_executor",
        "suite_orchestrator",
    ):
        # Increment counters for test run operations
        status = "success" if state == "SUCCESS" else "failure"

        if getattr(task, "name", None) == "run_executor":
            RUNS_TOTAL.labels(status=status).inc()
        elif getattr(task, "name", None) == "suite_orchestrator":
            SUITE_RUNS_TOTAL.labels(status=status).inc()


@task_success.connect
def task_success_handler(
    sender: Optional[Any] = None, result: Optional[Any] = None, **kwargs: Any
) -> None:
    """Handle task_success signal."""
    if sender is not None:
        TASK_SUCCEEDED.labels(
            task_name=getattr(sender, "name", "unknown"), queue=get_queue(sender)
        ).inc()


@task_failure.connect
def task_failure_handler(
    sender: Optional[Any] = None,
    task_id: Optional[str] = None,
    exception: Optional[Exception] = None,
    args: Optional[tuple[Any, ...]] = None,
    kwargs: Optional[dict[str, Any]] = None,
    traceback: Optional[Any] = None,
    einfo: Optional[Any] = None,
    **kw: Any,
) -> None:
    """Handle task_failure signal."""
    if sender is not None:
        TASK_FAILED.labels(
            task_name=getattr(sender, "name", "unknown"), queue=get_queue(sender)
        ).inc()


@task_retry.connect
def task_retry_handler(
    sender: Optional[Any] = None,
    request: Optional[Any] = None,
    reason: Optional[Exception] = None,
    einfo: Optional[Any] = None,
    **kwargs: Any,
) -> None:
    """Handle task_retry signal."""
    if sender is not None:
        TASK_RETRIED.labels(
            task_name=getattr(sender, "name", "unknown"), queue=get_queue(sender)
        ).inc()


@worker_ready.connect
def worker_ready_handler(**kwargs: Any) -> None:
    """Log when a worker comes online."""
    logger.info("Celery worker ready, metrics collection started")


def setup_metrics_server(port: int = 9091) -> None:
    """Start a Prometheus metrics HTTP server on the specified port."""
    try:
        from prometheus_client import start_http_server

        start_http_server(port)
        logger.info(f"Prometheus metrics server started on port {port}")
    except Exception as e:
        logger.error(f"Failed to start metrics server: {e}")


# Helper functions for use in run_executor
def observe_run_duration(duration_ms: int, trigger: str, status: str) -> None:
    """Record a test run duration in the metrics."""
    RUN_DURATION.labels(trigger=trigger, status=status).observe(duration_ms)


def increment_step_status(status: str) -> None:
    """Increment the counter for a specific step status."""
    RUN_STEPS_COUNT.labels(status=status).inc()
