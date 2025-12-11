# Run executor task will be implemented here
# import left intentionally blank – Celery app is instantiated in backend.app.tasks.__init__

import asyncio
import json
import logging
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, cast

from celery import shared_task

from backend.app.container_manager import start_runner, stop_runner
from backend.app.core.schemas import StepStatus
from backend.app.db.session import SessionLocal
from backend.app.features.runs import crud as step_result_crud
from backend.app.features.runs.crud import get_run
from backend.app.features.runs.models import RunStatus
from backend.app.features.runs.schemas import StepResultCreate
from backend.app.features.tests.models import (
    Step,
    TestVersion,
)

# ---------------------------------------------------------------------------
# NOTE: This first production version does *not* yet drive a real browser.
# It moves the Run through the full state-machine and records StepResult rows
# so that the UI and metrics start lighting up.  The integration with
# container_manager / agent.js will be added in the next iteration.
# ---------------------------------------------------------------------------


@shared_task(name="run_executor", queue="runs")
def run_executor(run_id: str) -> Dict[str, Any]:
    """Background Celery task that takes a single Run row from *queued* to
    *running* → *completed/failed* while creating a StepResult for each test
    step.  For now we **simulate** execution so we can unblock the rest of the
    pipeline and UI.
    """

    db = SessionLocal()
    logger = logging.getLogger("run_executor")

    try:
        logger.info("Run %s: task started", run_id)
        run = get_run(db, run_id)
        if not run:
            logger.error("Run %s not found – aborting", run_id)
            return {"status": "error", "error": "run_not_found", "run_id": run_id}

        # Ignore if the run has already been processed (idempotency)
        if run.status != RunStatus.queued:
            logger.warning(
                "Run %s already in status %s – skipping", run_id, run.status.value
            )
            return {"status": run.status.value, "run_id": run_id}

        # Mark running
        run.status = RunStatus.running
        run.started_at = datetime.utcnow()
        db.add(run)
        db.commit()

        # ------------------------------------------------------------------
        # Fetch test steps + check for auth module
        # ------------------------------------------------------------------
        tv: Optional[TestVersion] = run.test_version
        if not tv:
            logger.error("Run %s has no attached TestVersion", run_id)
            run.status = RunStatus.failed
            run.ended_at = datetime.utcnow()
            db.commit()
            return {"status": "failed", "run_id": run_id, "error": "no_test_version"}

        # Check if we should skip auth module
        skip_auth_module = False
        if run.ci_meta and isinstance(run.ci_meta, dict):
            skip_auth_module = run.ci_meta.get("skip_auth_module", False)

        logger.info(
            "Run %s: Test '%s' (ID: %s), skip_auth_module=%s",
            run_id,
            tv.test_case.name if tv.test_case else "Unknown",
            tv.test_case.id if tv.test_case else "Unknown",
            skip_auth_module,
        )

        # Collect all steps to execute (auth module + test steps)
        all_steps_to_execute: List[Step] = []

        # Handle auth module if present and not skipped
        if tv.test_case and tv.test_case.auth_module_id and not skip_auth_module:
            auth_module_id = tv.test_case.auth_module_id
            logger.info(
                "Run %s: Test has auth module (ID: %s), loading auth steps...",
                run_id,
                auth_module_id,
            )

            # Get auth module's latest version
            from backend.app.features.tests.models import TestCase

            auth_test = db.query(TestCase).filter(TestCase.id == auth_module_id).first()
            if auth_test:
                auth_version = (
                    db.query(TestVersion)
                    .filter(
                        TestVersion.test_id == auth_module_id,
                        TestVersion.branch == "main",
                        TestVersion.version_int == 1,
                    )
                    .first()
                )

                if auth_version:
                    auth_steps = (
                        db.query(Step)
                        .filter(Step.version_id == auth_version.id)
                        .order_by(Step.order)
                        .all()
                    )
                    all_steps_to_execute.extend(auth_steps)
                    logger.info(
                        "Run %s: Loaded %d auth steps from auth module '%s'",
                        run_id,
                        len(auth_steps),
                        auth_test.name,
                    )
                else:
                    logger.warning(
                        "Run %s: Auth module %s has no saved version, skipping auth",
                        run_id,
                        auth_module_id,
                    )
            else:
                logger.warning(
                    "Run %s: Auth module %s not found, skipping auth",
                    run_id,
                    auth_module_id,
                )
        elif tv.test_case and tv.test_case.auth_module_id and skip_auth_module:
            logger.info(
                "Run %s: Test has auth module (ID: %s) but SKIPPING due to skip_auth_module flag",
                run_id,
                tv.test_case.auth_module_id,
            )
        else:
            logger.info("Run %s: Test has no auth module", run_id)

        # Load the main test steps
        test_steps: List[Step] = (
            db.query(Step).filter(Step.version_id == tv.id).order_by(Step.order).all()
        )
        all_steps_to_execute.extend(test_steps)

        logger.info(
            "Run %s: Total steps to execute: %d (auth: %d, test: %d)",
            run_id,
            len(all_steps_to_execute),
            len(all_steps_to_execute) - len(test_steps),
            len(test_steps),
        )

        # Priority: explicit override → environment → test-level default
        base_url: Optional[str] = None
        if run.ci_meta and isinstance(run.ci_meta, dict):
            base_url = run.ci_meta.get("base_url_override") or None

        if not base_url and run.environment and run.environment.base_url:
            base_url = run.environment.base_url
        if (
            not base_url
            and tv.test_case
            and tv.test_case.suite
            and tv.test_case.suite.base_url
        ):
            base_url = tv.test_case.suite.base_url.url

        # Prepare environment variables
        env_vars = {"START_URL": base_url} if base_url else {}
        env_vars["ENABLE_FRAME_CAPTURE"] = "false"
        # Add organization variables
        from backend.app.features.organizations.service import (
            get_organization_variables_for_runner,
        )

        org_vars = get_organization_variables_for_runner(run.organization_id, db)
        if org_vars:
            env_vars.update(org_vars)
            logger.info(
                "Run %s: added %d organization variables to environment",
                run_id,
                len(org_vars),
            )

        # Spin up runner container (HEADLESS_MODE=true)
        loop = asyncio.get_event_loop()
        runner_meta = loop.run_until_complete(
            start_runner(
                run_id,
                env_vars=env_vars,
                headless_mode=True,
            )
        )

        container_id: Optional[str] = (
            runner_meta.get("container_id") if isinstance(runner_meta, dict) else None
        )
        logger.info("Run %s: container %s started", run_id, container_id)

        import docker as docker_sdk  # Local import keeps docker optional for ECS mode

        client = docker_sdk.from_env() if container_id else None
        container = (
            client.containers.get(container_id) if client and container_id else None
        )

        # Attach to container streams
        if not container:
            raise RuntimeError("Failed to acquire runner container handle")

        # Stream for stdout/stderr
        # Docker SDK lacks type stubs; suppress MyPy "no-untyped-call" lint on attach
        stream = container.attach(stream=True, stdout=True, stderr=True, logs=True)  # type: ignore[no-untyped-call]

        # Socket for stdin
        # Same for attach_socket
        sock = container.attach_socket(params={"stdin": 1, "stream": 1})  # type: ignore[no-untyped-call]

        def _send(cmd: Dict[str, Any]) -> None:
            json_line = (json.dumps(cmd) + "\n").encode()
            sock._sock.sendall(json_line)

        def _wait_ack(
            action_id: str, timeout: int = 30
        ) -> tuple[StepStatus, Optional[str]]:
            """Block-read container stdout until we find the matching command_status."""
            end_time = datetime.utcnow().timestamp() + timeout
            buffer = b""
            for chunk in stream:
                buffer += chunk
                while b"\n" in buffer:
                    line, buffer = buffer.split(b"\n", 1)
                    try:
                        payload = json.loads(line.decode(errors="ignore"))
                    except Exception:
                        continue
                    if (
                        isinstance(payload, dict)
                        and payload.get("event") == "command_status"
                        and payload.get("actionId") == action_id
                    ):
                        status_str = payload.get("status", "error")
                        return (
                            StepStatus.PASSED
                            if status_str == "completed"
                            else StepStatus.FAILED,
                            payload.get("error"),
                        )
                if datetime.utcnow().timestamp() > end_time:
                    return (StepStatus.FAILED, "timeout waiting for ack")
            return (StepStatus.FAILED, "stream closed before ack")

        overall_failed = False

        # Give agent.js a moment to finish boot sequence
        time.sleep(2)

        def _process_step(
            step: Step, idx: int, is_auth_step: bool = False
        ) -> tuple[StepStatus, Optional[str]]:
            """Process a single step and return the result status."""
            step_start = datetime.utcnow()

            cmd = step_to_command(step, idx)
            action_id = cast(str, cmd["id"])

            step_type_label = "AUTH" if is_auth_step else "TEST"
            logger.info(
                "Run %s: [%s] sending step %d/%d – %s (action_id: %s)",
                run_id,
                step_type_label,
                idx + 1,
                len(all_steps_to_execute),
                cmd["type"],
                action_id,
            )
            logger.info(f"Run {run_id}: CMD: {json.dumps(cmd)}")

            _send(cmd)
            status, err = _wait_ack(action_id)
            logger.info(
                "Run %s: [%s] step %d status %s %s",
                run_id,
                step_type_label,
                idx + 1,
                status.value,
                f"error={err}" if err else "",
            )

            step_end = datetime.utcnow()

            # Only create step results for main test steps, not auth steps
            if not is_auth_step:
                sr = StepResultCreate(
                    run_id=run_id,
                    action_id=action_id,
                    order=idx
                    - (
                        len(all_steps_to_execute) - len(test_steps)
                    ),  # Adjust order for test steps only
                    status=status,
                    error_message=err,
                    started_at=step_start,
                    ended_at=step_end,
                )
                step_result_crud.create_step_result(db, sr)

            return status, err

        # Execute all steps (auth + test)
        auth_steps_count = len(all_steps_to_execute) - len(test_steps)
        for idx, step in enumerate(all_steps_to_execute):
            is_auth_step = idx < auth_steps_count
            status, err = _process_step(step, idx, is_auth_step=is_auth_step)
            if status == StepStatus.FAILED:
                overall_failed = True
                if is_auth_step:
                    logger.error(
                        "Run %s: AUTH step %d/%d failed, aborting run",
                        run_id,
                        idx + 1,
                        auth_steps_count,
                    )
                break

        # ------------------------------------------------------------------
        # Finalise Run row
        # ------------------------------------------------------------------
        run.ended_at = datetime.utcnow()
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

        # Stop runner container
        try:
            loop = asyncio.get_event_loop()
            loop.run_until_complete(stop_runner(runner_meta))
        except Exception:  # noqa: BLE001
            logger.warning("Failed to stop runner container for run %s", run_id)

        return {"status": run.status.value, "run_id": run_id}

    except Exception as exc:  # pragma: no cover – defensive guard
        logger.exception("Unhandled error while executing run %s", run_id)
        try:
            run = get_run(db, run_id)
            if run:
                run.status = RunStatus.failed
                run.ended_at = datetime.utcnow()
                db.commit()
        except Exception:  # noqa: BLE001 – nested fail-safe
            pass
        return {"status": "error", "run_id": run_id, "error": str(exc)}

    finally:
        db.close()


