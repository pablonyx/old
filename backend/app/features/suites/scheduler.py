"""Scheduler for running test suites on a cron schedule."""

from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from celery.schedules import crontab
from croniter import croniter

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.db import SessionLocal
from backend.app.features.runs.models import RunStatus, RunTrigger
from backend.app.features.runs.schemas import SuiteRunCreate
from backend.app.features.suites.crud import create_suite_run
from backend.app.features.suites.models import Schedule, Suite
from backend.app.tasks import celery_app

logger = get_logger(__name__)


@celery_app.on_after_configure.connect
def setup_periodic_tasks(sender: Any, **kwargs: Any) -> None:
    """Configure periodic tasks with Celery Beat."""
    # Check schedules every minute
    sender.add_periodic_task(
        crontab(minute="*"),  # Run every minute
        check_schedules.s(),
        name="check-schedules-every-minute",
    )


@celery_app.task(name="check_schedules")
def check_schedules() -> None:
    """
    Check all active schedules and trigger suite runs for those that are due.
    This task runs every minute and uses croniter to determine which
    schedules should be executed.
    """
    db = SessionLocal()

    try:
        now = datetime.utcnow()

        # Find all active schedules
        active_schedules = db.query(Schedule).filter(Schedule.active is True).all()

        for schedule in active_schedules:
            # Get the suite the schedule belongs to
            suite = db.query(Suite).filter(Suite.id == schedule.suite_id).first()
            if not suite:
                continue

            # Convert timezone
            try:
                timezone = ZoneInfo(schedule.timezone or "UTC")
            except Exception:
                timezone = ZoneInfo("UTC")

            # Check if this schedule is due
            try:
                # Create croniter object
                cron = croniter(schedule.cron, now.replace(tzinfo=timezone))

                # Get the previous time this was supposed to run
                prev_run_time = cron.get_prev(datetime)

                # If the previous run time is within the last minute, schedule it
                time_diff_seconds = (
                    now.replace(tzinfo=timezone) - prev_run_time
                ).total_seconds()

                if 0 <= time_diff_seconds < 60:
                    # Schedule the suite run
                    suite_run = create_suite_run(
                        db,
                        SuiteRunCreate(
                            suite_id=suite.id,
                            trigger=RunTrigger.cron,
                            status=RunStatus.queued,
                            environment_id=suite.default_env_id,
                            started_at=None,
                        ),
                    )

                    # Dispatch the suite orchestrator task
                    celery_app.send_task(
                        "suite_orchestrator", args=[suite_run.id], queue="suite_runs"
                    )

                    # Log the execution
                    logger.info(
                        f"Triggered suite run for suite {suite.id} ({suite.name}, category=LogCategory.SUITE)"
                    )
            except Exception as e:
                logger.error(
                    f"Error processing schedule {schedule.id} for suite {schedule.suite_id}: {str(e)}",
                    category=LogCategory.SUITE,
                )

    except Exception as e:
        logger.error(f"Error checking schedules: {str(e)}", category=LogCategory.SUITE)
    finally:
        db.close()
