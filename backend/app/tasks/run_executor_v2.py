# Run executor for Runner v2
# This is a modified version that uses the new CommandPayload/RunResult protocol

import asyncio
import json
import os
import shutil
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from celery import shared_task
from celery.exceptions import SoftTimeLimitExceeded

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.config import settings
from backend.app.core.schemas import StepStatus
from backend.app.db.session import SessionLocal
from backend.app.features.metrics.prometheus import (
    increment_step_status,
    observe_run_duration,
)
from backend.app.features.runs.crud import (
    create_step_result,
    get_run,
)
from backend.app.features.runs.models import RunStatus
from backend.app.features.runs.schemas import StepResultCreate
from backend.app.features.runs.service import (
    get_auth_context_for_test,
    save_browser_context,
    should_run_auth_module,
)
from backend.app.features.tests.crud import get_latest_test_version
from backend.app.features.tests.models import (
    Step,
    StepType,
    TestCase,
    TestVersion,
)
from backend.app.generated.runner_protocol import CommandPayload
from backend.app.tasks.types import RunExecutorResult

if settings.LOCAL_DEV:
    from runner.launcher_v2 import launch as runner_launch
else:
    # For ECS/production, use fresh runner launcher since workers
    # are on different instances than the API server
    from backend.app.tasks.ecs_launcher_fresh_v2 import launch as runner_launch

# Import expand_step_modules from the original file
from backend.app.shared.ws_manager import publish_to_run
from backend.app.tasks.run_executor import (
    download_test_files,
    expand_step_modules,
)
from backend.app.tasks.run_executor import (
    run_executor as run_executor_v1,
)


