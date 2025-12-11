# Scheduler task for running scheduled tests
import logging
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from celery.schedules import crontab
from croniter import croniter

from backend.app.db.session import SessionLocal
from backend.app.features.runs.crud import create_suite_run
from backend.app.features.runs.models import RunStatus, RunTrigger
from backend.app.features.runs.schemas import SuiteRunCreate
from backend.app.features.suites.models import Schedule, Suite
from backend.app.tasks import celery_app

logger = logging.getLogger("scheduler")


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
    logger.info("Starting check_schedules task")
    db = SessionLocal()

    try:
        now = datetime.utcnow()
        logger.info(f"Current UTC time: {now}")

        # Find all active schedules
        active_schedules = db.query(Schedule).filter(Schedule.active is True).all()
        logger.info(f"Found {len(active_schedules)} active schedules")
        for schedule in active_schedules:
            logger.info(
                f"Processing schedule {schedule.id} for suite {schedule.suite_id}"
            )
            logger.debug(
                f"Schedule details - cron: {schedule.cron}, timezone: {schedule.timezone}, active: {schedule.active}"
            )

            # Get the suite the schedule belongs to
            suite = db.query(Suite).filter(Suite.id == schedule.suite_id).first()
            if not suite:
                logger.warning(
                    f"Suite {schedule.suite_id} not found for schedule {schedule.id}"
                )
                continue

            logger.info(f"Found suite: {suite.name} (ID: {suite.id})")

            # Convert timezone
            try:
                timezone = ZoneInfo(schedule.timezone or "UTC")
                logger.debug(f"Using timezone: {timezone}")
            except Exception as e:
                logger.warning(
                    f"Failed to parse timezone '{schedule.timezone}', falling back to UTC: {str(e)}"
                )
                timezone = ZoneInfo("UTC")

            # Check if this schedule is due
            try:
                # Create croniter object
                logger.debug(f"Creating croniter with cron expression: {schedule.cron}")
                cron = croniter(schedule.cron, now.replace(tzinfo=timezone))

                # Get the previous time this was supposed to run
                prev_run_time = cron.get_prev(datetime)
                logger.debug(f"Previous scheduled run time: {prev_run_time}")

                # If the previous run time is within the last minute, schedule it
                time_diff_seconds = (
                    now.replace(tzinfo=timezone) - prev_run_time
                ).total_seconds()
                logger.debug(
                    f"Time difference since last scheduled run: {time_diff_seconds} seconds"
                )

                if 0 <= time_diff_seconds < 60:
                    logger.info(
                        f"Schedule {schedule.id} is due for execution (within {time_diff_seconds:.1f} seconds)"
                    )

                    # Schedule the suite run
                    logger.debug(
                        f"Creating suite run with environment_id: {suite.default_env_id}"
                    )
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
                    logger.info(f"Created suite run with ID: {suite_run.id}")

                    # Dispatch the suite orchestrator task
                    logger.debug(
                        f"Dispatching suite_orchestrator task for run ID: {suite_run.id}"
                    )
                    celery_app.send_task(
                        "suite_orchestrator",
                        args=[str(suite_run.id)],
                        queue="suite_runs",
                    )

                    # Log the execution
                    logger.info(
                        f"Successfully triggered suite run {suite_run.id} for suite {suite.id} ({suite.name})"
                    )
                else:
                    logger.debug(
                        f"Schedule {schedule.id} not due yet (time diff: {time_diff_seconds} seconds)"
                    )
            except Exception as e:
                logger.error(
                    f"Error processing schedule {schedule.id} for suite {schedule.suite_id}: {str(e)}"
                )
                logger.exception("Full exception details:")

    except Exception as e:
        logger.exception("Error checking schedules: %s", e)
    finally:
        logger.debug("Closing database session")
        db.close()