# ---------------------------------------------------------------------------
# Utility: map DB `Step` row → agent.js JSON command
# ---------------------------------------------------------------------------


def step_to_command(step: Step, idx: int) -> Dict[str, object]:
    """Convert a Step DB object to a single runner command.

    The previous hand-coded mapping was incomplete and diverged every time we
    added a new verb to *spec/steps_spec.yaml*.  Instead, we now delegate to
    the auto-generated compiler so the mapping always stays in sync with the
    YAML spec.
    """

    from backend.app.generated.compiler import (
        compile as compile_step,
    )

    base: Dict[str, object] = {"id": f"step-{step.id}-{idx}"}

    # Build the high-level action dict expected by the compiler.  The payload
    # already contains verb-specific fields as per spec.  We only need to add
    # the verb itself.
    action = {
        "type": step.type.value if hasattr(step.type, "value") else str(step.type),
        **(step.payload or {}),
    }

    try:
        compiled = compile_step(action)
    except Exception:
        # Any failure falls back to unknown so the executor can surface an
        # explicit error in the UI instead of crashing the worker.
        return {**base, "type": "unknown", "original": action["type"]}

    # For now we only support one-to-one compilation; if the compiler returns
    # multiple low-level commands we take the first and log a warning.
    if not compiled:
        return {**base, "type": "unknown", "original": action["type"]}

    cmd = compiled[0]
    # Ensure the generated command keeps the unique id used by the runner for
    # correlating results.
    cmd.pop("id", None)
    return {**base, **cmd}