def transform_step_to_command(step: Step, run_id: str, index: int) -> CommandPayload:
    """Transform a backend Step to Runner v2 CommandPayload format."""
    step_id = f"{run_id}_step_{step.id}_{index}"

    # Extract payload data
    p = step.payload or {}

    # Build args based on step type
    args = {}

    if step.type == StepType.GOTO:
        args = {
            "url": p.get("url", ""),
            "waitUntil": p.get("waitUntil", "load"),
        }

    elif step.type == StepType.CLICK:
        playwright = p.get("playwright", {})
        args = {
            "targetDescription": playwright.get("locator", ""),
            "selector": playwright.get("selector"),
            "waitForNavigation": p.get("waitForNavigation", False),
            "button": p.get("button", "left"),
            "clickCount": p.get("clickCount", 1),
            "force": p.get("force", False),
            "pressEnter": p.get("pressEnter", False),
            "cache": p.get("cache", {}),
        }

    elif step.type == StepType.TYPE:
        playwright = p.get("playwright", {})
        opts = playwright.get("options", {})
        value = p.get("value") or opts.get("text", "")

        args = {
            "targetDescription": playwright.get("locator", ""),
            "selector": playwright.get("selector"),
            "text": value,
            "clearFirst": p.get("clearFirst", False),
            "pressEnter": p.get("pressEnter", False),
            "delay": opts.get("delay"),
            "cache": p.get("cache", {}),
        }

    elif step.type == StepType.WAIT:
        args = {
            "for": p.get("waitFor", "time"),
            "milliseconds": p.get("milliseconds"),
            "selector": p.get("selector"),
            "targetDescription": p.get("targetDescription"),
            "state": p.get("state", "visible"),
            "urlPattern": p.get("urlPattern"),
            "timeout": p.get("timeout", 30000),
        }

    elif step.type == StepType.WAIT_FOR_URL:
        args = {
            "for": "url",
            "urlPattern": p.get("urlPattern", ""),
            "timeout": p.get("timeout", 30000),
        }

    elif step.type == StepType.SELECT:
        playwright = p.get("playwright", {})
        args = {
            "targetDescription": playwright.get("locator", ""),
            "selector": playwright.get("selector"),
            "selectionMethod": p.get("selectionMethod", "value"),
            "value": p.get("value"),
            "text": p.get("text"),
            "index": p.get("index"),
            "cache": p.get("cache", {}),
        }

    elif step.type == StepType.STORE:
        args = {
            "variableName": p.get("variableName", ""),
            "extractionMethod": p.get("extractionMethod", "javascript"),
            "javascriptCode": p.get("javascriptCode"),
            "selector": p.get("selector"),
            "transformation": p.get("transformation", "none"),
            "fallbackValue": p.get("fallbackValue"),
        }

    elif step.type == StepType.AI_ASSERTION:
        args = {
            "assertion": p.get("assertion", ""),
            "useVision": p.get("useVision", True),
        }

    elif step.type == StepType.PAGE_CHECK:
        args = {
            "checks": p.get("checks", {}),
        }

    elif step.type == StepType.ELEMENT_CHECK:
        playwright = p.get("playwright", {})
        args = {
            "targetDescription": playwright.get("locator", ""),
            "selector": playwright.get("selector"),
            "checks": p.get("checks", {}),
            "cache": p.get("cache", {}),
        }

    elif step.type == StepType.HOVER:
        playwright = p.get("playwright", {})
        args = {
            "targetDescription": playwright.get("locator", ""),
            "selector": playwright.get("selector"),
            "force": p.get("force", False),
            "cache": p.get("cache", {}),
        }

    elif step.type == StepType.SCROLL:
        args = {
            "direction": p.get("direction", "down"),
            "x": p.get("x", 0),
            "y": p.get("y", 100),
            "selector": p.get("selector"),
            "targetDescription": p.get("targetDescription"),
        }

    elif step.type == StepType.COPY:
        playwright = p.get("playwright", {})
        args = {
            "targetDescription": playwright.get("locator", ""),
            "selector": playwright.get("selector"),
            "storeAs": p.get("storeAs", "COPIED_TEXT"),
            "cache": p.get("cache", {}),
        }

    elif step.type == StepType.PASTE:
        playwright = p.get("playwright", {})
        args = {
            "targetDescription": playwright.get("locator", ""),
            "selector": playwright.get("selector"),
            "content": p.get("content", "{{COPIED_TEXT}}"),
            "clearFirst": p.get("clearFirst", False),
            "cache": p.get("cache", {}),
        }

    elif step.type == StepType.FILE_UPLOAD:
        playwright = p.get("playwright", {})
        args = {
            "targetDescription": playwright.get("locator", ""),
            "selector": playwright.get("selector"),
            "files": p.get("files", []),
            "cache": p.get("cache", {}),
        }

    elif step.type == StepType.JS_SCRIPT:
        args = {
            "script": p.get("script", ""),
            "awaitPromise": p.get("awaitPromise", False),
        }

    elif step.type == StepType.JS_ASSERT:
        args = {
            "script": p.get("script", ""),
            "expectedValue": p.get("expectedValue"),
        }

    elif step.type == StepType.ACT_NL:
        args = {
            "description": p.get("description", ""),
            "useVision": p.get("useVision", True),
            "maxAttempts": p.get("maxAttempts", 3),
        }

    elif step.type == StepType.EMAIL_CREATE_INBOX:
        args = {
            "inboxName": p.get("inboxName", ""),
            "email": p.get("email"),
            "storeAs": p.get("storeAs", "EMAIL_ADDRESS"),
        }

    elif step.type == StepType.WAIT_FOR_EMAIL:
        args = {
            "emailVariable": p.get("emailVariable", "EMAIL_ADDRESS"),
            "sender": p.get("sender"),
            "subject": p.get("subject"),
            "timeout": p.get("timeout", 60000),
            "storeAs": p.get("storeAs", "EMAIL_CONTENT"),
        }

    elif step.type == StepType.EMAIL_EXTRACT:
        args = {
            "emailVariable": p.get("emailVariable", "EMAIL_CONTENT"),
            "extractType": p.get("extractType", "text"),
            "pattern": p.get("pattern"),
            "linkText": p.get("linkText"),
            "storeAs": p.get("storeAs", "EMAIL_VALUE"),
        }

    elif step.type == StepType.AUTH_SAVE_CONTEXT:
        args = {}  # No args needed for AUTH_SAVE_CONTEXT

    elif step.type == StepType.AUTH_VALIDATE:
        args = {
            "loginStartUrl": p.get("loginStartUrl"),
            "expectedRedirectUrl": p.get("expectedRedirectUrl"),
            "waitTime": p.get("waitTime", 5000),
        }

    else:
        # For any other step types, pass through all payload data as args
        args = p

    # Build command
    # Get title from payload if available, otherwise use step type
    if step.type == StepType.AUTH_SAVE_CONTEXT:
        title = "Save Authentication Context"
    elif step.type == StepType.AUTH_VALIDATE:
        title = "Validate Authentication"
    else:
        title = p.get("title") or f"{step.type.value} Step {index + 1}"

    command = CommandPayload(
        id=step_id,
        verb=step.type.value.upper(),
        args=args,
        meta={
            "userVisibleTitle": title,
            "compiledFrom": str(step.id),
        },
    )

    return command


