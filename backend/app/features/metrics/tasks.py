"""
Re-export metrics handlers from prometheus.py.

This is kept as a compatibility layer to avoid import errors.
All actual metric definitions are now in prometheus.py.
"""

# Re-export all metrics handlers from prometheus module
from backend.app.features.metrics.prometheus import (
    task_failure_handler,
    task_postrun_handler,
    task_prerun_handler,
    task_retry_handler,
    task_success_handler,
    worker_ready_handler,
)

__all__ = [
    "task_prerun_handler",
    "task_postrun_handler",
    "task_success_handler",
    "task_failure_handler",
    "task_retry_handler",
    "worker_ready_handler",
]
