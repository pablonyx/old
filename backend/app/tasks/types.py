"""Type definitions for Celery task results.

This module provides TypedDict definitions for consistent task result structures
across all Celery background tasks in the Keystone platform.
"""
from typing import Any, Dict, List, Literal, Optional, Union

from typing_extensions import TypedDict


class BaseTaskResult(TypedDict):
    """Base result structure for all Celery tasks."""

    status: Literal["success", "failed", "error", "completed", "running", "pending"]
    task_id: Optional[str]
    timestamp: Optional[str]  # ISO format datetime string


class RunExecutorResult(TypedDict):
    """Result structure for run executor tasks."""

    status: Literal["completed", "failed", "error", "running", "queued"]
    run_id: str
    error: Optional[str]
    error_detail: Optional[str]
    duration: Optional[float]  # Duration in seconds
    steps_executed: Optional[int]


class NLExecutorResult(TypedDict):
    """Result structure for natural language test executor tasks."""

    success: bool
    summary: str
    error: Optional[str]
    steps_executed: int
    steps: List[Dict[str, Any]]  # TODO: Create StepData TypedDict
    iteration_history: List[Dict[str, Any]]  # TODO: Create IterationData TypedDict
    runner_logs: List[str]


class ECSLauncherEvent(TypedDict):
    """Event structure for ECS launcher stream events."""

    event: str
    data: Optional[Dict[str, Any]]
    timestamp: Optional[str]
    actionId: Optional[str]
    status: Optional[str]
    error: Optional[str]


class ScenarioGenerationResult(TypedDict):
    """Result structure for scenario generation tasks."""

    status: Literal["completed", "failed"]
    rows_generated: int
    message: str
    error: Optional[str]


class NotificationResult(TypedDict):
    """Result structure for notification tasks."""

    status: Literal["sent", "failed", "skipped", "completed"]
    notification_type: Optional[str]
    recipient: Optional[str]
    error: Optional[str]
    message_id: Optional[str]
    reason: Optional[str]  # For skipped notifications
    notifications_sent: Optional[Dict[str, bool]]  # Platform -> sent status


class TestRegenerationResult(TypedDict):
    """Result structure for AI test regeneration tasks."""

    status: Literal["completed", "failed", "in_progress"]
    test_id: Optional[int]
    regenerated_steps: Optional[int]
    error: Optional[str]
    message: Optional[str]


class WorkerStatusResult(TypedDict):
    """Result structure for worker status/health check tasks."""

    status: Literal["healthy", "unhealthy"]
    worker_id: str
    active_tasks: int
    available_memory: Optional[float]
    cpu_usage: Optional[float]
    error: Optional[str]


class S3ArtifactUploadResult(TypedDict):
    """Result structure for S3 artifact upload tasks."""

    status: Literal["uploaded", "failed"]
    run_id: str
    artifact_type: str  # "logs", "screenshots", "network", "rrweb", etc.
    s3_url: Optional[str]
    size_bytes: Optional[int]
    error: Optional[str]


class EmailTaskResult(TypedDict):
    """Result structure for email-related tasks."""

    status: Literal["sent", "failed", "received", "timeout"]
    email_type: str  # "test_failure", "suite_completion", etc.
    recipient: Optional[str]
    subject: Optional[str]
    message_id: Optional[str]
    error: Optional[str]


class SuiteRunResult(TypedDict):
    """Result structure for suite run orchestration tasks."""

    status: Literal["completed", "failed", "running", "cancelled"]
    suite_run_id: str
    total_tests: int
    passed_tests: Optional[int]
    failed_tests: Optional[int]
    skipped_tests: Optional[int]
    duration_ms: Optional[int]
    error: Optional[str]


class ScheduledTaskResult(TypedDict):
    """Result structure for scheduled/periodic tasks."""

    status: Literal["executed", "failed", "skipped"]
    task_name: str
    execution_time: str  # ISO format
    next_run: Optional[str]  # ISO format
    error: Optional[str]


class CleanupTaskResult(TypedDict):
    """Result structure for cleanup tasks."""

    status: Literal["completed", "failed", "skipped"]
    cleaned_items: int
    cleanup_type: str  # "containers", "artifacts", "logs", etc.
    error: Optional[str]


class MaintenanceTaskResult(TypedDict):
    """Result structure for generic maintenance tasks."""

    status: Literal["success", "error", "skipped", "completed"]
    message: Optional[str]
    details: Optional[Dict[str, Any]]
    error: Optional[str]


class MetricsCollectionResult(TypedDict):
    """Result structure for metrics collection tasks."""

    status: Literal["collected", "failed"]
    metric_type: str
    data_points: int
    timestamp: str
    error: Optional[str]


# Union type for all possible task results
TaskResult = Union[
    RunExecutorResult,
    NLExecutorResult,
    ScenarioGenerationResult,
    NotificationResult,
    TestRegenerationResult,
    WorkerStatusResult,
    S3ArtifactUploadResult,
    EmailTaskResult,
    SuiteRunResult,
    ScheduledTaskResult,
    CleanupTaskResult,
    MetricsCollectionResult,
]


# Helper function to create a standard error result
def create_error_result(task_type: str, error: str, **kwargs: Any) -> Dict[str, Any]:
    """Create a standardized error result for any task type.

    Args:
        task_type: The type of task that failed
        error: The error message
        **kwargs: Additional fields specific to the task type

    Returns:
        Dict with standard error structure
    """
    result = {
        "status": "error",
        "error": error,
        "task_type": task_type,
    }
    result.update(kwargs)
    return result
