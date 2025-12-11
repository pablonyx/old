"""
Celery Beat scheduler configuration for periodic tasks.
"""

from celery.schedules import crontab

from backend.app.core import settings
from backend.app.tasks import celery_app

# Configure the periodic tasks
celery_app.conf.beat_schedule = {
    "check-schedules-every-minute": {
        "task": "check_schedules",
        "schedule": crontab(minute="*/1"),  # Every minute
    },
    # ECS cleanup tasks
    "cleanup-zombie-tasks": {
        "task": "cleanup_zombie_tasks",
        "schedule": crontab(minute="*/5"),  # Every 5 minutes
    },
    "sync-redis-with-ecs": {
        "task": "sync_redis_with_ecs",
        "schedule": crontab(minute="*/5"),  # Every 5 minutes
    },
    "monitor-capacity": {
        "task": "monitor_capacity",
        "schedule": crontab(minute="*/2"),  # Every 2 minutes
    },
    "adjust-warm-pool": {
        "task": "adjust_warm_pool",
        "schedule": crontab(minute="*/5"),  # Every 5 minutes
    },
    # Pool heartbeat cleanup
    "cleanup-zombie-runners": {
        "task": "pool_cleanup",
        "schedule": 60.0,  # Every 60 seconds
        "options": {"queue": "maintenance"},
    },
}

# Add pool reconciliation task if enabled
if settings.POOL_MANAGER_ENABLED:
    celery_app.conf.beat_schedule["reconcile_pool"] = {
        "task": "backend.app.features.worker.pool_manager.reconcile",
        "schedule": 30.0,  # Every 30 seconds
        "options": {"queue": "maintenance"},
    }

# Set timezone for scheduled tasks
celery_app.conf.timezone = "UTC"

# Optional settings for better reliability
celery_app.conf.beat_max_loop_interval = 60  # Max seconds between checking schedule
