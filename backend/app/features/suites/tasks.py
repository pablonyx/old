# backend/app/tasks/suite_orchestrator.py
from datetime import datetime
from typing import Any, Dict, Iterable, List, Optional

from celery import chord, shared_task
from celery.result import AsyncResult
from sqlalchemy import delete

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.config import settings
from backend.app.db.session import SessionLocal
from backend.app.features.integrations.tasks import send_suite_failure_notifications
from backend.app.features.runs.crud import (
    create_run,
    update_suite_run,
)
from backend.app.features.runs.models import RunStatus, RunTrigger
from backend.app.features.runs.schemas import RunCreate, SuiteRunUpdate
from backend.app.features.suites.models import SuiteRun
from backend.app.features.tests.crud import get_latest_test_version
from backend.app.features.tests.service import get_execution_plan
from backend.app.tasks.run_executor import run_executor
from backend.app.tasks.run_executor_v2 import run_executor_v2

logger = get_logger(__name__)


# ────────────────────────────── helpers ──────────────────────────────
def _launch_parallel(runs: Iterable[Any]) -> List[AsyncResult]:
    """Kick off run_executor subtasks for the given run rows."""
    # Use v2 executor based on RUNNER_VERSION setting
    executor = run_executor_v2 if settings.RUNNER_VERSION == "v2" else run_executor
    return [executor.s(str(r.id)).apply_async(queue="runs") for r in runs]


def _refresh_and_any_failed(db: Any, runs: List[Any]) -> bool:
    """Refresh run rows and detect failures."""
    failed = False
    for r in runs:
        db.refresh(r)
        if r.status == RunStatus.failed:
            failed = True
    return failed


