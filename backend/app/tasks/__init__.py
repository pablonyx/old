import asyncio
import os
import threading
from importlib import import_module
from typing import Any, Optional

from celery import Celery
from celery.signals import worker_init, worker_shutdown
from prometheus_client import start_http_server

# Import all models to ensure they're registered with SQLAlchemy
import backend.app.core.models_registry  # noqa: F401
from backend.app.core import settings
from backend.app.features.worker.ws_registry import registry
from backend.app.features.worker.ws_router import router

# Define the broker and backend URLs
CELERY_BROKER_URL = (
    os.environ.get("CELERY_BROKER_URL")
    or settings.REDIS_URL
    or settings.DEFAULT_CELERY_BROKER_URL
)
CELERY_RESULT_BACKEND = (
    os.environ.get("CELERY_RESULT_BACKEND")
    or settings.REDIS_URL
    or settings.DEFAULT_CELERY_RESULT_BACKEND
)

# Create the Celery app
celery_app = Celery("platform")

# Configure broker and result backend explicitly to avoid deprecation warnings
celery_app.conf.broker_url = CELERY_BROKER_URL
celery_app.conf.result_backend = CELERY_RESULT_BACKEND

# Configure S3 backend settings (if using S3 for results)
# Use lowercase names to avoid Celery 6.0 deprecation warnings
if hasattr(settings, "S3_BUCKET"):
    celery_app.conf.s3_bucket = settings.S3_BUCKET
if hasattr(settings, "S3_REGION"):
    celery_app.conf.s3_region = settings.S3_REGION
if hasattr(settings, "S3_ENDPOINT_URL") and settings.S3_ENDPOINT_URL:
    celery_app.conf.s3_endpoint_url = settings.S3_ENDPOINT_URL

# Ensure we're not passing deprecated uppercase names to Celery
# by overriding the CELERY namespace values
celery_app.conf.update(
    CELERY_S3_REGION=None,  # Clear the uppercase version
    CELERY_S3_ENDPOINT_URL=None,  # Clear the uppercase version
)

# Load other settings from config
celery_app.config_from_object(settings, namespace="CELERY")
celery_app.autodiscover_tasks(["backend.app.features", "backend.app.tasks"])

# Configure Celery settings
celery_app.conf.task_acks_late = True  # Make tasks retry-safe
celery_app.conf.worker_prefetch_multiplier = 1  # Don't prefetch too many tasks
celery_app.conf.task_time_limit = 1800  # 30 minute timeout for tasks
celery_app.conf.task_soft_time_limit = 1500

# Use threads instead of fork for better compatibility with async code
# This prevents segmentation faults with libraries that aren't fork-safe
if settings.LOCAL_DEV:
    celery_app.conf.worker_pool = "threads"  # Use threads for local dev too
    celery_app.conf.worker_concurrency = 2  # Limited concurrency for local dev
else:
    celery_app.conf.worker_pool = "threads"  # Production uses threads

# CRITICAL: Reduce concurrency to prevent overload
celery_app.conf.worker_concurrency = 2  # Reduced from default 4

# Initialize WebSocket registry for worker processes

_loop: Optional[asyncio.AbstractEventLoop] = None
_thread: Optional[threading.Thread] = None


def _start_loop(loop: asyncio.AbstractEventLoop) -> None:
    asyncio.set_event_loop(loop)
    loop.run_forever()


@worker_init.connect
def _celery_worker_init(**kwargs: Any) -> None:  # noqa: D401
    """Initialize Celery worker with optional WebSocket and warm pool support."""
    global _loop, _thread

    # Check if we should skip WebSocket components
    skip_websocket = os.getenv("DISABLE_WS_IN_WORKER", "true").lower() == "true"
    initialize_warm_pool = os.getenv("WORKER_INIT_WARM_POOL", "true").lower() == "true"

    try:
        _loop = asyncio.get_event_loop()
        if _loop.is_closed():
            _loop = asyncio.new_event_loop()
            asyncio.set_event_loop(_loop)

        # Run startup coroutines
        async def _bootstrap() -> None:
            try:
                if not skip_websocket:
                    try:
                        await registry.start()
                        await router.start()
                    except Exception:
                        # Continue without WebSocket support if startup fails
                        pass

                # Initialize warm pool for workers
                if initialize_warm_pool and not settings.LOCAL_DEV:
                    from backend.app.features.worker.service import (
                        _ensure_idle,
                        pool_status,
                    )

                    # Check current pool status
                    status = await pool_status()

                    # Ensure minimum runners are available
                    if status["idle"] < settings.WARM_POOL_SIZE:
                        await _ensure_idle(settings.WARM_POOL_SIZE)

            except Exception:
                import traceback

                traceback.print_exc()

        _loop.run_until_complete(_bootstrap())

    except Exception:
        import traceback

        traceback.print_exc()


@worker_shutdown.connect
def _celery_worker_stop(**kwargs: Any) -> None:  # noqa: D401
    """Graceful shutdown of WebSocket components."""
    global _loop
    if not _loop:
        return

    # Check if we should skip WebSocket shutdown
    skip_websocket = os.getenv("DISABLE_WS_IN_WORKER", "true").lower() == "true"

    async def _shutdown() -> None:
        if not skip_websocket:
            try:
                await router.stop()
                await registry.stop()
            except Exception:
                pass

    _loop.run_until_complete(_shutdown())


