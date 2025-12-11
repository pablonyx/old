# Run executor task will be implemented here
# import left intentionally blank – Celery app is instantiated in backend.app.tasks.__init__

import asyncio
import json
import os
import shutil
import tempfile
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import aiohttp
from celery import shared_task
from celery.exceptions import SoftTimeLimitExceeded
from sqlalchemy.orm import Session

from backend.app.core.async_utils import run_async_in_sync
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.config import settings
from backend.app.core.schemas import StepStatus
from backend.app.db.session import SessionLocal
from backend.app.features.files.service import create_presigned_download_url
from backend.app.features.metrics.prometheus import (
    increment_step_status,
    observe_run_duration,
)
from backend.app.features.runs.crud import (
    create_step_result,
    get_run,
)
from backend.app.features.runs.models import RunStatus, StepResult
from backend.app.features.runs.schemas import StepResultCreate
from backend.app.features.runs.service import (
    get_auth_context_for_test,
    save_browser_context,
    should_run_auth_module,
)
from backend.app.features.tests.crud import get_latest_test_version
from backend.app.features.tests.models import (
    ExecutionMode,
    Step,
    StepType,
    TestCase,
    TestVersion,
)
from backend.app.tasks.types import RunExecutorResult

if settings.LOCAL_DEV:
    from runner.launcher_v2 import launch as runner_launch
else:
    from backend.app.tasks.ecs_launcher_sync_v2 import launch as runner_launch

from backend.app.core.events.execution import (
    ExecutionCompletedEvent,
    ExecutionStartedEvent,
    StepCommandEvent,
    StepCompletedEvent,
    StepStartedEvent,
)
from backend.app.features.runs.execution_state import (
    ExecutionState,
    StepExecutionState,
    set_execution_state,
    update_step_state,
)
from backend.app.generated.compiler import compile as compile_step
from backend.app.shared.ws_manager_sync import publish_to_run_sync

logger = get_logger(__name__)

# ---------------------------------------------------------------------------
# NOTE: This first production version does *not* yet drive a real browser.
# It moves the Run through the full state-machine and records StepResult rows
# so that the UI and metrics start lighting up.  The integration with
# container_manager / agent.js will be added in the next iteration.
# ---------------------------------------------------------------------------


async def expand_step_modules(
    steps: List[Step], db: Session, org_id: int, depth: int = 0
) -> List[Step]:
    """Recursively expand STEP_MODULE steps into their constituent steps."""
    if depth > 5:  # Prevent infinite recursion
        raise ValueError("Step module nesting depth exceeded")

    expanded_steps = []

    for step in steps:
        if step.type == StepType.STEP_MODULE:
            # Extract module test ID from payload
            module_test_id = step.payload.get("module_test_id")
            if not module_test_id:
                logger.error(
                    "STEP_MODULE missing module_test_id in payload",
                    category=LogCategory.TEST_EXECUTION,
                )
                continue

            # Load the module test's steps
            from backend.app.features.tests import crud as test_crud

            module_version = test_crud.get_latest_test_version(db, module_test_id)
            if not module_version:
                logger.error(
                    "No version found for step module test",
                    category=LogCategory.TEST_EXECUTION,
                    module_test_id=module_test_id,
                )
                continue

            module_steps = test_crud.get_steps(db, module_version.id)

            # Recursively expand any nested step modules
            expanded_module_steps = await expand_step_modules(
                module_steps, db, org_id, depth + 1
            )

            # Add the expanded steps
            expanded_steps.extend(expanded_module_steps)
        else:
            # Regular step, add as-is
            expanded_steps.append(step)

    return expanded_steps


def expand_compiled_ai_steps(steps: List[Step]) -> List[Step]:
    """Expand AI_NL steps in compiled mode into their cached substeps."""
    expanded_steps = []

    for step in steps:
        if step.type == StepType.AI_NL and step.payload:
            mode = step.payload.get("mode", "ai")
            cached_substeps = step.payload.get("cachedSubsteps", [])

            # If in compiled mode with cached substeps, expand them
            if mode == "compiled" and cached_substeps:
                logger.info(
                    "Expanding AI_NL step in compiled mode",
                    category=LogCategory.AI,
                    step_id=step.id,
                    cached_substeps_count=len(cached_substeps),
                )
                logger.info(
                    "AI_NL step title", category=LogCategory.AI, title=step.title
                )
                logger.info(
                    "AI_NL cached substeps",
                    category=LogCategory.AI,
                    substeps=[
                        s.get("verb", "UNKNOWN")
                        for s in cached_substeps
                        if isinstance(s, dict)
                    ],
                )

                # Create Step objects from cached substeps
                for idx, substep in enumerate(cached_substeps):
                    if isinstance(substep, dict) and "verb" in substep:
                        logger.info(
                            "Processing AI_NL substep",
                            category=LogCategory.AI,
                            index=idx,
                            verb=substep.get("verb"),
                            reasoning_preview=substep.get("reasoning", "")[:50],
                        )
                        # Create a new Step from the cached substep
                        from backend.app.features.tests.models import Step as StepModel

                        # Map verb to StepType (you may need to adjust this mapping)
                        step_type_mapping = {
                            "CLICK": StepType.CLICK,
                            "TYPE": StepType.TYPE,
                            "NAVIGATE": StepType.NAVIGATE,
                            "GOTO": StepType.NAVIGATE,
                            "WAIT": StepType.WAIT,
                            "WAIT_FOR_URL": StepType.WAIT_FOR_URL,
                            "ELEMENT_CHECK": StepType.ELEMENT_CHECK,
                            "AI_ASSERTION": StepType.AI_ASSERTION,
                            "JS_ASSERT": StepType.JS_ASSERT,
                            "PAGE_CHECK": StepType.PAGE_CHECK,
                            "STORE": StepType.STORE,
                            # Add more mappings as needed
                        }

                        step_type = step_type_mapping.get(
                            substep["verb"].upper(), StepType.CLICK  # Default fallback
                        )

                        # Create the expanded step
                        expanded_step = StepModel(
                            id=f"{step.id}_expanded_{idx}",
                            version_id=step.version_id,
                            order=step.order + idx * 0.1,  # Maintain ordering
                            type=step_type,
                            payload={
                                **substep.get("args", {}),
                                "title": substep.get(
                                    "reasoning", f"AI generated: {substep['verb']}"
                                ),
                                "_from_ai_cache": True,
                                "_parent_step_id": step.id,
                            },
                        )
                        expanded_steps.append(expanded_step)
                        logger.info(
                            "Created expanded AI_NL step",
                            category=LogCategory.AI,
                            step_id=expanded_step.id,
                            step_type=expanded_step.type,
                            order=expanded_step.order,
                        )

                # DO NOT include the original AI_NL step when we've expanded it
                logger.info(
                    "Not including original AI_NL step since it was expanded",
                    category=LogCategory.AI,
                    step_id=step.id,
                )
            else:
                # If no cached substeps or not in compiled mode, keep original
                logger.info(
                    "Keeping original AI_NL step",
                    category=LogCategory.AI,
                    step_id=step.id,
                    mode=mode,
                    has_cached=bool(cached_substeps),
                )
                expanded_steps.append(step)
        else:
            # Not an AI_NL step, keep as-is
            expanded_steps.append(step)

    logger.info(
        "AI_NL expansion complete",
        category=LogCategory.AI,
        steps_before=len(steps),
        steps_after=len(expanded_steps),
    )
    return expanded_steps


async def download_test_files(
    test_case: TestCase, org_id: int, db: Session
) -> Optional[str]:
    """Download test files to a temporary directory for mounting into runner."""
    if not test_case.file_references:
        return None

    # Create temp directory for this run
    temp_dir = tempfile.mkdtemp(prefix=f"test-files-{test_case.id}-")
    # logger.info(f"Run {test_case.id}: Downloading {len(test_case.file_references)} files to {temp_dir}")

    async with aiohttp.ClientSession() as session:
        for ref in test_case.file_references:
            file = ref.file
            try:
                download_url = create_presigned_download_url(file.s3_key)

                async with session.get(download_url) as response:
                    if response.status == 200:
                        file_path = os.path.join(temp_dir, file.file_name)
                        with open(file_path, "wb") as f:
                            f.write(await response.read())
                        # logger.info(f"Downloaded {file.file_name} ({file.size_bytes} bytes)")
                    # else:
                    # logger.error(f"Failed to download {file.file_name}: HTTP {response.status}")
            except Exception:
                pass
                # logger.error(f"Error downloading {file.file_name}: {e}")

    return temp_dir