# ─────────────────────────── orchestrator task ───────────────────────
@shared_task(
    name="suite_orchestrator",
    queue="suite_runs",
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_kwargs={"max_retries": 3},
)
def suite_orchestrator(suite_run_id: str) -> Dict[str, Any]:
    """Main entry – either execute existing child-runs or build them on the fly."""
    logger.info("Suite orchestrator started", category=LogCategory.WORKER)
    with SessionLocal() as db:  # <-- ensures rollback/close automatically
        suite_run: Optional[SuiteRun] = (
            db.query(SuiteRun).filter(SuiteRun.id == suite_run_id).first()
        )
        if not suite_run:
            logger.error(
                "Suite run not found - aborting",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
            )
            return {"status": "error", "error": "suite_run_not_found"}

        # Idempotency guard
        if suite_run.status != RunStatus.queued:
            logger.warning(
                "Suite run already started - skipping",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
                status=suite_run.status.value,
            )
            return {"status": suite_run.status.value}

        # Import Run model
        from backend.app.features.runs.models import Run

        logger.info(
            "Started processing suite",
            category=LogCategory.WORKER,
            suite_run_id=suite_run_id,
        )
        logger.info(
            "Found tests in suite",
            category=LogCategory.WORKER,
            suite_run_id=suite_run_id,
            test_count=len(suite_run.suite.tests) if suite_run.suite else 0,
        )

        # Log scenario table info
        scenario_rows = list(getattr(suite_run, "scenario_rows", []))
        logger.info(
            "Found scenario rows in suite run",
            category=LogCategory.WORKER,
            suite_run_id=suite_run_id,
            scenario_count=len(scenario_rows),
        )
        for idx, scenario in enumerate(scenario_rows):
            logger.info(
                "Processing scenario",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
                scenario_idx=idx,
                scenario_name=getattr(scenario, "name", "NO_NAME"),
                scenario_data=getattr(scenario, "data", {}),
            )

        # ────────────────────────────────────────────────────────────────
        # Determine whether we can use fast path A
        # ────────────────────────────────────────────────────────────────
        has_precreated_runs = bool(suite_run.runs)
        # runs_have_scenario_data = (
        #     has_precreated_runs
        #     and all(r.scenario_data is not None for r in suite_run.runs)
        # )
        runs_have_scenario_data = has_precreated_runs and all(
            r.scenario_data and len(r.scenario_data) > 0 for r in suite_run.runs
        )

        use_fast_path = has_precreated_runs and runs_have_scenario_data

        logger.info(
            "Suite execution path selection",
            category=LogCategory.WORKER,
            suite_run_id=suite_run_id,
            has_precreated_runs=has_precreated_runs,
            runs_have_scenario_data=runs_have_scenario_data,
            use_fast_path=use_fast_path,
        )

        if use_fast_path:
            logger.warning(
                "Using FAST PATH - suite variables may not work correctly",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
                note="All tests start simultaneously",
            )
        else:
            logger.info(
                "Using SLOW PATH - suite variables should work correctly",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
                note="Sequential execution",
            )
        # -----------------------------------------------------------------

        # -----------------------------------------------------------------
        # Fast path A – child runs already exist *and* contain scenario data
        # -----------------------------------------------------------------
        if use_fast_path:
            logger.info(
                "Pre-created child runs found",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
                run_count=len(suite_run.runs),
            )

            update_suite_run(
                db,
                suite_run_id,
                SuiteRunUpdate(status=RunStatus.running, started_at=datetime.utcnow()),
            )

            # Use appropriate executor based on RUNNER_VERSION
            executor = (
                run_executor_v2 if settings.RUNNER_VERSION == "v2" else run_executor
            )
            tasks = [executor.s(str(r.id)) for r in suite_run.runs]
            chord(tasks)(suite_run_completion_callback.s(suite_run_id))
            return {
                "status": "running",
                "suite_run_id": suite_run_id,
                "child_run_count": len(suite_run.runs),
                "message": "Using existing runs – executing in parallel",
            }

        # -----------------------------------------------------------------
        # Re-generate runs if either
        #   • no runs existed, or
        #   • they existed but lacked scenario data
        # -----------------------------------------------------------------
        if has_precreated_runs and not runs_have_scenario_data:
            logger.info(
                "Pre-created runs missing scenario data - rebuilding",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
            )
            # Delete stale runs
            run_ids = [r.id for r in suite_run.runs]
            db.execute(delete(Run).where(Run.id.in_(run_ids)))
            db.commit()
            suite_run.runs = []  # refresh relationship

        # -----------------------------------------------------------------
        # Slow path B – build an execution plan, create runs level by level
        # -----------------------------------------------------------------
        logger.info(
            "No valid child runs - building execution plan",
            category=LogCategory.WORKER,
            suite_run_id=suite_run_id,
        )
        test_ids = [t.id for t in suite_run.suite.tests]
        logger.info(
            "Test IDs for execution plan",
            category=LogCategory.WORKER,
            test_ids=test_ids,
        )

        # build dependency levels
        try:
            execution_levels = get_execution_plan(db, test_ids)
            logger.info(
                "Execution levels built",
                category=LogCategory.WORKER,
                execution_levels=execution_levels,
            )
            logger.info(
                "Built execution plan",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
                level_count=len(execution_levels),
            )
            for level_idx, level in enumerate(execution_levels, start=1):
                logger.info(
                    "Execution level details",
                    category=LogCategory.WORKER,
                    suite_run_id=suite_run_id,
                    level_idx=level_idx,
                    test_count=len(level),
                    test_ids=[str(tid) for tid in level],
                )
                for tid in level:
                    from backend.app.features.tests.models import TestCase

                    test = db.query(TestCase).filter(TestCase.id == tid).first()
                    logger.info(
                        "Test details in execution plan",
                        category=LogCategory.WORKER,
                        suite_run_id=suite_run_id,
                        test_id=tid,
                        test_name=test.name,
                        auth_module_id=test.auth_module_id,
                    )
        except ValueError as err:
            logger.error(
                "Dependency cycle or error in suite",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
                error=str(err),
            )
            update_suite_run(
                db,
                suite_run_id,
                SuiteRunUpdate(status=RunStatus.failed, ended_at=datetime.utcnow()),
            )
            return {"status": "error", "error": str(err)}

        # mark suite running
        update_suite_run(
            db,
            suite_run_id,
            SuiteRunUpdate(status=RunStatus.running, started_at=datetime.utcnow()),
        )
        # organization_id = suite_run.

        failed = False
        all_runs: List[Any] = []

        for level_num, level_test_ids in enumerate(execution_levels, start=1):
            logger.info(
                "Executing test level",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
                level_num=level_num,
                test_count=len(level_test_ids),
            )

            level_runs = []

            # Iterate over every scenario defined for this suite run.
            # Relationship is called scenario_rows, not scenarios.
            scenarios = (
                list(getattr(suite_run, "scenario_rows", []))
                if hasattr(suite_run, "scenario_rows")
                else []
            )
            if not scenarios:  # run the tests once if no scenario rows
                scenarios = [None]

            for scenario_idx, scenario in enumerate(scenarios):
                for tid in level_test_ids:
                    version = get_latest_test_version(db, tid)
                    if not version:
                        logger.warning(
                            "Test has no version - marking failed",
                            category=LogCategory.WORKER,
                            test_id=tid,
                        )
                        failed = True
                        continue

                    # Log scenario data being set
                    scenario_name = scenario.name if scenario else None
                    scenario_data = scenario.data if scenario else None

                    logger.info(
                        "Creating run for test",
                        category=LogCategory.WORKER,
                        suite_run_id=suite_run_id,
                        test_id=tid,
                        scenario_idx=scenario_idx if scenario else None,
                        scenario_name=scenario_name,
                        scenario_data=scenario_data,
                    )

                    run = create_run(
                        db,
                        RunCreate(
                            organization_id=suite_run.suite.organization_id,
                            test_version_id=version.id,
                            suite_run_id=suite_run_id,
                            trigger=RunTrigger.manual,
                            user_id=suite_run.created_by_id,
                            status=RunStatus.queued,
                            # ─────── scenario metadata ───────
                            scenario_index=scenario_idx if scenario else None,
                            scenario_name=scenario_name,
                            scenario_data=scenario_data,
                            # ─────────────────────────────────
                        ),
                    )
                    level_runs.append(run)
                    all_runs.append(run)

                    # Verify what was actually saved
                    logger.info(
                        "Created run with scenario data",
                        category=LogCategory.WORKER,
                        suite_run_id=suite_run_id,
                        run_id=run.id,
                        scenario_data=run.scenario_data,
                    )

            # fire subtasks for this level in parallel & wait
            logger.info(
                "Launching runs for level",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
                run_count=len(level_runs),
                level_num=level_num,
            )
            async_results = _launch_parallel(level_runs)
            logger.info(
                "Launched async tasks - waiting for completion",
                category=LogCategory.WORKER,
                suite_run_id=suite_run_id,
                task_count=len(async_results),
            )
            # we block; if you have a lot of long-running tests feel free to tune timeout
            for r, ar in zip(level_runs, async_results):
                try:
                    ar.get(disable_sync_subtasks=False)  # don't raise for RETRY etc.
                except Exception as e:
                    logger.error(
                        "Run raised exception during get",
                        category=LogCategory.WORKER,
                        run_id=r.id,
                        error=str(e),
                    )
                    r.status = RunStatus.failed
                    r.ended_at = datetime.utcnow()
                    db.commit()

            # check each run outcome
            if _refresh_and_any_failed(db, level_runs):
                failed = True

                logger.info(
                    "Stop on failure hit - aborting further levels",
                    category=LogCategory.WORKER,
                    suite_run_id=suite_run_id,
                )
                break

        # suite completion bookkeeping
        final_status = RunStatus.failed if failed else RunStatus.completed
        update_suite_run(
            db,
            suite_run_id,
            SuiteRunUpdate(
                status=final_status,
                ended_at=datetime.utcnow(),
                duration_ms=lambda s: int(
                    (s.ended_at - s.started_at).total_seconds() * 1000
                ),
                tests_total=len(all_runs),
                tests_passed=sum(
                    1 for r in all_runs if r.status == RunStatus.completed
                ),
                tests_failed=sum(1 for r in all_runs if r.status == RunStatus.failed),
            ),
        )

        logger.info(
            "Suite finished",
            category=LogCategory.WORKER,
            suite_run_id=suite_run_id,
            final_status=final_status.value,
        )

        # Trigger suite notifications
        logger.info(
            "Triggering suite notifications",
            category=LogCategory.WORKER,
            suite_run_id=suite_run_id,
        )
        send_suite_failure_notifications.delay(suite_run_id)

        return {"status": final_status.value, "suite_run_id": suite_run_id}


# ─────────────────────── completion callback (fast path A) ────────────
@shared_task(
    name="suite_run_completion_callback",
    queue="suite_runs",
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_kwargs={"max_retries": 3},
)
def suite_run_completion_callback(
    task_results: List[Any], suite_run_id: str
) -> Dict[str, Any]:
    """Aggregates child-run results when we used a Celery chord."""
    with SessionLocal() as db:
        failed = any(
            r.get("status") in {"failed", "error"}
            for r in task_results
            if isinstance(r, dict)
        )
        final_status = RunStatus.failed if failed else RunStatus.completed

        update_suite_run(
            db,
            suite_run_id,
            SuiteRunUpdate(status=final_status, ended_at=datetime.utcnow()),
        )
        logger.info(
            "Suite chord callback - updating status",
            category=LogCategory.WORKER,
            suite_run_id=suite_run_id,
            final_status=final_status.value,
        )

        # Trigger suite notifications
        logger.info(
            "Triggering notifications from chord callback",
            category=LogCategory.WORKER,
            suite_run_id=suite_run_id,
        )
        send_suite_failure_notifications.delay(suite_run_id)

        return {"status": final_status.value, "suite_run_id": suite_run_id}