# Dead Letter Queue configuration
if getattr(settings, "CELERY_DLQ_ENABLED", False):
    celery_app.conf.broker_transport_options = {
        "queue_order_strategy": "priority",
    }

    celery_app.conf.task_routes = {
        "backend.app.tasks.run_executor.run_executor": {"queue": "runs"},
        "backend.app.tasks.run_executor_v2.run_executor_v2": {"queue": "runs"},
        "backend.app.features.suites.tasks.suite_orchestrator": {"queue": "suite_runs"},
        "backend.app.features.integrations.tasks.send_test_failure_notifications": {
            "queue": "notifications"
        },
        "backend.app.features.integrations.tasks.send_suite_failure_notifications": {
            "queue": "notifications"
        },
        # AI tasks get their own queue for better resource management
        "backend.app.features.ai.tasks.*": {"queue": "ai"},
        "backend.app.tasks.scenario_generation.*": {"queue": "ai"},
        "backend.app.features.swarm.tasks.*": {"queue": "ai"},
        "backend.app.features.user_qa_scout.tasks.*": {"queue": "ai"},
        "backend.app.features.user_qa_swarm.tasks.*": {"queue": "ai"},
        "backend.app.features.user_qa_synth.tasks.*": {"queue": "ai"},
        # Maintenance tasks for pool reconciliation
        "backend.app.features.worker.tasks.*": {"queue": "maintenance"},
        "backend.app.features.worker.pool_manager.reconcile": {"queue": "maintenance"},
        "backend.app.tasks.pool_maintenance.*": {"queue": "maintenance"},
    }

    # Configure task queues with DLQ routing
    celery_app.conf.task_queues = {
        "runs": {
            "exchange": "runs",
            "routing_key": "runs",
            "queue_arguments": {
                "x-dead-letter-exchange": "runs.dlq",
                "x-dead-letter-routing-key": "runs.dlq",
                "x-message-ttl": settings.CELERY_DLQ_TTL * 1000,  # milliseconds
            },
        },
        "runs.dlq": {
            "exchange": "runs.dlq",
            "routing_key": "runs.dlq",
        },
        "suite_runs": {
            "exchange": "suite_runs",
            "routing_key": "suite_runs",
            "queue_arguments": {
                "x-dead-letter-exchange": "suite_runs.dlq",
                "x-dead-letter-routing-key": "suite_runs.dlq",
                "x-message-ttl": settings.CELERY_DLQ_TTL * 1000,  # milliseconds
            },
        },
        "suite_runs.dlq": {
            "exchange": "suite_runs.dlq",
            "routing_key": "suite_runs.dlq",
        },
        "notifications": {
            "exchange": "notifications",
            "routing_key": "notifications",
            "queue_arguments": {
                "x-dead-letter-exchange": "notifications.dlq",
                "x-dead-letter-routing-key": "notifications.dlq",
                "x-message-ttl": settings.CELERY_DLQ_TTL * 1000,  # milliseconds
            },
        },
        "notifications.dlq": {
            "exchange": "notifications.dlq",
            "routing_key": "notifications.dlq",
        },
        # New AI queue for CPU-intensive AI tasks
        "ai": {
            "exchange": "ai",
            "routing_key": "ai",
            "queue_arguments": {
                "x-dead-letter-exchange": "ai.dlq",
                "x-dead-letter-routing-key": "ai.dlq",
                "x-message-ttl": settings.CELERY_DLQ_TTL * 1000,  # milliseconds
            },
        },
        "ai.dlq": {
            "exchange": "ai.dlq",
            "routing_key": "ai.dlq",
        },
        # Maintenance queue for pool reconciliation tasks
        "maintenance": {
            "exchange": "maintenance",
            "routing_key": "maintenance",
            "queue_arguments": {
                "x-dead-letter-exchange": "maintenance.dlq",
                "x-dead-letter-routing-key": "maintenance.dlq",
                "x-message-ttl": settings.CELERY_DLQ_TTL * 1000,  # milliseconds
            },
        },
        "maintenance.dlq": {
            "exchange": "maintenance.dlq",
            "routing_key": "maintenance.dlq",
        },
    }

# Setup prometheus metrics exporter if enabled
if getattr(settings, "ENABLE_METRICS", False):
    try:
        start_http_server(settings.METRICS_PORT)
    except Exception:
        pass

# Now import task modules so @shared_task binds to *this* app

import_module("backend.app.tasks.run_executor")
import_module("backend.app.tasks.run_executor_v2")  # Runner v2 executor
import_module("backend.app.tasks.scheduler")
import_module("backend.app.tasks.ecs_cleanup")  # ECS cleanup tasks
import_module("backend.app.features.notifications.tasks")
import_module("backend.app.features.notifications.alerts")
import_module("backend.app.features.integrations.tasks")
import_module("backend.app.features.suites.tasks")
import_module("backend.app.features.suites.scheduler")
import_module("backend.app.features.runs.tasks")
import_module("backend.app.features.ai.tasks")
import_module("backend.app.features.swarm.tasks")
import_module("backend.app.tasks.scenario_generation")
import_module("backend.app.features.user_qa_swarm.tasks")
import_module("backend.app.features.user_qa_scout.tasks")
import_module("backend.app.features.user_qa_synth.tasks")

# Import pool manager for reconciliation tasks
import_module("backend.app.features.worker.pool_manager")

# Import pool cleanup task
import_module("backend.app.tasks.pool_cleanup")

# Import beat module to ensure schedule is configured
import_module("backend.app.workers.beat")

# Remove the import for the deleted suite_executor

# The Celery worker is started with:
# For general workers: celery -A app.tasks worker -l info -Q runs,suite_runs,notifications,maintenance --concurrency=2
# For AI workers: celery -A app.tasks worker -l info -Q ai,maintenance --concurrency=1
# Note: All workers should include the 'maintenance' queue for pool reconciliation tasks