@shared_task(
    queue="runs",
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_kwargs={"max_retries": 3},
)
def run_executor(run_id: str) -> RunExecutorResult:
    """Background Celery task that takes a single Run row from *queued* to
    *running* → *completed/failed* while creating a StepResult for each test
    step.  For now we **simulate** execution so we can unblock the rest of the
    pipeline and UI.
    """
    test_files_dir: Optional[str] = None

    db = SessionLocal()
    logger = get_logger(__name__)

    try:
        logger.info("Run task started", category=LogCategory.WORKER, run_id=run_id)
        run = get_run(db, run_id)
        if not run:
            logger.error(
                "Run not found - aborting", category=LogCategory.WORKER, run_id=run_id
            )
            return RunExecutorResult(
                status="error",
                run_id=run_id,
                error="run_not_found",
                error_detail=None,
                duration=None,
                steps_executed=None,
            )

        # Ignore if the run has already been processed (idempotency)
        if run.status != RunStatus.queued:
            logger.warning(
                "Run already in progress - skipping",
                category=LogCategory.WORKER,
                run_id=run_id,
                status=run.status.value,
            )
            return RunExecutorResult(
                status=run.status.value,
                run_id=run_id,
                error=None,
                error_detail=None,
                duration=None,
                steps_executed=None,
            )

        # Mark running
        run.status = RunStatus.running
        run.started_at = datetime.now(timezone.utc)
        db.add(run)
        db.commit()

        # ------------------------------------------------------------------
        # Fetch test steps + spin up browser runner
        # ------------------------------------------------------------------
        tv: Optional[TestVersion] = run.test_version

        if not tv:
            logger.error(
                "Run has no attached TestVersion",
                category=LogCategory.WORKER,
                run_id=run_id,
            )
            run.status = RunStatus.failed
            run.ended_at = datetime.now(timezone.utc)
            db.commit()
            return RunExecutorResult(
                status="failed",
                run_id=run_id,
                error="no_test_version",
                error_detail="Run has no attached TestVersion",
                duration=None,
                steps_executed=0,
            )

        # Check if this is a natural language test
        test_case = tv.test_case
        if test_case and test_case.execution_mode == ExecutionMode.natural_language:
            logger.info(
                "Executing natural language test",
                category=LogCategory.AI,
                run_id=run_id,
            )

            # Import and run the natural language executor
            from backend.app.tasks.nl_executor import run_nl_test_with_runner

            # Execute the natural language test
            # Check if the test has an auth module configured
            has_auth = test_case.auth_module_id is not None

            # Get base URL for the test
            base_url = None
            if test_case.suite and test_case.suite.base_url:
                base_url = test_case.suite.base_url.url

            # Launch runner and execute NL test
            result = run_async_in_sync(
                run_nl_test_with_runner(run, test_case, run_id, base_url, has_auth)
            )

            # Create step results for each individual step executed by the agent
            steps = result.get("steps", [])
            iteration_history = result.get("iteration_history", [])
            logger.info(
                f"Run {run_id}: Creating step results for {len(steps)} NL test steps with {len(iteration_history)} iterations"
            )

            # Create a map of step to iteration for reasoning lookup
            step_to_iteration = {}
            for iteration in iteration_history:
                # Each iteration may have test_steps_added
                if isinstance(iteration, dict) and "test_steps_added" in iteration:
                    for added_step in iteration["test_steps_added"]:
                        # Match by step type and description
                        step_key = f"{added_step.get('type')}:{added_step.get('description', '')}"
                        step_to_iteration[step_key] = iteration

            for idx, step in enumerate(steps):
                # Skip bug report steps - they're not actual test steps
                if step.get("type") == "BUG_REPORT":
                    continue

                # Generate a unique action_id for this step
                action_id = f"nl-step-{uuid.uuid4()}"

                # Extract step description - check multiple possible fields
                step_description = (
                    step.get("title")
                    or step.get("description")
                    or f"{step.get('type', 'Unknown')} step"
                )

                # All NL test steps are considered passed unless the overall test failed
                # This is because the agent doesn't track individual step failures
                step_status = StepStatus.PASSED

                # Look up the iteration that created this step
                step_key = f"{step.get('type')}:{step.get('description', '')}"
                iteration = step_to_iteration.get(step_key, {})

                # Build enhanced metadata (keeping for backward compatibility)
                meta_data = {
                    "step_data": step,
                    "tool_used": iteration.get("tool_used", ""),
                }

                # Add exploration actions that led to this step
                if iteration.get("exploration_actions"):
                    meta_data["exploration_before_step"] = iteration[
                        "exploration_actions"
                    ]

                # Calculate duration_ms
                started_at = run.started_at  # We don't have individual timings
                ended_at = datetime.now(timezone.utc)
                duration_ms = (
                    int((ended_at - started_at).total_seconds() * 1000)
                    if started_at
                    else None
                )

                create_step_result(
                    db,
                    StepResultCreate(
                        run_id=run.id,
                        order=idx,
                        action_id=action_id,
                        description=step_description,
                        status=step_status,
                        error_message=None,  # Individual steps don't have errors in NL tests
                        error_details=meta_data if meta_data["step_data"] else None,
                        # Use new dedicated fields for NL metadata
                        agent_reasoning=iteration.get("agent_reasoning", ""),
                        is_nl_generated=True,
                        iteration_number=iteration.get("iteration_number", 0),
                        started_at=started_at,
                        ended_at=ended_at,
                        duration_ms=duration_ms,
                    ),
                )

            # Create final synthetic step result for the NL agent verdict
            sr_status = StepStatus.PASSED if result["success"] else StepStatus.FAILED
            # Generate a unique action_id for this NL verdict
            verdict_action_id = f"nl-verdict-{uuid.uuid4()}"

            # The verdict step is always the last step
            verdict_order = len(steps)

            # Calculate duration_ms
            started_at = run.started_at
            ended_at = datetime.now(timezone.utc)
            duration_ms = (
                int((ended_at - started_at).total_seconds() * 1000)
                if started_at
                else None
            )

            create_step_result(
                db,
                StepResultCreate(
                    run_id=run.id,
                    order=verdict_order,
                    action_id=verdict_action_id,
                    description=result.get(
                        "summary", "Natural language test execution verdict"
                    ),
                    status=sr_status,
                    error_message=result.get("error"),
                    error_details={"nl_result": result}
                    if result.get("error")
                    else None,
                    started_at=started_at,
                    ended_at=ended_at,
                    duration_ms=duration_ms,
                ),
            )

            # Update run status
            run.status = RunStatus.completed if result["success"] else RunStatus.failed
            run.ended_at = datetime.now(timezone.utc)
            db.commit()

            # Calculate duration if we have both timestamps
            duration_ms = None
            if run.started_at and run.ended_at:
                duration = run.ended_at - run.started_at
                duration_ms = int(duration.total_seconds() * 1000)
                run.duration_ms = duration_ms
                db.commit()

            # Record metrics
            if duration_ms is not None:
                observe_run_duration(duration_ms, run.trigger.value, run.status.value)

            # Set artifact URLs for NL tests
            try:
                s3_bucket = settings.S3_BUCKET
                s3_prefix = f"runs/{run_id}"

                run.logs_url = f"s3://{s3_bucket}/{s3_prefix}/console.ndjson.gz"
                run.network_url = f"s3://{s3_bucket}/{s3_prefix}/network.har.gz"
                run.artefacts_url = f"s3://{s3_bucket}/{s3_prefix}/manifest.json"
                run.frames_url = f"s3://{s3_bucket}/{s3_prefix}/frames"
                run.timeline_url = f"s3://{s3_bucket}/{s3_prefix}"
                run.rrweb_url = f"s3://{s3_bucket}/{s3_prefix}/rrweb.ndjson.gz"

                db.commit()
                logger.info(
                    "Run %s: NL test artifacts will be available at %s",
                    run_id,
                    run.artefacts_url,
                )
            except Exception as e:
                logger.error("Failed to set NL test artifact URLs: %s", e)

            return RunExecutorResult(
                status=run.status.value,
                run_id=run_id,
                error=None,
                error_detail=None,
                duration=duration_ms / 1000.0 if duration_ms else None,
                steps_executed=len(steps),
            )

        # Continue with normal step-based execution
        test_steps: List[Step] = (
            db.query(Step).filter(Step.version_id == tv.id).order_by(Step.order).all()
        )

        # Initialize steps variable with test_steps
        steps = test_steps

        # ─── handle auth module with browser context ──────────────────────────
        auth_context = None
        auth_module_test = None

        if tv.test_case and tv.test_case.auth_module_id:
            # Get the auth module test case for its configuration
            auth_module_test = (
                db.query(TestCase)
                .filter(TestCase.id == tv.test_case.auth_module_id)
                .first()
            )

            # Check if we should run auth module or reuse existing context
            if should_run_auth_module(db, tv.test_case.id):
                # Need to run auth module - keep existing behavior for now
                auth_tv = get_latest_test_version(db, tv.test_case.auth_module_id)
                if auth_tv:
                    auth_steps = (
                        db.query(Step)
                        .filter(Step.version_id == auth_tv.id)
                        .order_by(Step.order)
                        .all()
                    )
                    # Mark these steps as auth module steps for later context saving
                    test_steps = auth_steps + test_steps
            else:
                # Reuse existing auth context
                auth_context = get_auth_context_for_test(db, tv.test_case.id)

        logger.info(
            "Run %s: loaded test version %s with %d steps", run_id, tv.id, len(steps)
        )

        # Expand any STEP_MODULE steps before execution
        try:
            expanded_steps = run_async_in_sync(
                expand_step_modules(test_steps, db, run.organization_id)
            )
            if len(expanded_steps) != len(test_steps):
                logger.info(
                    "Run %s: expanded %d steps to %d steps (step modules expanded)",
                    run_id,
                    len(test_steps),
                    len(expanded_steps),
                )

                test_steps = expanded_steps
        except Exception as e:
            logger.error("Run %s: Failed to expand step modules: %s", run_id, e)
            # Continue with unexpanded steps rather than failing the run

        # DO NOT expand AI_NL steps - let the runner handle compiled execution
        # The runner will execute cached substeps directly when mode='compiled'
        logger.info(
            f"[AI_NL_RUN] Run {run_id}: Checking for AI_NL steps (will NOT expand)"
        )
        for idx, step in enumerate(steps):
            if step.type == StepType.AI_NL:
                mode = step.payload.get("mode", "ai") if step.payload else "ai"
                cached_count = (
                    len(step.payload.get("cachedSubsteps", [])) if step.payload else 0
                )
                logger.info(
                    f"[AI_NL_RUN] Step {idx}: AI_NL step found - mode={mode}, cached_substeps={cached_count}"
                )
                logger.info(
                    "[AI_NL_RUN] AI_NL step will be executed by runner (no backend expansion)"
                )

        # COMMENTED OUT: Backend expansion causes duplicate execution
        # The runner handles compiled AI_NL steps by executing cached substeps
        # try:
        #     ai_expanded_steps = expand_compiled_ai_steps(steps)
        #     if len(ai_expanded_steps) != len(steps):
        #         logger.info(
        #             "[AI_NL_RUN] Run %s: expanded %d steps to %d steps (AI compiled steps expanded)",
        #             run_id,
        #             len(steps),
        #             len(ai_expanded_steps),
        #         )
        #         logger.info(f"[AI_NL_RUN] After expansion step types: {[s.type for s in ai_expanded_steps]}")
        #         steps = ai_expanded_steps
        #     else:
        #         logger.info(f"[AI_NL_RUN] Run {run_id}: No AI steps were expanded")
        # except Exception as e:
        #     logger.error("[AI_NL_RUN] Run %s: Failed to expand AI compiled steps: %s", run_id, e)
        #     # Continue with unexpanded steps rather than failing the run

        # Check for PENDING steps
        pending_steps = [s for s in steps if s.type == StepType.PENDING]
        if pending_steps:
            logger.error(
                "Run %s: found %d PENDING steps - aborting run",
                run_id,
                len(pending_steps),
            )
            run.status = RunStatus.failed
            run.ended_at = datetime.now(timezone.utc)
            db.commit()
            return RunExecutorResult(
                status="failed",
                run_id=run_id,
                error="test_has_pending_steps",
                error_detail=f"Cannot execute test with {len(pending_steps)} uncompiled step(s)",
                duration=None,
                steps_executed=0,
            )

        # Priority: explicit override → environment → test-level default (with dev branch support)
        execution_base_url: Optional[str] = None

        # Check if this is a dev branch test running locally
        if tv.test_case:
            from backend.app.features.tests.execution_context import (
                TestExecutionContext,
            )

            # Determine environment - local if no environment specified
            environment = "local" if not run.environment else "production"

            # Get git branch from ci_meta if available
            git_branch = None
            if run.ci_meta and isinstance(run.ci_meta, dict):
                git_branch = run.ci_meta.get("git_branch")

            # Create execution context
            exec_context = TestExecutionContext(
                test=tv.test_case, environment=environment, git_branch=git_branch
            )

            # Check if dev override should be used
            if exec_context.should_use_dev_override():
                execution_base_url = exec_context.get_execution_base_url()
                logger.info(
                    "Run %s: Using dev override URL: %s", run_id, execution_base_url
                )

        # If not using dev override, use normal priority
        if not execution_base_url and run.ci_meta and isinstance(run.ci_meta, dict):
            execution_base_url = run.ci_meta.get("execution_base_url_override") or None
            logger.debug(
                "Run %s: CI override execution_base_url: %s", run_id, execution_base_url
            )

        if (
            not execution_base_url
            and run.environment
            and run.environment.execution_base_url
        ):
            execution_base_url = (
                run.environment.execution_base_url
            )  # This is already a string
            logger.debug(
                "Run %s: Environment execution_base_url: %s", run_id, execution_base_url
            )

        if (
            not execution_base_url
            and tv.test_case
            and tv.test_case.suite
            and tv.test_case.suite.base_url
        ):
            try:
                execution_base_url = (
                    tv.test_case.suite.base_url.url
                )  # Extract URL string from BaseUrl object
                logger.debug(
                    "Run %s: TestCase execution_base_url: %s",
                    run_id,
                    execution_base_url,
                )
            except AttributeError as e:
                logger.error(
                    "Run %s: Failed to extract URL from BaseUrl object: %s", run_id, e
                )
                logger.error(
                    "Run %s: BaseUrl object type: %s",
                    run_id,
                    type(tv.test_case.suite.execution_base_url),
                )

        logger.info("Run %s: using base URL: %s", run_id, execution_base_url or "None")

        # Log suite context information to correlate with suite orchestrator logs
        if run.suite_run_id:
            logger.info(
                "[SUITE CONTEXT] Run %s: Part of suite run %s, scenario_name='%s', scenario_index=%s",
                run_id,
                run.suite_run_id,
                run.scenario_name,
                run.scenario_index,
            )

        # Prepare environment for runner
        env_vars = {}
        if execution_base_url:
            env_vars["BASE_URL"] = execution_base_url

        # Add organization variables
        from backend.app.features.organizations.service import (
            get_organization_variables_for_runner,
        )

        org_vars = get_organization_variables_for_runner(run.organization_id, db) or {}
        if org_vars:
            env_vars.update(org_vars)
            logger.info(
                "Run %s: added %d organization variables to environment",
                run_id,
                len(org_vars),
            )
            logger.info(
                "[VARIABLES] Run %s: Organization variables: %s",
                run_id,
                {
                    k: f"{v[:20]}..." if len(str(v)) > 20 else v
                    for k, v in org_vars.items()
                },
            )

        # Add scenario variables if this run has scenario data
        logger.info(
            "[RUN EXECUTOR] Run %s: Checking scenario data - scenario_name='%s', scenario_index=%s, scenario_data=%s",
            run_id,
            run.scenario_name,
            run.scenario_index,
            run.scenario_data,
        )

        if run.scenario_data:
            logger.info(
                "[RUN EXECUTOR] Run %s: adding scenario variables for scenario '%s'",
                run_id,
                run.scenario_name or f"Scenario {run.scenario_index + 1}",
            )
            logger.info(
                "[RUN EXECUTOR] Run %s: Raw scenario_data from DB: %s",
                run_id,
                run.scenario_data,
            )

            for key, value in run.scenario_data.items():
                str_val = str(value)
                # 1. raw name for the runner
                env_vars[key] = str_val
                # 2. prefixed name in case a test wants to reference it explicitly
                env_vars[f"SCENARIO_{key}"] = str_val

                logger.info(
                    "[RUN EXECUTOR] Run %s: Setting env var '%s' = '%s' and 'SCENARIO_%s' = '%s'",
                    run_id,
                    key,
                    str_val,
                    key,
                    str_val,
                )

            logger.info(
                "[RUN EXECUTOR] Run %s: added %d scenario variables to environment",
                run_id,
                len(run.scenario_data),
            )
        else:
            logger.warning(
                "[RUN EXECUTOR] Run %s: NO scenario data found! This run will not have scenario variables.",
                run_id,
            )

        # Add suite variables if this run is part of a suite
        suite_vars = {}  # Initialize to empty dict
        if run.suite_run_id:
            from backend.app.features.suites.redis_variables import get_suite_variables

            logger.info(
                "[SUITE VARIABLES] Run %s: Attempting to load suite variables for suite_run_id=%s",
                run_id,
                run.suite_run_id,
            )

            try:
                suite_vars = get_suite_variables(run.suite_run_id)
                logger.info(
                    "[SUITE VARIABLES] Run %s: get_suite_variables() returned: %s",
                    run_id,
                    suite_vars,
                )

                if suite_vars:
                    # Add suite variables both with and without SUITE_ prefix
                    # This allows suite variables to override organization variables
                    for key, value in suite_vars.items():
                        # Add unprefixed version to override organization variables
                        env_vars[key] = value
                        # Also keep prefixed version for explicit references
                        env_vars[f"SUITE_{key}"] = value

                        logger.info(
                            "[SUITE VARIABLES] Run %s: Added suite variable '%s' = '%s' (will override org variable if exists)",
                            run_id,
                            key,
                            str(value)[:50] + "..."
                            if len(str(value)) > 50
                            else str(value),
                        )

                    logger.info(
                        "Run %s: added %d suite variables from suite run %s (will override organization variables)",
                        run_id,
                        len(suite_vars),
                        run.suite_run_id,
                    )
                    logger.info(
                        "[VARIABLES] Run %s: Suite variables: %s",
                        run_id,
                        {
                            k: f"{v[:20]}..." if len(str(v)) > 20 else v
                            for k, v in suite_vars.items()
                        },
                    )
                else:
                    logger.warning(
                        "[SUITE VARIABLES] Run %s: No suite variables found for suite run %s - Redis key may not exist yet",
                        run_id,
                        run.suite_run_id,
                    )
            except Exception as e:
                logger.error(
                    "[SUITE VARIABLES] Run %s: failed to load suite variables: %s",
                    run_id,
                    e,
                )

        # Track log/network artifacts for later S3 upload
        logs_data = []
        network_data = []

        overall_failed = False
        all_commands = []

        # Initialize execution state for real-time monitoring
        test_name = tv.test_case.name if tv.test_case else "Unknown Test"
        execution_state = ExecutionState(
            run_id=run_id,
            status="starting",
            current_step_index=0,
            total_steps=len(steps),
            steps=[
                StepExecutionState(
                    step_id=str(step.id),
                    step_type=step.type.value,
                    description=step.payload.get("description", "")
                    if step.payload
                    else f"{step.type.value} step",
                    status="pending",
                )
                for step in steps
            ],
            started_at=run.started_at,
            updated_at=datetime.now(timezone.utc),
            test_name=test_name,
            execution_mode="regular",
        )

        # Store initial state in Redis
        run_async_in_sync(set_execution_state(run_id, execution_state))

        # Publish execution started event
        publish_to_run_sync(
            run_id,
            ExecutionStartedEvent(
                run_id=run_id,
                total_steps=len(steps),
                test_name=test_name,
                execution_mode="regular",
                timestamp=datetime.now(timezone.utc),
            ).model_dump(),
        )

        def _payload_to_action(step: Step) -> Dict[str, Any]:
            """Translate DB Step payload into DSL Action expected by compiler."""
            base: Dict[str, Any] = {
                "type": step.type.value.upper()
            }  # matches spec verb

            p = step.payload or {}

            if step.type == StepType.CLICK:
                # Support both new playwright format and old targetDescription format
                locator = p.get("playwright", {}).get("locator") or p.get(
                    "targetDescription", ""
                )
                base.update(
                    {
                        "description": p.get("description", ""),
                        "targetDescription": locator,
                        "pressEnter": p.get("pressEnter", False),
                        "cache": p.get("cache", {}),
                    }
                )
                logger.info(
                    f"Run {run_id}: CLICK step {step.id} has locator: {p.get('playwright', {}).get('locator', '')}"
                )
                logger.info(step.__dict__)
                logger.info(p)
            elif step.type == StepType.TYPE:
                # Support both new playwright format and old targetDescription format
                locator = p.get("playwright", {}).get("locator") or p.get(
                    "targetDescription"
                )
                if not locator:
                    raise ValueError(f"TYPE step {step.id} has empty locator")
                opts = p.get("playwright", {}).get("options", {})
                # Get value from payload.value first, then fall back to options.text
                value = p.get("value") or opts.get("text", "")

                logger.info(
                    "[RUN EXECUTOR] Run %s: TYPE step %s - Raw value from payload: '%s'",
                    run_id,
                    step.id,
                    value,
                )

                base.update(
                    {
                        "description": p.get("description", ""),
                        "targetDescription": locator,
                        "value": value,
                        "delay": opts.get("delay"),
                        "replaceContent": opts.get("replaceContent"),
                        "pressEnter": opts.get("pressEnter", False),
                        "cache": p.get("cache", {}),
                    }
                )

                logger.info(
                    "[RUN EXECUTOR] Run %s: TYPE step %s - Sending to runner with value: '%s' (has placeholders: %s)",
                    run_id,
                    step.id,
                    value,
                    "{{" in value if value else False,
                )

            elif step.type == StepType.NAVIGATE:
                base.update(
                    {"description": p.get("description", ""), "url": p.get("url", "")}
                )
            elif step.type == StepType.WAIT_FOR_URL:
                base.update(
                    {
                        "description": p.get("description", ""),
                        "pattern": p.get("pattern", ""),
                        "matcherType": p.get("matcherType", "GLOB"),
                        "timeout": p.get("timeout", 10000),
                    }
                )
            elif step.type == StepType.WAIT:
                base.update(
                    {
                        "description": p.get("description", ""),
                        "duration": p.get("duration", 1000),
                        "useAi": p.get("useAi", False),
                        "condition": p.get("condition", ""),
                    }
                )
            elif step.type == StepType.ELEMENT_CHECK:
                base.update(
                    {
                        "description": p.get("description", ""),
                        "targetDescription": p.get("playwright", {}).get("locator", ""),
                        "assertionType": p.get("assertionType", "EXISTS"),
                        "expectedValue": p.get("expectedValue"),
                        "attributeName": p.get("attributeName"),
                        "elementState": p.get("elementState"),
                    }
                )
            elif step.type == StepType.JS_ASSERT:
                base.update(
                    {
                        "description": p.get("description", ""),
                        "code": p.get("playwright", {})
                        .get("options", {})
                        .get("code", ""),
                        "inBrowser": p.get("inBrowser", True),
                    }
                )
            elif step.type == StepType.AI_ASSERTION:
                base.update(
                    {
                        "description": p.get("description", ""),
                        "assertion": p.get("assertion", ""),
                        "contextType": p.get("contextType", "TEXT"),
                    }
                )
            elif step.type == StepType.PAGE_CHECK:
                base.update(
                    {
                        "description": p.get("description", ""),
                        "value": p.get("value", ""),
                        "caseSensitive": p.get("caseSensitive", False),
                    }
                )
            elif step.type == StepType.NATURAL_LANGUAGE:
                # Check if step is already compiled
                if (
                    p.get("isCompiled")
                    and p.get("compiledType")
                    and p.get("compiledPayload")
                ):
                    try:
                        compiled_payload = json.loads(p.get("compiledPayload", "{}"))
                        base.update(
                            {
                                "description": p.get("description", ""),
                                "compiledType": p.get("compiledType"),
                                "compiledPayload": p.get("compiledPayload"),
                                "isCompiled": True,
                                **compiled_payload,  # Merge in the compiled step's payload
                            }
                        )
                    except (json.JSONDecodeError, TypeError):
                        logger.error(
                            "Run %s: Failed to parse compiled payload for natural language step",
                            run_id,
                        )
                        base.update(
                            {
                                "description": p.get("description", ""),
                                "isCompiled": False,
                                "error": "invalid_compiled_payload",
                            }
                        )
                else:
                    # Step not compiled - check cache synchronously
                    try:
                        # For now, just log that we should check cache
                        # In a future version, we can implement synchronous cache lookup
                        logger.warning(
                            "Run %s: Natural language step not compiled, cache lookup not implemented: %s",
                            run_id,
                            p.get("description", "")[:50],
                        )
                        base.update(
                            {
                                "description": p.get("description", ""),
                                "isCompiled": False,
                                "error": "step_not_compiled_no_cache",
                            }
                        )
                    except Exception as e:
                        logger.error(
                            "Run %s: Error with natural language step: %s", run_id, e
                        )
                        base.update(
                            {
                                "description": p.get("description", ""),
                                "isCompiled": False,
                                "error": "natural_language_error",
                            }
                        )
            elif step.type == StepType.PENDING:
                # PENDING steps should never reach this point due to validation
                logger.error(
                    "Run %s: Encountered PENDING step - this should have been caught earlier",
                    run_id,
                )
                base.update(
                    {
                        "description": p.get("description", ""),
                        "error": "pending_step_not_compiled",
                        "error_detail": "Natural language step must be compiled before running",
                    }
                )
            elif step.type == StepType.STEP_MODULE:
                # STEP_MODULE should be expanded before reaching here
                # But for now, we'll mark it for expansion
                base.update(
                    {
                        "description": p.get("description", ""),
                        "module_test_id": p.get("module_test_id"),
                        "module_params": p.get("params", {}),
                        "_needs_expansion": True,
                    }
                )
            elif step.type == StepType.STORE:
                # accept both new and legacy field names
                var_name = p.get("variableName") or p.get("name") or p.get("varName")
                if not var_name:
                    raise ValueError(f"STORE step {step.id} has no variable name")

                base.update(
                    {
                        "description": p.get("description", ""),
                        "variableName": var_name,  # <- key must match compiler
                        "fallbackValue": p.get("fallbackValue", ""),
                        "javascriptCode": p.get("javascriptCode", ""),
                        "transformation": p.get("transformation", "none"),
                        "extractionMethod": p.get("extractionMethod", "javascript"),
                        "aiPrompt": p.get("aiPrompt", ""),
                    }
                )
            elif step.type == StepType.WAIT_FOR_EMAIL:
                base.update(
                    {
                        "description": p.get("description", ""),
                        "inbox": p.get("inbox", ""),
                        "timeout": p.get("timeout", "60"),
                        "fromAddress": p.get("from", ""),
                        "subject": p.get("subject", ""),
                        "storeAs": p.get("storeAs", "EMAIL_CONTENT"),
                    }
                )
            elif step.type == StepType.EMAIL_EXTRACT:
                base.update(
                    {
                        "description": p.get("description", ""),
                        "emailVariable": p.get("emailVariable", ""),
                        "extractType": p.get("extractType", "text"),
                        "pattern": p.get("pattern", ""),
                        "linkText": p.get("linkText", ""),
                        "storeAs": p.get("storeAs", "EMAIL_VALUE"),
                    }
                )
            elif step.type == StepType.EMAIL_CREATE_INBOX:
                base.update(
                    {
                        "description": p.get("description", ""),
                        "inboxName": p.get("inboxName", ""),
                        "email": p.get("email", ""),  # optional field
                        "storeAs": p.get("storeAs", ""),
                    }
                )
            elif step.type == StepType.AI_NL:
                base.update(
                    {
                        "objective": p.get("objective", ""),
                        "mode": p.get("mode", "ai"),
                        "timeout": p.get("timeout", 30000),
                        "includeVisualContext": p.get("includeVisualContext", True),
                        "verifySuccess": p.get("verifySuccess", False),
                        "successOnAllActions": p.get("successOnAllActions", False),
                        "lockSuccessPath": p.get("lockSuccessPath", False),
                        "cachedSubsteps": p.get("cachedSubsteps", []),
                        "cacheMetadata": p.get("cacheMetadata", {}),
                    }
                )

            return base

        # logger.info("Run %s: preparing commands for %d steps", run_id, len(steps))
        # Prepare all commands upfront
        for idx, step in enumerate(test_steps):
            step_commands = []
            # logger.info(
            #     "Run %s: compiling step %d (type: %s)", run_id, idx, step.type.value
            # )

            action = _payload_to_action(step)
            try:
                low_level_cmds = compile_step(action)
                logger.info(
                    "Run %s: step %d compiled into %d commands",
                    run_id,
                    idx,
                    len(low_level_cmds),
                )

                for cmd_idx, cmd in enumerate(low_level_cmds):
                    action_id = f"step-{step.id}-{idx}-{cmd_idx}-{uuid.uuid4()}"
                    logger.info("EXECUTING DONUT COMMAND ", cmd)

                    # Debug: log the raw command structure
                    # logger.info(f"Run {run_id}: Raw compiled command: {cmd}")

                    # Transform from old format to runner-v2 format
                    # Old format: { "type": "goto", "url": "..." }
                    # New format: { "verb": "goto", "args": { "url": "..." } }
                    if "type" in cmd and "verb" not in cmd:
                        verb = cmd["type"].upper()  # Runner expects uppercase verbs
                        # Extract all fields except 'type' as args
                        args = {k: v for k, v in cmd.items() if k != "type"}

                        cmd_v2 = {
                            "verb": verb,
                            "id": action_id,
                            "args": args,
                            "_step_id": str(step.id),
                            "_step_idx": idx,
                        }
                        # logger.info(f"Run {run_id}: Transformed to v2: {cmd_v2}")
                        step_commands.append(cmd_v2)
                    else:
                        # Fallback: assume it's already in v2 format or different structure
                        # logger.info(
                        #     f"Run {run_id}: Command doesn't have 'type' or already has 'verb', using as-is"
                        # )
                        cmd_with_id = {
                            **cmd,
                            "id": action_id,
                            "_step_id": str(step.id),
                            "_step_idx": idx,
                        }
                        # logger.info(f"Run {run_id}: Command with ID: {cmd_with_id}")
                        step_commands.append(cmd_with_id)

            except Exception as ex:
                import traceback

                traceback.print_exc()
                logger.error(
                    "Run %s: compile failed for step %d (id: %s): %s",
                    run_id,
                    idx,
                    step.id,
                    ex,
                )
                continue

            all_commands.extend(step_commands)

        # ── append SESSION_END sentinel ─────────────────────────────────
        sentinel_id = f"session-end-{uuid.uuid4()}"
        # Use runner-v2 format for consistency
        all_commands.append({"id": sentinel_id, "verb": "SESSION_END", "args": {}})

        # Pre-compute the full set of command IDs expected to be ACK'ed
        expected_ids: set[str] = {cmd["id"] for cmd in all_commands}

        logger.info(
            "Run %s: Expected command IDs to ACK: %s", run_id, list(expected_ids)
        )

        logger.info(
            "Run %s: prepared %d total commands for execution",
            run_id,
            len(all_commands),
        )

        # Extract file information for the runner
        test_files = []
        test_files_dir = None

        if tv.test_case.file_references:
            # Build file metadata
            for ref in tv.test_case.file_references:
                file = ref.file
                test_files.append(
                    {
                        "id": str(file.id),
                        "filename": file.file_name,
                        "content_type": file.content_type,
                        "size": file.size_bytes,
                    }
                )

            # Download files to temp directory
            test_files_dir = run_async_in_sync(
                download_test_files(tv.test_case, run.organization_id, db)
            )
            if test_files_dir:
                logger.info(f"Run {run_id}: Downloaded test files to: {test_files_dir}")

        # Start the container and process events
        try:
            logger.info("Run %s: starting runner process", run_id)
            logger.info(
                "Run %s: Commands to send: %s",
                run_id,
                [(cmd.get("type"), cmd.get("id")) for cmd in all_commands],
            )

            async def process_runner() -> None:
                nonlocal overall_failed
                step_results: Dict[
                    int, Dict[str, Any]
                ] = {}  # Track results by step_idx
                received_ids: set[str] = set()  # Track ACK'ed commands
                logger.info(
                    "Run %s: launching runner with %d commands",
                    run_id,
                    len(all_commands),
                )

                # Build final environment
                final_env = {
                    "BACKEND_URL": settings.BACKEND_URL or "http://localhost:8000",
                    "RUN_ID": run_id,
                    "TEST_ID": str(tv.test_case.id),
                    "TEST_SLUG": tv.test_case.slug,
                    "ORGANIZATION_ID": str(run.organization_id),
                    "SUITE_RUN_ID": run.suite_run_id or "",
                    "TEST_FILES": json.dumps(test_files) if test_files else "[]",
                    "TEST_FILES_DIR": "/test-files" if test_files_dir else "",
                    "AUTH_CONTEXT": json.dumps(auth_context) if auth_context else "",
                    "EXPECTED_REDIRECT_URL": auth_context.get(
                        "expected_redirect_url", ""
                    )
                    if auth_context
                    else (
                        auth_module_test.expected_redirect_url
                        if auth_module_test
                        else ""
                    ),
                    "LOGIN_START_URL": auth_context.get("login_start_url", "")
                    if auth_context
                    else (auth_module_test.login_start_url if auth_module_test else ""),
                    "IS_AUTH_MODULE": "true"
                    if tv.test_case.is_auth_module
                    else "false",
                    # Add AWS credentials for S3 artifact uploads
                    "S3_BUCKET": settings.S3_BUCKET,
                    "AWS_ACCESS_KEY_ID": settings.AWS_ACCESS_KEY_ID,
                    "AWS_SECRET_ACCESS_KEY": settings.AWS_SECRET_ACCESS_KEY,
                    "AWS_REGION": settings.AWS_REGION or "us-east-1",
                    **env_vars,
                }

                # Ensure START_URL is set for warm pool runners so they navigate correctly
                if execution_base_url and "START_URL" not in final_env:
                    final_env["START_URL"] = execution_base_url
                    logger.info(
                        "Run %s: Setting START_URL=%s for initial navigation",
                        run_id,
                        execution_base_url,
                    )

                # Log comprehensive variable summary
                logger.info(
                    "[VARIABLES] ========== VARIABLE SUMMARY FOR RUN %s ==========",
                    run_id,
                )

                # Log system variables
                logger.info("[VARIABLES] Run %s: System variables:", run_id)
                system_vars = {
                    "BACKEND_URL": final_env.get("BACKEND_URL"),
                    "RUN_ID": final_env.get("RUN_ID"),
                    "TEST_ID": final_env.get("TEST_ID"),
                    "TEST_SLUG": final_env.get("TEST_SLUG"),
                    "ORGANIZATION_ID": final_env.get("ORGANIZATION_ID"),
                    "SUITE_RUN_ID": final_env.get("SUITE_RUN_ID"),
                    "BASE_URL": execution_base_url,
                    "START_URL": final_env.get("START_URL"),
                }
                for k, v in system_vars.items():
                    if v:
                        logger.info("[VARIABLES]   %s = %s", k, v)

                # Log user-defined variables by source
                logger.info("[VARIABLES] Run %s: User-defined variables:", run_id)

                # Track which variables were overridden
                overrides = []

                # Show organization variables
                if org_vars:
                    logger.info(
                        "[VARIABLES]   From Organization (%d vars):", len(org_vars)
                    )
                    for k, v in sorted(org_vars.items()):
                        truncated = f"{v[:50]}..." if len(str(v)) > 50 else v
                        logger.info("[VARIABLES]     %s = %s", k, truncated)

                # Show scenario variables and what they override
                if run.scenario_data:
                    logger.info(
                        "[VARIABLES]   From Scenario '%s' (%d vars):",
                        run.scenario_name or f"Scenario {run.scenario_index + 1}",
                        len(run.scenario_data),
                    )
                    for k, v in sorted(run.scenario_data.items()):
                        truncated = f"{v[:50]}..." if len(str(v)) > 50 else v
                        if org_vars and k in org_vars:
                            overrides.append(f"{k} (org→scenario)")
                        logger.info("[VARIABLES]     %s = %s", k, truncated)
                        logger.info("[VARIABLES]     SCENARIO_%s = %s", k, truncated)

                # Show suite variables and what they override
                if run.suite_run_id and suite_vars:
                    logger.info("[VARIABLES]   From Suite (%d vars):", len(suite_vars))
                    for k, v in sorted(suite_vars.items()):
                        truncated = f"{v[:50]}..." if len(str(v)) > 50 else v
                        override_sources = []
                        if org_vars and k in org_vars:
                            override_sources.append("org")
                        if run.scenario_data and k in run.scenario_data:
                            override_sources.append("scenario")
                        if override_sources:
                            overrides.append(
                                f"{k} ({','.join(override_sources)}→suite)"
                            )
                        logger.info("[VARIABLES]     %s = %s", k, truncated)
                        logger.info("[VARIABLES]     SUITE_%s = %s", k, truncated)
                elif run.suite_run_id:
                    logger.warning(
                        "[VARIABLES]   From Suite: No variables found (may not be set yet or Redis issue)"
                    )
                    logger.info("[VARIABLES]   Suite Run ID: %s", run.suite_run_id)

                # Show overrides summary
                if overrides:
                    logger.info("[VARIABLES] Run %s: Variable overrides:", run_id)
                    for override in overrides:
                        logger.info("[VARIABLES]   %s", override)

                # Log final count
                user_var_count = len(
                    [
                        k
                        for k in final_env.keys()
                        if k not in system_vars.keys()
                        and k
                        not in [
                            "AWS_SECRET_ACCESS_KEY",
                            "AWS_ACCESS_KEY_ID",
                            "AUTH_CONTEXT",
                            "TEST_FILES",
                            "TEST_FILES_DIR",
                            "EXPECTED_REDIRECT_URL",
                            "LOGIN_START_URL",
                            "IS_AUTH_MODULE",
                            "S3_BUCKET",
                            "AWS_REGION",
                        ]
                    ]
                )
                logger.info(
                    "[VARIABLES] Run %s: Total variables = %d (system: %d, user-defined: %d)",
                    run_id,
                    len(final_env),
                    len([k for k in system_vars.keys() if system_vars[k]]),
                    user_var_count,
                )
                logger.info(
                    "[VARIABLES] ========== END VARIABLE SUMMARY ==========",
                )

                # Log TYPE commands to see if placeholders are present
                type_commands = [
                    cmd for cmd in all_commands if cmd.get("type") == "TYPE"
                ]
                if type_commands:
                    logger.info(
                        "[RUN EXECUTOR] Run %s: TYPE commands being sent:", run_id
                    )
                    for cmd in type_commands:
                        logger.info(
                            "[RUN EXECUTOR] Run %s:   TYPE value='%s' (has placeholder: %s)",
                            run_id,
                            cmd.get("value", ""),
                            "{{" in str(cmd.get("value", "")),
                        )

                # Launch the runner with all commands

                async with runner_launch(
                    run_id,
                    all_commands,
                    env=final_env,
                    files_dir=test_files_dir,
                    base_url=execution_base_url,
                ) as event_stream:
                    logger.info("Run %s: runner launched, processing events", run_id)
                    event_count = 0
                    logger.info("Run %s: starting event loop", run_id)

                    try:
                        async for event in event_stream:
                            event_count += 1
                            event_type = (
                                event.get("event") or event.get("type", "unknown")
                                if isinstance(event, dict)
                                else "non-dict"
                            )
                            logger.info(
                                "Run %s: Event %d - Type: %s",
                                run_id,
                                event_count,
                                event_type,
                            )

                            # Debug log for unknown events
                            if event_type == "unknown" and isinstance(event, dict):
                                logger.debug(
                                    "Run %s: Unknown event structure - keys: %s",
                                    run_id,
                                    list(event.keys()) if event else "None",
                                )

                            if event_type == "command_status":
                                logger.info(
                                    "Run %s: Command status details: %s", run_id, event
                                )

                            if (
                                event_count % 100 == 0
                            ):  # Log every 100 events to avoid flooding
                                logger.debug(
                                    "Run %s: processed %d events", run_id, event_count
                                )

                            # Forward event to Redis for SSE
                            if isinstance(event, dict):
                                # Use sync version to avoid event loop conflicts
                                await asyncio.to_thread(
                                    publish_to_run_sync, run_id, event
                                )

                                # Log variable updates for debugging
                                if event.get("event") == "variable_update":
                                    var_data = event.get("data", {})
                                    logger.info(
                                        "[VARIABLE UPDATE] Variable '%s' = '%s' (source: %s)",
                                        var_data.get("name"),
                                        str(var_data.get("value", ""))[:50] + "..."
                                        if len(str(var_data.get("value", ""))) > 50
                                        else var_data.get("value"),
                                        var_data.get("source"),
                                    )

                            # Store logs/network events for S3
                            if event.get("event") == "log":
                                logs_data.append(event)
                            elif event.get("event") == "network":
                                network_data.append(event)
                            # Handle suite variable storage
                            elif event.get("event") == "suite_variable_store":
                                data = event.get("data", {})
                                suite_run_id = data.get("suite_run_id")
                                name = data.get("name")
                                value = data.get("value")

                                logger.info(
                                    "[SUITE VARIABLE] Received suite_variable_store event in run %s: suite_run_id=%s, name=%s, value=%s",
                                    run_id,
                                    suite_run_id,
                                    name,
                                    str(value)[:50] + "..."
                                    if value and len(str(value)) > 50
                                    else value,
                                )

                                if suite_run_id and name and value is not None:
                                    from backend.app.features.suites.redis_variables import (
                                        set_suite_variable,
                                    )

                                    try:
                                        # Use asyncio to run the async function
                                        await set_suite_variable(
                                            suite_run_id, name, str(value)
                                        )
                                        logger.info(
                                            "[SUITE VARIABLE] ✅ Stored suite variable '%s' = '%s' for suite %s (from run %s)",
                                            name,
                                            str(value)[:50] + "..."
                                            if len(str(value)) > 50
                                            else str(value),
                                            suite_run_id,
                                            run_id,
                                        )
                                        logger.info(
                                            "[SUITE VARIABLE] This variable will be available to all subsequent tests in suite %s",
                                            suite_run_id,
                                        )
                                    except Exception as e:
                                        logger.error(
                                            "[SUITE VARIABLE] ❌ Error storing suite variable '%s': %s",
                                            name,
                                            e,
                                        )
                                else:
                                    logger.warning(
                                        "[SUITE VARIABLE] Missing required data in run %s - suite_run_id: %s, name: %s, value: %s",
                                        run_id,
                                        suite_run_id,
                                        name,
                                        value,
                                    )
                            # Handle browser context for auth modules
                            elif event.get("event") == "browser_context":
                                if tv.test_case.is_auth_module:
                                    context_data = event.get("context", {})
                                    logger.info(
                                        "Run %s: saving browser context for auth module",
                                        run_id,
                                    )
                                    save_browser_context(db, run_id, context_data)
                            # Process command results
                            elif event.get("event") == "command_status":
                                action_id = event.get("actionId", "")
                                status = event.get("status", "")
                                error = event.get("error")

                                # logger.info(
                                #     "Run %s: received command status: %s for action %s (full: %s)",
                                #     run_id,
                                #     status,
                                #     action_id[:8],
                                #     action_id,
                                # )

                                # Find the command this result belongs to
                                matching_cmd = next(
                                    (
                                        cmd
                                        for cmd in all_commands
                                        if cmd.get("id") == action_id
                                    ),
                                    None,
                                )

                                if (
                                    matching_cmd
                                    and matching_cmd.get("_step_idx") is not None
                                ):
                                    step_idx_raw = matching_cmd.get("_step_idx")
                                    step_id = matching_cmd.get("_step_id")

                                    # Ensure step_idx is an integer
                                    if not isinstance(step_idx_raw, int):
                                        logger.error(
                                            "Run %s: step_idx is not an integer: %s",
                                            run_id,
                                            step_idx_raw,
                                        )
                                        continue

                                    step_idx = step_idx_raw

                                    logger.debug(
                                        "Run %s: command belongs to step %s (idx: %s)",
                                        run_id,
                                        step_id,
                                        step_idx,
                                    )

                                    # Initialize the result for this step if it doesn't exist
                                    if step_idx not in step_results:
                                        logger.info(
                                            "Run %s: initializing results for step %s (idx: %s)",
                                            run_id,
                                            step_id,
                                            step_idx,
                                        )
                                        step_results[step_idx] = {
                                            "step_id": step_id,
                                            "started_at": datetime.now(timezone.utc),
                                            "commands": [],
                                            "has_error": False,
                                            "error_message": None,
                                        }

                                        # Update execution state - mark step as running
                                        await update_step_state(
                                            run_id,
                                            step_idx,
                                            status="running",
                                            started_at=datetime.now(timezone.utc),
                                        )

                                        # Publish step started event
                                        if step_idx < len(steps):
                                            step = steps[step_idx]
                                            step_description = (
                                                step.payload.get("description", "")
                                                if step.payload
                                                else f"{step.type.value} step"
                                            )
                                            await asyncio.to_thread(
                                                publish_to_run_sync,
                                                run_id,
                                                StepStartedEvent(
                                                    run_id=run_id,
                                                    step_index=step_idx,
                                                    step_id=step_id,
                                                    step_type=step.type.value,
                                                    description=step_description,
                                                    timestamp=datetime.now(
                                                        timezone.utc
                                                    ),
                                                ).model_dump(),
                                            )

                                    # Publish command event for real-time tracking
                                    await asyncio.to_thread(
                                        publish_to_run_sync,
                                        run_id,
                                        StepCommandEvent(
                                            run_id=run_id,
                                            step_id=step_id,
                                            command_id=action_id,
                                            command_type=matching_cmd.get(
                                                "type", "unknown"
                                            ),
                                            target=matching_cmd.get(
                                                "targetDescription"
                                            ),
                                            value=matching_cmd.get("value"),
                                            status="completed"
                                            if status in ("passed", "completed")
                                            else "failed",
                                            error=error,
                                            timestamp=datetime.now(timezone.utc),
                                        ).model_dump(),
                                    )

                                    # Extract timing data from store if available
                                    store_data = event.get("store", {})
                                    if "__timing" in store_data:
                                        timing_data = store_data["__timing"]
                                        logger.info(
                                            "Run %s: Found __timing data for step %s: %s",
                                            run_id,
                                            step_id,
                                            timing_data,
                                        )

                                        # Update started_at with actual start time from runner
                                        if "start" in timing_data:
                                            # Convert milliseconds timestamp to datetime
                                            step_results[step_idx][
                                                "started_at"
                                            ] = datetime.fromtimestamp(
                                                timing_data["start"] / 1000.0,
                                                tz=timezone.utc,
                                            )
                                            logger.info(
                                                "Run %s: Updated step %s started_at to %s",
                                                run_id,
                                                step_id,
                                                step_results[step_idx]["started_at"],
                                            )

                                        # Store end time if available
                                        if "end" in timing_data:
                                            step_results[step_idx][
                                                "ended_at"
                                            ] = datetime.fromtimestamp(
                                                timing_data["end"] / 1000.0,
                                                tz=timezone.utc,
                                            )

                                        # Store duration directly if available
                                        if "duration" in timing_data:
                                            step_results[step_idx][
                                                "duration_ms"
                                            ] = timing_data["duration"]
                                            logger.info(
                                                "Run %s: Set duration_ms=%d for step %s",
                                                run_id,
                                                timing_data["duration"],
                                                step_id,
                                            )

                                        # Store rrTime for timeline synchronization
                                        if "rrTime" in timing_data:
                                            step_results[step_idx][
                                                "rrTime"
                                            ] = timing_data["rrTime"]
                                            logger.info(
                                                "Run %s: Set rrTime=%d for step %s",
                                                run_id,
                                                timing_data["rrTime"],
                                                step_id,
                                            )

                                    # Add this command result
                                    step_results[step_idx]["commands"].append(
                                        {
                                            "status": StepStatus.PASSED
                                            if status == "passed"
                                            or status == "completed"
                                            else StepStatus.FAILED,
                                            "error": error,
                                            "error_details": event.get("errorDetails"),
                                            "assertion_result": event.get(
                                                "assertionResult"
                                            ),
                                            "element_info": event.get("elementInfo"),
                                        }
                                    )

                                    if status not in ("passed", "completed"):
                                        logger.warning(
                                            "Run %s: command failed in step %s: %s",
                                            run_id,
                                            step_id,
                                            error or "Unknown error",
                                        )
                                        step_results[step_idx]["has_error"] = True
                                        if (
                                            not step_results[step_idx]["error_message"]
                                            and error
                                        ):
                                            step_results[step_idx][
                                                "error_message"
                                            ] = error

                                        # Store detailed error information from the first failed command
                                        if not step_results[step_idx].get(
                                            "error_details"
                                        ):
                                            step_results[step_idx][
                                                "error_details"
                                            ] = event.get("errorDetails")
                                        if not step_results[step_idx].get(
                                            "assertion_result"
                                        ):
                                            step_results[step_idx][
                                                "assertion_result"
                                            ] = event.get("assertionResult")
                                        if not step_results[step_idx].get(
                                            "element_info"
                                        ):
                                            step_results[step_idx][
                                                "element_info"
                                            ] = event.get("elementInfo")

                                    # If this was the last command for this step, create the result
                                    step_cmds = [
                                        cmd
                                        for cmd in all_commands
                                        if cmd.get("_step_idx") == step_idx
                                    ]
                                    if len(step_results[step_idx]["commands"]) == len(
                                        step_cmds
                                    ):
                                        # Create StepResult
                                        result = step_results[step_idx]
                                        # Only set ended_at if not already set from timing data
                                        if "ended_at" not in result:
                                            result["ended_at"] = datetime.now(
                                                timezone.utc
                                            )

                                        # Determine step status
                                        step_status = (
                                            StepStatus.FAILED
                                            if result["has_error"]
                                            else StepStatus.PASSED
                                        )

                                        if step_status == StepStatus.FAILED:
                                            overall_failed = True
                                            logger.warning(
                                                "Run %s: step %s failed",
                                                run_id,
                                                step_id,
                                            )
                                        else:
                                            logger.info(
                                                "Run %s: step %s passed",
                                                run_id,
                                                step_id,
                                            )

                                        # Calculate step duration - prefer the runner-provided duration
                                        duration_ms = result.get("duration_ms")
                                        if duration_ms is None:
                                            # Fallback to calculating from timestamps
                                            duration_ms = int(
                                                (
                                                    result["ended_at"]
                                                    - result["started_at"]
                                                ).total_seconds()
                                                * 1000
                                            )
                                        logger.info(
                                            "Run %s: step %s completed in %d ms",
                                            run_id,
                                            step_id,
                                            duration_ms,
                                        )

                                        # Save to DB
                                        # Extract description - check multiple possible fields
                                        if step_idx < len(test_steps):
                                            step_payload = (
                                                test_steps[step_idx].payload or {}
                                            )
                                            step_description = (
                                                step_payload.get("description")
                                                or step_payload.get("title")
                                                or action.get("description")
                                                or f"{test_steps[step_idx].type.value.title()} step"  # From the compiled action  # Fallback
                                            )
                                        else:
                                            step_description = "Unknown step"

                                        # Check if this is an AI_NL step and extract substeps from store
                                        store_data = None
                                        if (
                                            step_idx < len(test_steps)
                                            and test_steps[step_idx].type
                                            == StepType.AI_NL
                                        ):
                                            logger.info(
                                                f"[AI_NL_RESULT] Processing AI_NL step result for step {step_id}"
                                            )
                                            # For AI_NL steps, look for substeps in the event's store field
                                            event_store = event.get("store", {})
                                            if event_store and event_store.get(
                                                "substeps"
                                            ):
                                                # Filter to only save action substeps (not thinking/analyzing)
                                                all_substeps = event_store["substeps"]
                                                action_substeps = [
                                                    s
                                                    for s in all_substeps
                                                    if isinstance(s, dict)
                                                    and s.get("type") == "action"
                                                ]
                                                store_data = {
                                                    "substeps": action_substeps
                                                }
                                                logger.info(
                                                    f"[AI_NL_RESULT] Run {run_id}: Found {len(all_substeps)} substeps ({len(action_substeps)} actions) for AI_NL step {step_id}"
                                                )
                                                logger.info(
                                                    f"[AI_NL_RESULT] Action substeps: {[s.get('verb', 'UNKNOWN') for s in action_substeps]}"
                                                )
                                            else:
                                                logger.info(
                                                    f"[AI_NL_RESULT] No substeps found in event store for AI_NL step {step_id}"
                                                )

                                        # Calculate duration_ms
                                        started_at = result["started_at"]
                                        ended_at = result["ended_at"]
                                        duration_ms = None
                                        if started_at and ended_at:
                                            duration_ms = int(
                                                (ended_at - started_at).total_seconds()
                                                * 1000
                                            )

                                        # Prepare stored_vars with rrTime and any other data
                                        stored_vars = store_data or {}
                                        if "rrTime" in result:
                                            stored_vars["__rrTime"] = result["rrTime"]
                                            logger.info(
                                                "Run %s: Including rrTime=%d in stored_vars for step %s",
                                                run_id,
                                                result["rrTime"],
                                                step_id,
                                            )

                                        sr = StepResultCreate(
                                            run_id=run_id,
                                            order=step_idx,
                                            action_id=matching_cmd.get("id"),
                                            status=step_status,  # Use the string value, not the enum
                                            description=step_description,
                                            error_message=result["error_message"],
                                            error_details=result.get("error_details"),
                                            assertion_result=result.get(
                                                "assertion_result"
                                            ),
                                            element_info=result.get("element_info"),
                                            stored_vars=stored_vars,  # Save substeps and rrTime in stored_vars field
                                            started_at=started_at,
                                            ended_at=ended_at,
                                            duration_ms=duration_ms,
                                        )
                                        create_step_result(db, sr)
                                        logger.info(
                                            "Run %s: saved step result to database for step %s",
                                            run_id,
                                            step_id,
                                        )

                                        # Update execution state - mark step as completed
                                        await update_step_state(
                                            run_id,
                                            step_idx,
                                            status="passed"
                                            if step_status == StepStatus.PASSED
                                            else "failed",
                                            completed_at=result["ended_at"],
                                            error=result["error_message"],
                                        )

                                        # Publish step completed event
                                        await asyncio.to_thread(
                                            publish_to_run_sync,
                                            run_id,
                                            StepCompletedEvent(
                                                run_id=run_id,
                                                step_index=step_idx,
                                                step_id=step_id,
                                                status="passed"
                                                if step_status == StepStatus.PASSED
                                                else "failed",
                                                duration_ms=duration_ms,
                                                error=result["error_message"],
                                                timestamp=datetime.now(timezone.utc),
                                            ).model_dump(),
                                        )

                                        # metric per step
                                        increment_step_status(
                                            "failed"
                                            if step_status == StepStatus.FAILED
                                            else "passed"
                                        )

                                # Record ACK for every command, including sentinel
                                received_ids.add(action_id)

                                logger.info(
                                    "Run %s: ACK progress: %d/%d received. Missing: %s",
                                    run_id,
                                    len(received_ids),
                                    len(expected_ids),
                                    list(expected_ids - received_ids),
                                )

                                # When every command (incl. sentinel) is ACK'ed → finish
                                if received_ids == expected_ids:
                                    logger.info(
                                        "Run %s: all commands acknowledged; finishing",
                                        run_id,
                                    )
                                    break
                    except Exception as e:
                        logger.error("Run %s: Error in event loop: %s", run_id, e)
                        raise
                    finally:
                        logger.info(
                            "Run %s: Event loop ended. Total events: %d, Commands ACKed: %d/%d",
                            run_id,
                            event_count,
                            len(received_ids),
                            len(expected_ids),
                        )

                        if received_ids != expected_ids:
                            logger.error(
                                "Run %s: Not all commands were acknowledged! Missing: %s",
                                run_id,
                                list(expected_ids - received_ids),
                            )

            # Run the async processing in the current event loop
            logger.info("Run %s: starting async runner process", run_id)
            run_async_in_sync(process_runner())
            logger.info("Run %s: async runner process completed", run_id)

            # Log final state
            logger.info(
                "Run %s: Final state - Commands sent: %d, Events received: %d, Failed: %s",
                run_id,
                len(all_commands),
                0,
                # event_count if 'event_count' in locals() else 0,
                overall_failed,
            )

        except Exception as e:
            logger.exception("Error running test: %s", e)
            overall_failed = True

        # ------------------------------------------------------------------
        # Finalise Run row with artifact URLs
        # ------------------------------------------------------------------
        try:
            # The runner uploads to S3 with pattern: runs/{SESSION_ID}/
            s3_bucket = settings.S3_BUCKET
            s3_prefix = f"runs/{run_id}"

            # Update the run with artifact URLs
            run.logs_url = f"s3://{s3_bucket}/{s3_prefix}/console.ndjson.gz"
            run.network_url = f"s3://{s3_bucket}/{s3_prefix}/network.har.gz"
            run.artefacts_url = f"s3://{s3_bucket}/{s3_prefix}/manifest.json"
            run.frames_url = f"s3://{s3_bucket}/{s3_prefix}/frames"  # No trailing slash
            run.timeline_url = (
                f"s3://{s3_bucket}/{s3_prefix}"  # Timeline is at the root
            )
            run.rrweb_url = f"s3://{s3_bucket}/{s3_prefix}/rrweb.ndjson.gz"

            logger.info(
                "Run %s: artifacts will be available at %s", run_id, run.artefacts_url
            )
        except Exception as e:
            logger.error("Failed to set artifact URLs: %s", e)

        run.ended_at = datetime.now(timezone.utc)
        # Ensure both datetimes are timezone-aware or both are naive before subtraction
        if run.ended_at.tzinfo != run.started_at.tzinfo:
            # Convert both to UTC naive datetimes for consistent comparison
            ended_at_naive = (
                run.ended_at.replace(tzinfo=None)
                if run.ended_at.tzinfo
                else run.ended_at
            )
            started_at_naive = (
                run.started_at.replace(tzinfo=None)
                if run.started_at.tzinfo
                else run.started_at
            )
            run.duration_ms = int(
                (ended_at_naive - started_at_naive).total_seconds() * 1000
            )
        else:
            # Both datetimes have the same timezone info (both aware or both naive)
            run.duration_ms = int(
                (run.ended_at - run.started_at).total_seconds() * 1000
            )
        run.status = RunStatus.failed if overall_failed else RunStatus.completed

        db.add(run)
        db.commit()

        logger.info("Run %s finished with status %s", run_id, run.status.value)

        # Publish execution completed event
        # Count passed/failed steps from step_results or database
        passed_steps = 0
        failed_steps = 0

        # Get all step results for this run and count by status
        step_results = db.query(StepResult).filter(StepResult.run_id == run_id).all()
        for step_result in step_results:
            # Compare with string values since SQLAlchemy returns strings
            if (
                step_result.status == StepStatus.PASSED
                or step_result.status == "passed"
            ):
                passed_steps += 1
            else:
                failed_steps += 1

        publish_to_run_sync(
            run_id,
            ExecutionCompletedEvent(
                run_id=run_id,
                status="completed" if run.status == RunStatus.completed else "failed",
                total_duration_ms=run.duration_ms or 0,
                passed_steps=passed_steps,
                failed_steps=failed_steps,
                timestamp=datetime.now(timezone.utc),
            ).model_dump(),
        )

        # Record metrics for this run
        if run.duration_ms is not None:
            observe_run_duration(run.duration_ms, run.trigger.value, run.status.value)

        # Perform AI failure analysis if the test failed
        if run.status == RunStatus.failed:
            logger.info("Run %s failed - performing AI failure analysis", run_id)
            try:
                from ..features.ai.failure_analysis_sync import (
                    analyze_test_failure_sync,
                )

                # Debug: log all step statuses
                logger.info("Run %s: Found %d step results", run_id, len(step_results))
                for sr in step_results:
                    logger.info(
                        "Step %d status: %r (type: %s)",
                        sr.order,
                        sr.status,
                        type(sr.status).__name__,
                    )

                # Find the first failed step for analysis
                failed_step = None
                for step_result in step_results:
                    # Compare with the string value since SQLAlchemy returns the string
                    if (
                        step_result.status == StepStatus.FAILED
                        or step_result.status == "failed"
                    ):
                        failed_step = step_result
                        break

                if failed_step:
                    # Get additional context for AI analysis
                    screenshot = None
                    html = None
                    url = None

                    # Try to extract screenshot from error details or artifacts
                    if failed_step.error_details:
                        # Check if there's a screenshot in error_details
                        screenshot = failed_step.error_details.get("screenshot")
                        url = failed_step.error_details.get("url")

                    # Get step information
                    step_info = (
                        steps[failed_step.order]
                        if failed_step.order < len(steps)
                        else None
                    )
                    step_type = step_info.type.value if step_info else None
                    target_description = None

                    if step_info and step_info.payload:
                        target_description = step_info.payload.get("targetDescription")
                        if not target_description:
                            # Try playwright format
                            target_description = step_info.payload.get(
                                "playwright", {}
                            ).get("locator")

                    # Get previous steps for context
                    previous_steps = []
                    for i in range(max(0, failed_step.order - 3), failed_step.order):
                        if i < len(steps):
                            prev_step = steps[i]
                            previous_steps.append(
                                {
                                    "type": prev_step.type.value,
                                    "target": prev_step.payload.get(
                                        "targetDescription", ""
                                    )
                                    if prev_step.payload
                                    else "",
                                }
                            )

                    # Call AI analysis - using synchronous version
                    analysis = analyze_test_failure_sync(
                        error_message=failed_step.error_message or "Unknown error",
                        step_type=step_type,
                        selector=target_description,
                        target_description=target_description,
                        html=html,
                        screenshot=screenshot,
                        url=url,
                        previous_steps=previous_steps,
                        error_details=failed_step.error_details,
                    )

                    # Store analysis in the run
                    run.ai_failure_analysis = analysis
                    db.commit()

                    logger.info(
                        "Run %s: AI failure analysis completed: %s", run_id, analysis
                    )
                else:
                    logger.warning(
                        "Run %s: No failed step found for AI analysis", run_id
                    )

            except Exception as ai_error:
                logger.error(
                    "Failed to perform AI failure analysis for run %s: %s",
                    run_id,
                    ai_error,
                )
                # Don't fail the whole process if AI analysis fails
                pass

        # Send notifications if the test failed
        # BUT skip individual notifications if this test is part of a suite run
        # (suite notifications will handle all failed tests in one email)
        if run.status == RunStatus.failed and not run.suite_run_id:
            from backend.app.features.integrations.tasks import (
                send_test_failure_notifications,
            )

            logger.info(
                "Run %s failed - triggering notifications (standalone test)", run_id
            )
            try:
                send_test_failure_notifications.delay(run_id)
            except Exception as notif_error:
                logger.error(
                    "Failed to trigger notifications for run %s: %s",
                    run_id,
                    notif_error,
                )
        elif run.status == RunStatus.failed and run.suite_run_id:
            logger.info(
                "Run %s failed but is part of suite %s - skipping individual notification",
                run_id,
                run.suite_run_id,
            )

        # Check if AI failover is enabled and should be triggered
        if run.status == RunStatus.failed and overall_failed:
            # Check if AI failover is enabled
            if (
                settings.ENABLE_AI_FAILOVER
                and tv.test_case
                and tv.test_case.business_logic_description
                and not run.is_regeneration  # Prevent infinite loops
            ):
                logger.info(f"Run {run_id} failed - triggering AI failover")

                from backend.app.features.ai.tasks import regenerate_failed_test

                try:
                    regenerate_failed_test.delay(
                        failed_run_id=run_id,
                        organization_id=run.organization_id,
                        user_id=run.user_id,
                    )
                except Exception as ai_error:
                    logger.error(
                        "Failed to trigger AI failover for run %s: %s",
                        run_id,
                        ai_error,
                    )

        # No explicit stop_runner needed – launcher cleans up container

        return RunExecutorResult(
            status=run.status.value,
            run_id=run_id,
            error=None,
            error_detail=None,
            duration=run.duration_ms / 1000.0 if run.duration_ms else None,
            steps_executed=len(steps) if "steps" in locals() else 0,
        )

    except SoftTimeLimitExceeded:
        logger.error("Run %s: Test execution timed out after 25 minutes", run_id)
        try:
            run = get_run(db, run_id)
            if run and run.status == RunStatus.running:
                run.status = RunStatus.system_exception
                run.ended_at = datetime.now(timezone.utc)
                run.platform_error = "Test execution timeout"
                run.platform_error_details = {
                    "error_type": "timeout",
                    "timeout_minutes": 25,
                    "message": "Test execution exceeded the 25-minute time limit",
                }

                # Calculate duration if started_at exists
                if run.started_at:
                    duration_delta = run.ended_at - run.started_at
                    run.duration_ms = int(duration_delta.total_seconds() * 1000)

                # Create a final step result indicating timeout
                timeout_step = StepResultCreate(
                    run_id=run_id,
                    action_id=str(uuid.uuid4()),
                    order=999999,  # High order to appear last
                    description="System: Test execution timeout",
                    verb=None,
                    status=StepStatus.FAILED,
                    error_message="Test execution timed out after 25 minutes",
                    error_details={
                        "error_type": "system_timeout",
                        "timeout_minutes": 25,
                    },
                    started_at=datetime.now(timezone.utc),
                    ended_at=datetime.now(timezone.utc),
                    duration_ms=0,
                )
                create_step_result(db, timeout_step)

                db.commit()
                logger.info("Run %s: Marked as system_exception due to timeout", run_id)
        except Exception as e:
            logger.error(
                "Run %s: Failed to update run status after timeout: %s", run_id, e
            )

        return RunExecutorResult(
            status="system_exception",
            run_id=run_id,
            error="timeout",
            error_detail="Test execution timed out after 25 minutes",
            duration=25 * 60,  # 25 minutes in seconds
            steps_executed=db.query(StepResult).filter_by(run_id=run_id).count()
            if "db" in locals()
            else 0,
        )

    except Exception as exc:  # pragma: no cover – defensive guard
        logger.exception("Unhandled error while executing run %s", run_id)
        try:
            run = get_run(db, run_id)
            if run:
                run.status = RunStatus.failed
                run.ended_at = datetime.now(timezone.utc)
                db.commit()
        except Exception:  # noqa: BLE001 – nested fail-safe
            pass
        return RunExecutorResult(
            status="error",
            run_id=run_id,
            error=str(exc),
            error_detail=None,
            duration=None,
            steps_executed=None,
        )

    finally:
        db.close()

        # Clean up test files directory
        if test_files_dir and os.path.exists(test_files_dir):
            try:
                shutil.rmtree(test_files_dir)
                logger.info(
                    f"Run {run_id}: Cleaned up test files directory: {test_files_dir}"
                )
            except Exception as e:
                logger.error(f"Run {run_id}: Failed to clean up test files: {e}")


# ---------------------------------------------------------------------------
# Utility: map DB `Step`