async def get_timeline_from_runner(run_id: str) -> List[Dict[str, Any]]:
    """Get the timeline from Runner v2 by sending dumpSteps command."""
    # This would need to connect to the runner and send dumpSteps
    # For now, return empty list - will be implemented when integrating with WebSocket
    return []


@shared_task(
    queue="runs",
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_kwargs={"max_retries": 3},
)
def run_executor_v2(run_id: str) -> RunExecutorResult:
    """Runner v2 executor using new protocol."""
    test_files_dir: Optional[str] = None

    db = SessionLocal()
    logger = get_logger(__name__)

    try:
        logger.info("Run task started (v2 protocol)", run_id=run_id)
        run = get_run(db, run_id)
        if not run:
            logger.error("Run not found – aborting", run_id=run_id)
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
                "Run already in status – skipping",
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

        # Fetch test steps
        tv: Optional[TestVersion] = run.test_version
        if not tv:
            logger.error("Run has no attached TestVersion", run_id=run_id)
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

        steps: List[Step] = (
            db.query(Step).filter(Step.version_id == tv.id).order_by(Step.order).all()
        )

        # Handle auth module with browser context
        auth_context = None

        # Check if force_fresh_auth is requested
        force_fresh_auth = False
        if run.ci_meta and isinstance(run.ci_meta, dict):
            force_fresh_auth = run.ci_meta.get("force_fresh_auth", False)
            if force_fresh_auth:
                logger.info("Run force_fresh_auth is enabled in ci_meta", run_id=run_id)

        if tv.test_case and tv.test_case.auth_module_id:
            logger.info(
                f"Run {run_id}: Test has auth_module_id={tv.test_case.auth_module_id}"
            )
            # Check if we should run auth module or reuse existing context
            if should_run_auth_module(
                db, tv.test_case.id, force_fresh=force_fresh_auth
            ):
                # Need to run auth module
                logger.info("Run will run auth module steps", run_id=run_id)
                auth_tv = get_latest_test_version(db, tv.test_case.auth_module_id)
                if auth_tv:
                    auth_module_steps = (
                        db.query(Step)
                        .filter(Step.version_id == auth_tv.id)
                        .order_by(Step.order)
                        .all()
                    )
                    logger.info(
                        f"Run {run_id}: loaded {len(auth_module_steps)} auth module steps"
                    )

                    # Add AUTH_SAVE_CONTEXT at the end of auth module steps
                    auth_save_step = Step(
                        id=-1,  # Special ID for synthetic step
                        version_id=auth_tv.id,
                        order=len(auth_module_steps),
                        type=StepType.AUTH_SAVE_CONTEXT,
                        payload={},
                    )
                    auth_module_steps.append(auth_save_step)
                    logger.info(
                        f"Run {run_id}: added AUTH_SAVE_CONTEXT step to auth module"
                    )

                    # Prepend auth steps
                    steps = auth_module_steps + steps
                    logger.info(
                        f"Run {run_id}: total steps after adding auth module: {len(steps)}"
                    )
            else:
                # Reuse existing auth context
                auth_context = get_auth_context_for_test(db, tv.test_case.id)
                if auth_context:
                    cookies_count = len(auth_context.get("cookies", []))
                    storage_items = len(auth_context.get("localStorage", {})) + len(
                        auth_context.get("sessionStorage", {})
                    )
                    logger.info(
                        f"Run {run_id}: Reusing existing auth context with {cookies_count} cookies and {storage_items} storage items"
                    )

                    # Get auth module info for validation
                    auth_test = (
                        db.query(TestCase)
                        .filter(TestCase.id == tv.test_case.auth_module_id)
                        .first()
                    )

                    # If expected_redirect_url is configured, add validation step
                    if auth_test and auth_test.expected_redirect_url:
                        logger.info(
                            f"Run {run_id}: adding AUTH_VALIDATE step to verify auth context"
                        )
                        auth_validate_step = Step(
                            id=-3,  # Special ID for synthetic step
                            version_id=tv.id,
                            order=-1,  # Will run first
                            type=StepType.AUTH_VALIDATE,
                            payload={
                                "loginStartUrl": auth_test.login_start_url,
                                "expectedRedirectUrl": auth_test.expected_redirect_url,
                                "waitTime": 5000,  # 5 second wait for redirects
                            },
                        )
                        steps.insert(0, auth_validate_step)

        # If this is an auth module test itself, add AUTH_SAVE_CONTEXT at the end
        if tv.test_case and tv.test_case.is_auth_module:
            logger.info(
                "Run test is an auth module (is_auth_module=True)", run_id=run_id
            )
            auth_save_step = Step(
                id=-2,  # Special ID for synthetic step
                version_id=tv.id,
                order=len(steps),
                type=StepType.AUTH_SAVE_CONTEXT,
                payload={},
            )
            steps.append(auth_save_step)
            logger.info(
                "Run added AUTH_SAVE_CONTEXT for auth module test", run_id=run_id
            )

        logger.info(
            f"Run {run_id}: loaded test version {tv.id} with {len(steps)} steps"
        )

        # Expand any STEP_MODULE steps
        try:
            expanded_steps = asyncio.run(
                expand_step_modules(steps, db, run.organization_id)
            )
            if len(expanded_steps) != len(steps):
                logger.info(
                    f"Run {run_id}: expanded {len(steps)} steps to {len(expanded_steps)} steps (step modules expanded)"
                )
                steps = expanded_steps
        except Exception as e:
            logger.error(
                "Run failed to expand step modules", run_id=run_id, error=str(e)
            )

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

        # Get base URL
        base_url = None
        if run.ci_meta and isinstance(run.ci_meta, dict):
            base_url = run.ci_meta.get("base_url_override")
        if not base_url and run.environment and run.environment.base_url:
            base_url = run.environment.base_url
        if (
            not base_url
            and tv.test_case
            and tv.test_case.suite
            and tv.test_case.suite.base_url
        ):
            try:
                base_url = tv.test_case.suite.base_url.url
            except AttributeError:
                pass

        logger.info("Run using base URL", run_id=run_id, base_url=base_url or "None")

        # Prepare environment using centralized function
        from backend.app.features.variables.service import get_all_variables_for_runner

        env_vars = get_all_variables_for_runner(
            org_id=run.organization_id,
            suite_id=run.suite_run_id,  # Pass suite ID if this is part of a suite
            scenario_data=run.scenario_data,
            db=db,
            base_url=base_url,
        )

        # Convert steps to CommandPayload format
        commands = []
        for idx, step in enumerate(steps):
            try:
                command = transform_step_to_command(step, run_id, idx)
                commands.append(command.model_dump(by_alias=True))
                logger.info(
                    f"Run {run_id}: converted step {idx} ({step.type.value}) to command"
                )
            except Exception as e:
                logger.error(
                    "Run failed to convert step",
                    run_id=run_id,
                    step_index=idx,
                    error=str(e),
                )
                continue

        logger.info(
            "Run prepared commands for execution",
            run_id=run_id,
            command_count=len(commands),
        )

        # Add SESSION_END command to trigger artifact upload
        session_end_command = {
            "id": f"{run_id}_session_end",
            "verb": "SESSION_END",
            "args": {},
            "meta": {
                "userVisibleTitle": "Upload Artifacts",
                "compiledFrom": "system",
            },
        }
        commands.append(session_end_command)
        logger.info("Run added SESSION_END command for artifact upload", run_id=run_id)

        # Download test files if needed
        test_files = []
        test_files_dir = None
        if tv.test_case.file_references:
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
            test_files_dir = asyncio.run(
                download_test_files(tv.test_case, run.organization_id, db)
            )

        # Track results
        logs_data = []
        network_data = []
        screenshots_data = []
        overall_failed = False
        step_results = {}

        logger.info(
            f"Run {run_id}: Starting test execution - initial overall_failed={overall_failed}"
        )

        # Determine if launcher handles DB operations
        launcher_handles_db = not settings.LOCAL_DEV and steps is not None

        if launcher_handles_db:
            logger.info(
                "Run ECS launcher will handle database operations", run_id=run_id
            )

        # Process with runner
        async def process_runner() -> None:
            nonlocal overall_failed

            # Get auth module configuration if applicable
            login_start_url = None
            expected_redirect_url = None
            if tv.test_case and tv.test_case.auth_module_id:
                auth_test = (
                    db.query(TestCase)
                    .filter(TestCase.id == tv.test_case.auth_module_id)
                    .first()
                )
                if auth_test:
                    login_start_url = auth_test.login_start_url
                    expected_redirect_url = auth_test.expected_redirect_url

            # Build final environment
            auth_context_json = json.dumps(auth_context) if auth_context else ""
            if auth_context:
                logger.info(
                    f"Run {run_id}: Passing AUTH_CONTEXT to runner, size: {len(auth_context_json)} bytes"
                )
            else:
                logger.info(f"Run {run_id}: No AUTH_CONTEXT to pass to runner")

            final_env = {
                "BACKEND_URL": settings.BACKEND_URL or "http://localhost:8000",
                "RUN_ID": run_id,
                "TEST_ID": str(tv.test_case.id),
                "TEST_SLUG": tv.test_case.slug,
                "ORGANIZATION_ID": str(run.organization_id),
                "SUITE_RUN_ID": run.suite_run_id or "",
                "TEST_FILES": json.dumps(test_files) if test_files else "[]",
                "TEST_FILES_DIR": "/test-files" if test_files_dir else "",
                "AUTH_CONTEXT": auth_context_json,
                "IS_AUTH_MODULE": "true" if tv.test_case.is_auth_module else "false",
                "LOGIN_START_URL": login_start_url or "",
                "EXPECTED_REDIRECT_URL": expected_redirect_url or "",
                **env_vars,
            }

            # Add execution context from ci_meta if provided
            if run.ci_meta and run.ci_meta.get("execution_context"):
                final_env["EXECUTION_CONTEXT"] = json.dumps(
                    run.ci_meta["execution_context"]
                )
                logger.info(
                    f"Run {run_id}: using execution context: {run.ci_meta['execution_context']}"
                )

            # Launch the runner with commands
            async with runner_launch(
                run_id,
                commands,
                env=final_env,
                files_dir=test_files_dir,
                base_url=base_url,
                steps=steps
                if not settings.LOCAL_DEV
                else None,  # Pass steps for ECS launcher
            ) as event_stream:
                logger.info(
                    "Run runner launched (v2), processing events", run_id=run_id
                )

                async for event in event_stream:
                    # Forward event to Redis for SSE
                    if isinstance(event, dict):
                        await publish_to_run(run_id, event)

                    # Store logs/network events
                    if event.get("event") == "log":
                        logs_data.append(event)
                    elif event.get("event") == "network":
                        network_data.append(event)
                    elif event.get("event") == "frame":
                        # Handle screenshot frame events from v2
                        screenshots_data.append(event)
                        await publish_to_run(run_id, event)

                    # Handle RunResult events (v2 format)
                    # In v2, the launcher already converts to v1 format with "cmd", "verb", "status"
                    if event.get("cmd") and event.get("status"):
                        cmd_id = event.get("cmd", "")
                        status = event.get("status")  # "passed" or "failed"

                        # Find which step this belongs to
                        for idx, cmd in enumerate(commands):
                            if cmd["id"] == cmd_id:
                                # Check if this command has a corresponding step
                                if idx >= len(steps):
                                    logger.debug(
                                        "Command has no corresponding step",
                                        category=LogCategory.TEST_EXECUTION,
                                        run_id=run_id,
                                        cmd_id=cmd_id,
                                        index=idx,
                                        steps_count=len(steps),
                                    )
                                    break

                                step = steps[idx]

                                # Track step result
                                if idx not in step_results:
                                    step_results[idx] = {
                                        "step": step,
                                        "started_at": datetime.now(timezone.utc),
                                        "status": "running",
                                        "commands": [],
                                        "store": {},
                                    }

                                step_results[idx]["commands"].append(
                                    {
                                        "id": cmd_id,
                                        "status": status,
                                        "error": event.get("error"),
                                        "verb": event.get("verb"),
                                    }
                                )

                                # Update variables from store
                                if event.get("store"):
                                    step_results[idx]["store"].update(event["store"])
                                    logger.info(
                                        f"Run {run_id}: Step {idx} store keys: {list(event['store'].keys())}"
                                    )

                                    # Extract timing data from __timing if present
                                    if "__timing" in event["store"]:
                                        timing_data = event["store"]["__timing"]
                                        logger.info(
                                            f"Run {run_id}: Found __timing data for step {cmd_id}: {timing_data}"
                                        )

                                        # Update started_at with actual start time from runner
                                        if "start" in timing_data:
                                            # Convert milliseconds timestamp to datetime
                                            step_results[idx][
                                                "started_at"
                                            ] = datetime.fromtimestamp(
                                                timing_data["start"] / 1000.0,
                                                tz=timezone.utc,
                                            )
                                            logger.info(
                                                f"Run {run_id}: Updated step {cmd_id} started_at to {step_results[idx]['started_at']}"
                                            )

                                        # Store end time if available
                                        if "end" in timing_data:
                                            step_results[idx][
                                                "ended_at"
                                            ] = datetime.fromtimestamp(
                                                timing_data["end"] / 1000.0,
                                                tz=timezone.utc,
                                            )

                                        # Store duration directly if available
                                        if "duration" in timing_data:
                                            step_results[idx][
                                                "duration_ms"
                                            ] = timing_data["duration"]
                                            logger.info(
                                                f"Run {run_id}: Set duration_ms={timing_data['duration']} for step {cmd_id} (idx={idx})"
                                            )

                                        # Store rrTime for timeline synchronization
                                        if "rrTime" in timing_data:
                                            step_results[idx]["rrTime"] = timing_data[
                                                "rrTime"
                                            ]
                                            # Also store in the regular store for frontend access
                                            if "stored_vars" not in step_results[idx]:
                                                step_results[idx]["stored_vars"] = {}
                                            step_results[idx]["stored_vars"][
                                                "__rrTime"
                                            ] = timing_data["rrTime"]

                                    # Check if this is AUTH_VALIDATE and handle the result
                                    if cmd.get("verb") == "AUTH_VALIDATE" and event.get(
                                        "store"
                                    ):
                                        auth_valid = event["store"].get(
                                            "authValid", True
                                        )
                                        if not auth_valid:
                                            logger.warning(
                                                "Run %s: AUTH_VALIDATE failed - auth context is invalid, auth module should have been run",
                                                run_id,
                                            )
                                            # In a future improvement, we could dynamically inject auth module steps here
                                            # For now, we'll let the test fail at the first step requiring auth
                                            # and log a clear error message
                                            reason = event["store"].get(
                                                "reason", "unknown"
                                            )
                                            logger.error(
                                                "Run %s: Authentication validation failed: %s. The auth module needs to be re-run.",
                                                run_id,
                                                reason,
                                            )

                                    # Check if this is AUTH_SAVE_CONTEXT and save browser context
                                    if (
                                        cmd.get("verb") == "AUTH_SAVE_CONTEXT"
                                        and event["store"].get("saved")
                                        and event["store"].get("browserContext")
                                    ):
                                        try:
                                            context_data = event["store"][
                                                "browserContext"
                                            ]
                                            cookies_count = len(
                                                context_data.get("cookies", [])
                                            )
                                            storage_items = len(
                                                context_data.get("localStorage", {})
                                            ) + len(
                                                context_data.get("sessionStorage", {})
                                            )

                                            logger.info(
                                                f"Run {run_id}: Saving auth context with {cookies_count} cookies and {storage_items} storage items"
                                            )

                                            saved = save_browser_context(
                                                db,
                                                run_id,
                                                context_data,
                                            )

                                            if saved:
                                                logger.info(
                                                    f"Run {run_id}: Successfully saved auth context to database"
                                                )
                                                # Verify it was saved
                                                db.refresh(run)
                                                if run.browser_context:
                                                    logger.info(
                                                        f"Run {run_id}: Verified context saved, size: {len(run.browser_context)} bytes"
                                                    )
                                                else:
                                                    logger.error(
                                                        f"Run {run_id}: Context save verification failed - browser_context is None"
                                                    )
                                            else:
                                                logger.error(
                                                    f"Run {run_id}: Failed to save auth context (save_browser_context returned False)"
                                                )
                                        except Exception as e:
                                            logger.error(
                                                "Run %s: Failed to save browser context: %s",
                                                run_id,
                                                e,
                                            )

                                # Update step status
                                if status in ["failed", "error"]:
                                    step_results[idx]["status"] = "failed"
                                    step_results[idx]["error"] = event.get("error")
                                    overall_failed = True
                                elif (
                                    status == "passed"
                                    and step_results[idx]["status"] == "running"
                                ):
                                    step_results[idx]["status"] = "passed"

                                # Update suite variables if this step stored any
                                if event.get("store") and run.suite_run_id:
                                    from backend.app.features.suites.redis_variables import (
                                        set_suite_variable,
                                    )

                                    try:
                                        for key, value in event["store"].items():
                                            asyncio.create_task(
                                                set_suite_variable(
                                                    run.suite_run_id, key, str(value)
                                                )
                                            )
                                    except Exception as e:
                                        logger.error(
                                            "Run %s: failed to store suite variables: %s",
                                            run_id,
                                            e,
                                        )

                                break

            # After runner completes, get timeline
            try:
                timeline = await get_timeline_from_runner(run_id)
                logger.info(
                    f"Run {run_id}: retrieved timeline with {len(timeline)} entries"
                )
            except Exception as e:
                logger.error("Run failed to get timeline", run_id=run_id, error=str(e))
                timeline = []

        # Run the async process
        try:
            asyncio.run(process_runner())
        except Exception as e:
            logger.error("Run runner execution failed", run_id=run_id, error=str(e))
            overall_failed = True

        # Create StepResult entries and count statuses
        step_counters = {"total": 0, "passed": 0, "failed": 0, "skipped": 0}

        if not launcher_handles_db:
            # Only create step results if launcher isn't handling DB
            for idx, step in enumerate(steps):
                result_data = step_results.get(
                    idx,
                    {
                        "step": step,
                        "status": "skipped",
                        "started_at": datetime.now(timezone.utc),
                    },
                )

                status = StepStatus.passed
                # Normalize runner statuses: treat both 'failed' and 'error' as failed
                if result_data["status"] in ("failed", "error"):
                    status = StepStatus.failed
                    overall_failed = True
                    logger.warning(
                        "Run %s: Step %d FAILED - Setting overall_failed=True. Error: %s",
                        run_id,
                        idx,
                        result_data.get("error", "No error message"),
                    )
                elif result_data["status"] == "skipped":
                    status = StepStatus.skipped

                # Calculate duration_ms - prefer the runner-provided duration
                duration_ms = result_data.get("duration_ms")
                started_at = result_data.get("started_at", datetime.now(timezone.utc))
                ended_at = result_data.get("ended_at", datetime.now(timezone.utc))

                # If we don't have duration from runner, calculate it
                if duration_ms is None and isinstance(started_at, datetime):
                    duration_ms = int((ended_at - started_at).total_seconds() * 1000)

                # Check what's in the store for debugging
                store_data = result_data.get("store", {})
                timing_from_store = (
                    store_data.get("__timing", {}) if "__timing" in store_data else None
                )

                logger.info(
                    f"Run {run_id}: Step {idx} timing - started_at: {started_at}, ended_at: {ended_at}, duration_ms: {duration_ms}, has_timing_data: {'__timing' in store_data}, timing_from_store: {timing_from_store}, result_data_keys: {list(result_data.keys())}"
                )

                # Extract description from step payload
                step_description = None
                if hasattr(step, "payload") and step.payload:
                    step_description = step.payload.get(
                        "description"
                    ) or step.payload.get("title")

                step_result = StepResultCreate(
                    run_id=run_id,
                    order=idx,
                    action_id=str(step.id),
                    status=status,
                    started_at=started_at,
                    ended_at=ended_at,
                    duration_ms=duration_ms,
                    error_message=result_data.get("error"),
                    stored_vars=result_data.get("store", {}),
                    verb=step.type if hasattr(step, "type") else None,
                    description=step_description,
                )
                create_step_result(db, step_result)
                increment_step_status(status.value)

                # Count step statuses
                step_counters["total"] += 1
                if status == StepStatus.passed:
                    step_counters["passed"] += 1
                elif status == StepStatus.failed:
                    step_counters["failed"] += 1
                elif status == StepStatus.skipped:
                    step_counters["skipped"] += 1

            # Final guard: ensure overall_failed reflects any counted failed steps
            if step_counters["failed"] > 0 and not overall_failed:
                logger.warning(
                    "Run %s: Adjusting overall_failed=True based on step_counters.failed=%d",
                    run_id,
                    step_counters["failed"],
                )
                overall_failed = True

            # Update run status and step counts
            logger.info(
                f"Run {run_id}: Final status determination - overall_failed={overall_failed}, passed={step_counters['passed']}, failed={step_counters['failed']}, skipped={step_counters['skipped']}, total={step_counters['total']}"
            )

            # Determine final run status
            final_status = RunStatus.failed if overall_failed else RunStatus.completed
            logger.warning(
                "Run %s: Setting final status to '%s' (overall_failed=%s, failed_steps=%d)",
                run_id,
                final_status.value,
                overall_failed,
                step_counters["failed"],
            )

            run.status = final_status
            run.ended_at = datetime.now(timezone.utc)
            run.steps_total = step_counters["total"]
            run.steps_passed = step_counters["passed"]
            run.steps_failed = step_counters["failed"]
            run.steps_error = step_counters["failed"]  # For backward compatibility

            # Set artifact URLs (runner v2 uploads to S3 in SESSION_END handler)
            if settings.S3_BUCKET:
                s3_bucket = settings.S3_BUCKET
                s3_prefix = f"runs/{run_id}"

                run.logs_url = f"s3://{s3_bucket}/{s3_prefix}/console.ndjson.gz"
                run.network_url = f"s3://{s3_bucket}/{s3_prefix}/network.har.gz"
                run.artefacts_url = f"s3://{s3_bucket}/{s3_prefix}/manifest.json"
                run.frames_url = f"s3://{s3_bucket}/{s3_prefix}/frames"
                run.timeline_url = f"s3://{s3_bucket}/{s3_prefix}"
                run.rrweb_url = f"s3://{s3_bucket}/{s3_prefix}/rrweb.ndjson.gz"

                logger.info(
                    f"Run {run_id}: artifacts will be available at {run.artefacts_url}"
                )

            # Calculate and save run duration
            duration = (run.ended_at - run.started_at).total_seconds()
            run.duration_ms = int(duration * 1000)  # Convert seconds to milliseconds

            db.commit()
        else:
            # Launcher handled DB operations
            logger.info(
                f"Run {run_id}: Skipping DB operations - handled by ECS launcher"
            )

            # Still need to calculate duration for the return value
            if run.started_at and run.ended_at:
                duration = (run.ended_at - run.started_at).total_seconds()
            else:
                duration = 0.0

        try:
            observe_run_duration(
                run.duration_ms,  # int: duration in milliseconds
                run.trigger.value,  # str: trigger type
                run.status.value,  # str: status
            )
        except (TypeError, AttributeError) as e:
            logger.error(f"Run {run_id}: Failed to observe run duration: {e}")
            logger.debug(f"Duration type: {type(duration)}, value: {duration}")

        logger.info(
            f"Run {run_id}: completed with status {run.status.value} in {duration:.2f}s"
        )

        return RunExecutorResult(
            status=run.status.value,
            run_id=run_id,
            error=None,
            error_detail=None,
            duration=duration,
            steps_executed=len(steps),
        )

    except SoftTimeLimitExceeded:
        logger.error("Run test execution timed out after 25 minutes", run_id=run_id)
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
                import uuid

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
                logger.info(
                    "Run marked as system_exception due to timeout", run_id=run_id
                )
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
            steps_executed=step_counters["total"] if "step_counters" in locals() else 0,
        )

    except Exception as e:
        logger.error("Run unexpected error", run_id=run_id, error=str(e))
        if run:
            run.status = RunStatus.failed
            run.ended_at = datetime.now(timezone.utc)
            db.commit()
        return RunExecutorResult(
            status="failed",
            run_id=run_id,
            error=str(e),
            error_detail=None,
            duration=None,
            steps_executed=None,
        )

    finally:
        # Cleanup
        if test_files_dir and os.path.exists(test_files_dir):
            try:
                shutil.rmtree(test_files_dir)
            except Exception as e:
                logger.warning("Failed to cleanup test files", error=str(e))
        db.close()


# For backward compatibility
run_executor = run_executor_v2 if settings.RUNNER_VERSION == "v2" else run_executor_v1
