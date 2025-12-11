"""
Service layer for run operations that require more complex business logic.
"""

import asyncio
import gzip
import json
from datetime import datetime, timedelta, timezone
from typing import Any, AsyncGenerator, Dict, List, Optional, TypedDict

import boto3
from sqlalchemy import desc
from sqlalchemy.orm import Session

from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.crypto import CryptoService
from backend.app.features.runs import crud
from backend.app.features.runs.models import Run, RunStatus, RunTrigger
from backend.app.features.runs.schemas import (
    FrameManifest,
    ReplayManifest,
    ReplayTimeline,
    RunCreate,
    RunRequestPayload,
    RunUpdate,
)
from backend.app.features.tests.models import TestCase, TestVersion
from backend.app.features.worker.types import AuthContext
from backend.app.redis_client import get_redis

logger = get_logger(__name__)


# Redis auth context caching helpers
def _get_auth_context_redis_key(
    org_id: int, auth_module_slug: str, environment_name: str = "default"
) -> str:
    """Generate Redis key for auth context storage."""
    return f"auth_context:{org_id}:{auth_module_slug}:{environment_name}"


def _get_crypto_service() -> CryptoService:
    """Get crypto service for auth context encryption."""
    encryption_key = settings.AUTH_CONTEXT_ENCRYPTION_KEY
    if encryption_key:
        return CryptoService(encryption_key)
    else:
        # Fall back to default crypto service
        return CryptoService()


async def _save_auth_context_to_redis(
    org_id: int,
    auth_module_slug: str,
    environment_name: str,
    context_data: Dict[str, Any],
) -> bool:
    """Save encrypted auth context to Redis with TTL."""
    try:
        redis_client = await get_redis()
        crypto = _get_crypto_service()

        key = _get_auth_context_redis_key(org_id, auth_module_slug, environment_name)

        # Add metadata
        cache_data = {
            "encrypted_context": crypto.encrypt_dict(context_data),
            "metadata": {
                "created_at": datetime.now(timezone.utc).isoformat(),
                "expires_at": (
                    datetime.now(timezone.utc)
                    + timedelta(hours=settings.AUTH_CONTEXT_TTL_HOURS)
                ).isoformat(),
                "auth_module_slug": auth_module_slug,
                "environment": environment_name,
            },
        }

        # Set with TTL
        await redis_client.set(
            key,
            json.dumps(cache_data),
            ex=int(timedelta(hours=settings.AUTH_CONTEXT_TTL_HOURS).total_seconds()),
        )

        logger.info(
            "Saved auth context to Redis",
            category=LogCategory.AUTH,
            redis_key=key,
            org_id=org_id,
            auth_module=auth_module_slug,
        )
        return True

    except Exception as e:
        logger.error(
            "Failed to save auth context to Redis",
            category=LogCategory.AUTH,
            error=str(e),
            redis_key=key,
        )
        return False


async def _get_auth_context_from_redis(
    org_id: int, auth_module_slug: str, environment_name: str = "default"
) -> Optional[Dict[str, Any]]:
    """Get decrypted auth context from Redis if valid."""
    try:
        redis_client = await get_redis()
        crypto = _get_crypto_service()

        key = _get_auth_context_redis_key(org_id, auth_module_slug, environment_name)
        cached = await redis_client.get(key)

        if not cached:
            return None

        cache_data = json.loads(cached)

        # Check expiration
        expires_at = datetime.fromisoformat(cache_data["metadata"]["expires_at"])
        if datetime.now(timezone.utc) >= expires_at:
            await redis_client.delete(key)
            logger.info(
                "Expired auth context deleted from Redis",
                category=LogCategory.AUTH,
                redis_key=key,
                expired=True,
            )
            return None

        # Decrypt and return
        context_data: Dict[str, Any] = crypto.decrypt_dict(
            cache_data["encrypted_context"]
        )
        logger.info(
            "Retrieved auth context from Redis",
            category=LogCategory.AUTH,
            redis_key=key,
            has_content=bool(context_data),
        )
        return context_data

    except Exception as e:
        logger.error(
            "Failed to get auth context from Redis",
            category=LogCategory.AUTH,
            error=str(e),
            redis_key=key,
        )
        return None


async def invalidate_auth_context_cache(
    db: Session, auth_module_id: int, org_id: Optional[int] = None
) -> bool:
    """Invalidate cached auth context for a specific auth module."""
    try:
        # Get auth module details
        auth_module = db.query(TestCase).filter(TestCase.id == auth_module_id).first()
        if not auth_module:
            return False

        org_id = org_id or auth_module.organization_id

        # Delete all environment variations
        redis_client = await get_redis()
        pattern = f"auth_context:{org_id}:{auth_module.slug}:*"

        # Find all matching keys
        keys = []
        async for key in redis_client.scan_iter(pattern):
            keys.append(key)

        # Delete them
        if keys:
            await redis_client.delete(*keys)
            logger.info(
                "Invalidated cached contexts for auth module",
                category=LogCategory.AUTH,
                count=len(keys),
                auth_module_slug=auth_module.slug,
            )

        return True

    except Exception as e:
        logger.error(
            "Failed to invalidate auth context cache",
            category=LogCategory.AUTH,
            error=str(e),
        )
        return False


class AuthStrategy(TypedDict):
    """Strategy for handling authentication during test execution."""

    should_validate_auth: bool
    should_run_auth_module: bool
    initial_nav_url: Optional[str]
    auth_steps_to_skip: List[str]  # List of step IDs to skip if auth is valid
    expected_redirect_url: Optional[str]


async def determine_auth_strategy(
    test: TestCase,
    auth_context: Optional[AuthContext],
    environment_name: str = "default",
    db: Optional[Session] = None,
) -> AuthStrategy:
    """
    Determine the authentication strategy for a test run.

    This centralizes all auth-related decisions to ensure consistency
    across warm pool, fresh runners, and Studio execution.

    Args:
        test: The test case to execute
        auth_context: Existing auth context (if any)
        environment_name: Environment name for context lookup
        db: Database session (optional, for future auth module queries)

    Returns:
        AuthStrategy with all auth-related decisions
    """
    # Get base URL from test's suite
    base_url = None
    if db and test.suite_id:
        from backend.app.features.suites.models import Suite
        from backend.app.features.tests.models import BaseUrl

        suite = db.query(Suite).filter(Suite.id == test.suite_id).first()
        if suite and suite.base_url_id:
            base_url_obj = (
                db.query(BaseUrl).filter(BaseUrl.id == suite.base_url_id).first()
            )
            if base_url_obj:
                base_url = base_url_obj.url

    # Default strategy - no auth needed
    strategy: AuthStrategy = {
        "should_validate_auth": False,
        "should_run_auth_module": False,
        "initial_nav_url": base_url,
        "auth_steps_to_skip": [],
        "expected_redirect_url": None,
    }

    # Check if test has an auth module
    if not test.auth_module_id:
        logger.info(
            "No auth module configured for test",
            category=LogCategory.AUTH,
            test_id=test.id,
        )
        return strategy

    # Get auth module details if we have a database session
    auth_module = None
    if db is not None and test.auth_module_id:
        auth_module = (
            db.query(TestCase).filter(TestCase.id == test.auth_module_id).first()
        )

    # Extract auth module URLs directly from the auth module TestCase
    expected_redirect_url = None
    login_start_url = None

    if auth_module:
        # Get URLs directly from the auth module TestCase
        expected_redirect_url = auth_module.expected_redirect_url
        login_start_url = auth_module.login_start_url or base_url

    # Update strategy with auth module info
    strategy["expected_redirect_url"] = expected_redirect_url

    # Determine if we should validate existing auth
    if auth_context and expected_redirect_url:
        strategy["should_validate_auth"] = True
        strategy[
            "initial_nav_url"
        ] = expected_redirect_url  # Navigate to expected URL first

        # If validation passes, we'll skip all auth steps
        # The runner will check if we're at expected_redirect_url
        # and skip auth module execution if we are
        strategy["auth_steps_to_skip"] = [
            "all"
        ]  # Special marker to skip entire auth module
    else:
        # No valid auth context or no expected redirect URL
        # Need to run auth module from the beginning
        strategy["should_run_auth_module"] = True
        strategy["initial_nav_url"] = login_start_url or base_url

    logger.info(
        "Determined auth strategy for test",
        category=LogCategory.AUTH,
        test_id=test.id,
        should_validate_auth=strategy["should_validate_auth"],
        should_run_auth_module=strategy["should_run_auth_module"],
        initial_nav_url=strategy["initial_nav_url"],
        expected_redirect_url=strategy["expected_redirect_url"],
    )

    return strategy


def generate_error_summary(run: Run, db: Session) -> Optional[str]:
    """
    Generate a concise error summary for a failed run.

    Args:
        run: The failed run
        db: Database session

    Returns:
        Concise error description or None if not applicable
    """
    if run.status not in [RunStatus.failed, RunStatus.system_exception]:
        return None

    # Check for platform errors first (for system_exception status)
    if run.platform_error:
        return str(run.platform_error)

    logger.info(
        "Generating error summary for run",
        category=LogCategory.TEST_EXECUTION,
        run_id=run.id,
    )

    # First check if we have AI failure analysis
    if run.ai_failure_analysis and isinstance(run.ai_failure_analysis, dict):
        root_cause = run.ai_failure_analysis.get("root_cause")
        if root_cause:
            # Truncate if too long
            return str(
                root_cause[:150] + "..." if len(root_cause) > 150 else root_cause
            )

    # Fall back to first failed step error
    from backend.app.features.runs.models import StepResult

    failed_step = (
        db.query(StepResult)
        .filter(StepResult.run_id == run.id, StepResult.status == "failed")
        .order_by(StepResult.order)
        .first()
    )

    if failed_step and failed_step.error_message:
        # Clean up common error patterns
        error_msg = failed_step.error_message

        # Remove stack traces and long technical details
        if "\n" in error_msg:
            error_msg = error_msg.split("\n")[0]

        # Simplify common errors
        if "TimeoutError" in error_msg:
            if "selector" in error_msg:
                # Extract selector if possible
                import re

                selector_match = re.search(r"`([^`]+)`", error_msg)
                if selector_match:
                    return f"Timeout waiting for element: {selector_match.group(1)}"
            return "Page element timeout"
        elif "element_not_found" in error_msg or "Element not found" in error_msg:
            # Extract selector if possible
            import re

            selector_match = re.search(
                r"selector[:\s]+([^\s,]+)", error_msg, re.IGNORECASE
            )
            if selector_match:
                return f"Element not found: {selector_match.group(1)}"
            return "Element not found on page"
        elif "element_not_visible" in error_msg:
            return "Element exists but not visible"
        elif "element_disabled" in error_msg:
            return "Element is disabled"
        elif "navigation_blocked" in error_msg:
            return "Navigation blocked (localhost/file URL)"

        # Truncate if too long
        return str(error_msg[:150] + "..." if len(error_msg) > 150 else error_msg)

    return "Test failed"


def generate_suite_error_summary(suite_run_id: str, db: Session) -> Optional[str]:
    """
    Generate a concise error summary for a failed suite run.

    Args:
        suite_run_id: The suite run ID
        db: Database session

    Returns:
        Concise error description summarizing failed tests
    """
    # Get all failed runs for this suite
    failed_runs = (
        db.query(Run)
        .filter(Run.suite_run_id == suite_run_id, Run.status == RunStatus.failed)
        .all()
    )

    if not failed_runs:
        return None

    # If only one test failed, return its error summary
    if len(failed_runs) == 1:
        error_summary = generate_error_summary(failed_runs[0], db)
        return error_summary

    # Multiple tests failed - try to find common patterns
    error_summaries = []
    for run in failed_runs[:3]:  # Look at first 3 failed tests
        summary = generate_error_summary(run, db)
        if summary and summary != "Test failed":
            error_summaries.append(summary)

    if not error_summaries:
        return f"{len(failed_runs)} tests failed"

    # If all errors are similar, show one with count
    if len(set(error_summaries)) == 1:
        return f"{error_summaries[0]} ({len(failed_runs)} tests)"

    # Show first error with count of others
    return f"{error_summaries[0]} + {len(failed_runs) - 1} more failures"


def cancel_run(db: Session, run_id: str, org_id: Optional[int] = None) -> Optional[Run]:
    """
    Cancel a run if it's still queued or running.

    Args:
        db: Database session
        run_id: Run ID to cancel
        org_id: Organization ID for authorization

    Returns:
        Updated run if successful, None if not found
    """
    run = crud.get_run(db, run_id, org_id)
    if not run:
        return None

    # Only cancel if not completed
    if run.status in ["queued", "running"]:
        update_data = RunUpdate(status=RunStatus.aborted)
        return crud.update_run(db, run_id, org_id, update_data)

    return run


def get_s3_client() -> boto3.client:
    """Get configured S3 client."""
    client = boto3.client(
        "s3",
        region_name=settings.AWS_REGION,
        aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
        aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
    )
    return client


def parse_s3_url(s3_url: str) -> tuple[str, str]:
    """Parse S3 URL into bucket and key."""
    if s3_url.startswith("s3://"):
        s3_url = s3_url[5:]

    parts = s3_url.split("/", 1)
    return parts[0], parts[1] if len(parts) > 1 else ""


async def get_replay_manifest(
    db: Session, run_id: str, org_id: int
) -> Optional[ReplayManifest]:
    """
    Get replay manifest for a run.

    Args:
        db: Database session
        run_id: Run ID
        org_id: Organization ID

    Returns:
        Replay manifest or None if not found
    """
    run = crud.get_run(db, run_id, org_id)
    if not run or not run.artefacts_url:
        return None

    try:
        s3_client = get_s3_client()
        bucket, key_prefix = parse_s3_url(run.artefacts_url)

        # Try to get manifest.json
        try:
            response = s3_client.get_object(
                Bucket=bucket, Key=f"{key_prefix}/manifest.json"
            )
            json.loads(response["Body"].read())
        except Exception:
            # Fallback: create manifest from available data
            {
                "runId": run_id,
                "version": "1.0",
                "recordedAt": run.created_at.isoformat(),
                "stepsCount": 0,
                "hasLogs": False,
                "hasNetwork": False,
                "hasScreenshots": False,
                "hasFrames": False,
            }

        # Build step data
        steps = []
        step_results = crud.get_run_with_step_results(db, run_id, org_id)
        if step_results and step_results.step_results:
            for step in step_results.step_results:
                step_id = step.action_id or f"step-{step.order}"
                logger.debug(
                    "Building manifest for step",
                    step_id=step_id,
                    action_id=step.action_id,
                    order=step.order,
                )

                # Determine step type display
                step_type = step.verb.value if step.verb else None
                if not step_type and step.description:
                    # Try to extract a meaningful type from description if verb is missing
                    desc_lower = step.description.lower()
                    if "navigate" in desc_lower or "go to" in desc_lower:
                        step_type = "NAVIGATE"
                    elif "click" in desc_lower:
                        step_type = "CLICK"
                    elif (
                        "type" in desc_lower
                        or "enter" in desc_lower
                        or "fill" in desc_lower
                    ):
                        step_type = "TYPE"
                    elif "wait" in desc_lower:
                        step_type = "WAIT"
                    elif (
                        "assert" in desc_lower
                        or "check" in desc_lower
                        or "verify" in desc_lower
                    ):
                        step_type = "ASSERT"
                    else:
                        step_type = "STEP"
                elif not step_type:
                    step_type = "STEP"

                steps.append(
                    {
                        "stepId": step_id,
                        "actionId": step_id,
                        "type": step_type,
                        "status": step.status.value,
                        "description": step.description or f"Step {step.order + 1}",
                        "startTime": step.started_at or run.created_at,
                        "endTime": step.ended_at or step.started_at or run.created_at,
                        "duration": step.duration_ms or 0,
                        "screenshots": {
                            "stepId": step_id,
                            "beforeUrl": f"/api/v1/runs/{run_id}/replay/screenshot/{step_id}/before",
                            "afterUrl": f"/api/v1/runs/{run_id}/replay/screenshot/{step_id}/after",
                        },
                        "consoleLogsCount": 0,
                        "networkRequestsCount": 0,
                        # Error and debugging fields
                        "error": step.error_message,
                        "errorDetails": step.error_details,
                        "assertionResult": step.assertion_result,
                        "elementInfo": step.element_info,
                        "storedVars": step.stored_vars,
                    }
                )

        # Check for frame data
        has_frames = False
        frames_url = None
        timeline_url = None

        if run.frames_url:
            has_frames = True
            frames_url = run.frames_url
            timeline_url = run.timeline_url

        return ReplayManifest(
            runId=run_id,
            recordedAt=run.created_at,
            stepsCount=len(steps),
            steps=steps,
            consoleUrl=f"/api/v1/runs/{run_id}/replay/console",
            networkUrl=f"/api/v1/runs/{run_id}/replay/network",
            screenshotsBaseUrl=f"/api/v1/runs/{run_id}/replay/screenshot",
            hasFrames=has_frames,
            framesUrl=frames_url,
            timelineUrl=timeline_url,
        )

    except Exception as e:
        logger.error("Error getting replay manifest", run_id=run_id, error=str(e))
        return None


async def get_screenshot_url(
    db: Session, run_id: str, step_id: str, timing: str, org_id: int
) -> Optional[str]:
    """Get pre-signed URL for a screenshot."""
    logger.info(
        "get_screenshot_url called",
        category=LogCategory.INTEGRATION,
        run_id=run_id,
        step_id=step_id,
        timing=timing,
        org_id=org_id,
    )

    run = crud.get_run(db, run_id, org_id)
    if not run:
        logger.error(
            "Run not found",
            category=LogCategory.TEST_EXECUTION,
            run_id=run_id,
            org_id=org_id,
        )
        return None

    if not run.artefacts_url:
        logger.error(
            "Run has no artefacts_url",
            category=LogCategory.TEST_EXECUTION,
            run_id=run_id,
        )
        return None

    try:
        logger.info(
            "Run artefacts URL found",
            category=LogCategory.INTEGRATION,
            artefacts_url=run.artefacts_url,
        )

        artifact_url = run.artefacts_url
        if artifact_url.endswith("/manifest.json"):
            artifact_url = artifact_url.rsplit("/manifest.json", 1)[0]
            logger.info(
                "Stripped manifest.json from artifact URL",
                category=LogCategory.INTEGRATION,
                new_url=artifact_url,
            )

        s3_client = get_s3_client()
        bucket, key_prefix = parse_s3_url(artifact_url)
        key = f"{key_prefix}/screenshots/{step_id}-{timing}.png"

        logger.info(
            "S3 screenshot location",
            category=LogCategory.INTEGRATION,
            bucket=bucket,
            key=key,
        )

        # Check if the object exists in S3
        try:
            s3_client.head_object(Bucket=bucket, Key=key)
            logger.info(
                "Screenshot object exists in S3",
                category=LogCategory.INTEGRATION,
                key=key,
            )
        except s3_client.exceptions.NoSuchKey:
            logger.error(
                "Screenshot object not found in S3",
                category=LogCategory.INTEGRATION,
                key=key,
            )
            # List what's actually in the screenshots directory
            try:
                response = s3_client.list_objects_v2(
                    Bucket=bucket, Prefix=f"{key_prefix}/screenshots/", MaxKeys=20
                )
                if "Contents" in response:
                    logger.info(
                        "Found objects in screenshots directory",
                        category=LogCategory.INTEGRATION,
                        count=len(response["Contents"]),
                        objects=[obj["Key"] for obj in response["Contents"]],
                    )
                else:
                    logger.error(
                        "No objects found in screenshots directory",
                        category=LogCategory.INTEGRATION,
                        prefix=f"{key_prefix}/screenshots/",
                    )
            except Exception as list_err:
                logger.error(
                    "Failed to list S3 objects",
                    category=LogCategory.INTEGRATION,
                    error=str(list_err),
                )
            return None
        except Exception as head_err:
            logger.error(
                "Failed to check S3 object existence",
                category=LogCategory.INTEGRATION,
                error=str(head_err),
            )

        # Generate pre-signed URL
        url: str = s3_client.generate_presigned_url(
            "get_object",
            Params={"Bucket": bucket, "Key": key},
            ExpiresIn=3600,  # 1 hour
        )
        logger.info(
            "Generated pre-signed URL successfully", category=LogCategory.INTEGRATION
        )
        return url

    except Exception as e:
        logger.error(
            "Exception in get_screenshot_url",
            category=LogCategory.INTEGRATION,
            exception_type=type(e).__name__,
            error=str(e),
        )
        import traceback

        logger.error(
            "Screenshot URL exception traceback",
            category=LogCategory.INTEGRATION,
            traceback=traceback.format_exc(),
        )
        return None


async def get_network_stream(
    db: Session, run_id: str, org_id: int
) -> AsyncGenerator[str, None]:
    """Stream network HAR data."""
    run = crud.get_run(db, run_id, org_id)
    if not run or not run.artefacts_url:
        yield '{"log": {"entries": []}}'
        return

    try:
        s3_client = get_s3_client()
        bucket, key_prefix = parse_s3_url(run.artefacts_url)

        # Try to get network.har.gz
        response = s3_client.get_object(
            Bucket=bucket, Key=f"{key_prefix}/network.har.gz"
        )

        compressed_data = response["Body"].read()
        har_data = gzip.decompress(compressed_data)
        yield har_data.decode("utf-8")

    except Exception as e:
        logger.error("Error streaming network data", run_id=run_id, error=str(e))
        yield '{"log": {"entries": []}}'


async def get_console_stream(
    db: Session, run_id: str, org_id: int
) -> AsyncGenerator[str, None]:
    """Stream console logs."""
    run = crud.get_run(db, run_id, org_id)
    if not run or not run.artefacts_url:
        return

    try:
        s3_client = get_s3_client()
        bucket, key_prefix = parse_s3_url(run.artefacts_url)

        # Try to get console.ndjson.gz
        response = s3_client.get_object(
            Bucket=bucket, Key=f"{key_prefix}/console.ndjson.gz"
        )

        compressed_data = response["Body"].read()
        logs_data = gzip.decompress(compressed_data)

        for line in logs_data.decode("utf-8").split("\n"):
            if line.strip():
                yield line + "\n"

    except Exception as e:
        logger.error("Error streaming console data", run_id=run_id, error=str(e))


async def get_rrweb_stream(
    db: Session, run_id: str, org_id: int
) -> AsyncGenerator[str, None]:
    """
    Stream rrweb recording data from S3.

    Args:
        db: Database session
        run_id: Run ID
        org_id: Organization ID

    Yields:
        NDJSON lines of rrweb events
    """
    logger.info(
        "Starting rrweb stream",
        category=LogCategory.TEST_EXECUTION,
        run_id=run_id,
        org_id=org_id,
    )
    run = crud.get_run(db, run_id, org_id)
    if not run or not run.rrweb_url:
        logger.warning(
            "No run or rrweb_url found",
            category=LogCategory.TEST_EXECUTION,
            run_id=run_id,
        )
        yield ""
        return

    try:
        logger.info(
            "Fetching rrweb data from S3",
            category=LogCategory.INTEGRATION,
            rrweb_url=run.rrweb_url,
        )
        s3_client = get_s3_client()
        bucket, key = parse_s3_url(run.rrweb_url)
        logger.debug(
            "S3 location for rrweb data",
            category=LogCategory.INTEGRATION,
            bucket=bucket,
            key=key,
        )

        # Get the gzipped rrweb data from S3 as a stream
        response = s3_client.get_object(Bucket=bucket, Key=key)
        gz = gzip.GzipFile(fileobj=response["Body"])

        # Stream decompress line by line
        line_count = 0
        for line in iter(lambda: gz.readline(), b""):
            if line.strip():
                line_count += 1
                yield line.decode("utf-8")

        logger.info(
            "Successfully streamed rrweb data",
            category=LogCategory.TEST_EXECUTION,
            run_id=run_id,
            line_count=line_count,
        )

    except Exception as e:
        logger.error(
            "Error streaming rrweb data",
            category=LogCategory.TEST_EXECUTION,
            run_id=run_id,
            error=str(e),
        )
        yield ""


# NEW: Frame-related service functions
async def get_frame_manifest_from_s3(
    db: Session, run_id: str, org_id: int
) -> Optional[FrameManifest]:
    """Get frame manifest from S3."""
    logger.debug("Getting frame manifest from S3", run_id=run_id, org_id=org_id)
    run = crud.get_run(db, run_id, org_id)
    logger.debug("Run lookup result", run_id=run_id, found=run is not None)
    if not run or not run.frames_url:
        logger.debug("No run or frames URL", run_id=run_id, frames_url=run.frames_url if run else None)
        return None

    try:
        s3_client = get_s3_client()
        logger.debug("Run frames URL", frames_url=run.frames_url)
        bucket, key_prefix = parse_s3_url(run.frames_url)

        response = s3_client.get_object(
            Bucket=bucket, Key=f"{key_prefix}/manifest.json"
        )
        manifest_data = json.loads(response["Body"].read())

        # Provide defaults for missing fields
        return FrameManifest(
            frameRate=manifest_data.get("frameRate", 30),  # Default 30 fps
            totalFrames=manifest_data.get("totalFrames", 0),
            duration=manifest_data.get("duration", 0),
            startTime=manifest_data.get(
                "startTime", int(datetime.now(timezone.utc).timestamp() * 1000)
            ),
            framesBaseUrl=f"/api/v1/runs/{run_id}/replay/frames",
        )

    except Exception as e:
        logger.error("Error getting frame manifest", run_id=run_id, error=str(e))
        return None


async def get_frame_url(
    db: Session, run_id: str, frame_number: int, org_id: int
) -> Optional[str]:
    """Get pre-signed URL for a specific frame."""
    run = crud.get_run(db, run_id, org_id)
    if not run or not run.frames_url:
        return None

    try:
        s3_client = get_s3_client()
        bucket, key_prefix = parse_s3_url(run.frames_url)
        key = f"{key_prefix}/frame_{str(frame_number).zfill(6)}.webp"

        # Generate pre-signed URL with long expiration for caching
        url: str = s3_client.generate_presigned_url(
            "get_object",
            Params={"Bucket": bucket, "Key": key},
            ExpiresIn=86400,  # 24 hours
        )
        return url

    except Exception as e:
        logger.error("Error getting frame URL", run_id=run_id, frame_number=frame_number, error=str(e))
        return None


async def get_timeline_from_s3(
    db: Session, run_id: str, org_id: int
) -> Optional[ReplayTimeline]:
    """Get timeline data from S3."""
    run = crud.get_run(db, run_id, org_id)
    if not run or not run.timeline_url:
        return None

    try:
        s3_client = get_s3_client()
        bucket, key_prefix = parse_s3_url(run.timeline_url)

        response = s3_client.get_object(
            Bucket=bucket, Key=f"{key_prefix}/timeline.json"
        )
        timeline_data = json.loads(response["Body"].read())

        # Convert timestamp strings to integers if needed
        entries = timeline_data.get("entries", [])
        for entry in entries:
            if isinstance(entry.get("timestamp"), str):
                # Parse ISO date string and convert to milliseconds since epoch
                dt = datetime.fromisoformat(entry["timestamp"].replace("Z", "+00:00"))
                entry["timestamp"] = int(dt.timestamp() * 1000)

        # Get frame manifest - but don't fail if it's not available
        frame_manifest = await get_frame_manifest_from_s3(db, run_id, org_id)

        # If no frame manifest, create a minimal one
        if not frame_manifest:
            frame_manifest = FrameManifest(
                frameRate=30,  # Default frame rate
                totalFrames=0,
                duration=0,
                startTime=int(datetime.now(timezone.utc).timestamp() * 1000),
                framesBaseUrl=f"/api/v1/runs/{run_id}/replay/frames",
            )

        # Log what we're returning
        logger.info(
            "Returning timeline from S3",
            category=LogCategory.TEST_EXECUTION,
            entry_count=len(entries),
        )
        if entries:
            entry_types: Dict[str, int] = {}
            for entry in entries:
                entry_type = entry.get("type", "unknown")
                entry_types[entry_type] = entry_types.get(entry_type, 0) + 1
            logger.info(
                "Timeline entry breakdown",
                category=LogCategory.TEST_EXECUTION,
                entry_types=entry_types,
            )

        return ReplayTimeline(
            runId=timeline_data.get("runId", run_id),
            entries=entries,
            frameManifest=frame_manifest,
        )

    except Exception as e:
        logger.error("Error getting timeline data", run_id=run_id, error=str(e))
        return None


def get_run_metrics(db: Session, run_id: str, org_id: int) -> Dict[str, object]:
    """
    Get metrics for a run.

    Args:
        db: Database session
        run_id: Run ID
        org_id: Organization ID

    Returns:
        Run metrics
    """
    run = crud.get_run(db, run_id, org_id)
    if not run:
        return {}

    step_counts = crud.get_run_step_counts(db, run_id)

    return {
        "total_steps": step_counts.get("total", 0),
        "passed_steps": step_counts.get("passed", 0),
        "failed_steps": step_counts.get("failed", 0),
        "error_steps": step_counts.get("error", 0),
        "duration_ms": run.duration_ms,
    }


def schedule_run(
    db: Session,
    org_id: int,
    payload: RunRequestPayload,
    test_version_id: int,
    user_id: Optional[int] = None,
) -> Run:
    """
    Schedule a new run.

    Args:
        db: Database session
        org_id: Organization ID
        payload: Run request payload
        test_version_id: Test version ID
        user_id: User ID

    Returns:
        Created run
    """
    run_data = RunCreate(
        organization_id=org_id,
        test_version_id=test_version_id,
        trigger=payload.trigger,
        environment_id=payload.environment_id,
        user_id=user_id,
        ci_meta=payload.ci_meta,
    )

    return crud.create_run(db, run_data)


def save_browser_context(
    db: Session, run_id: str, context_data: Dict[str, Any]
) -> bool:
    """Save browser context (cookies, localStorage, sessionStorage) from a run."""
    logger.info(
        "Attempting to save browser context",
        category=LogCategory.TEST_EXECUTION,
        run_id=run_id,
    )

    try:
        run = db.query(Run).filter(Run.id == run_id).first()
        if not run:
            logger.error(
                "Run not found for context save",
                category=LogCategory.TEST_EXECUTION,
                run_id=run_id,
            )
            return False

        # Log details about what we're saving
        cookies_count = len(context_data.get("cookies", []))
        local_storage = context_data.get("localStorage", {})
        session_storage = context_data.get("sessionStorage", {})
        storage_count = len(local_storage) + len(session_storage)

        logger.info(
            "Saving browser context data",
            category=LogCategory.TEST_EXECUTION,
            run_id=run_id,
            cookies_count=cookies_count,
            storage_count=storage_count,
        )

        # Log some cookie details for debugging
        if cookies_count > 0:
            cookie_domains = set()
            for cookie in context_data.get("cookies", []):
                if isinstance(cookie, dict) and "domain" in cookie:
                    cookie_domains.add(cookie["domain"])
            logger.info(
                "Cookie domains being saved",
                category=LogCategory.TEST_EXECUTION,
                domains=list(cookie_domains),
            )

        # Store as JSON string
        context_json = json.dumps(context_data)
        run.browser_context = context_json
        run.context_saved_at = datetime.now(timezone.utc)

        logger.info(
            "Browser context save details",
            category=LogCategory.TEST_EXECUTION,
            context_size=len(context_json),
            saved_at=run.context_saved_at.isoformat() if run.context_saved_at else None,
        )

        db.commit()

        # Verify the save
        db.refresh(run)
        if run.browser_context and run.context_saved_at:
            logger.info(
                "Successfully saved and verified browser context",
                category=LogCategory.TEST_EXECUTION,
                run_id=run_id,
            )

            # NEW: Also save to Redis cache for faster reuse
            if run.test_version and run.test_version.test_case:
                auth_module = run.test_version.test_case

                # Get environment name
                environment_name = "default"
                if run.environment_id and run.environment:
                    environment_name = run.environment.name

                # Save to Redis - handle async context properly
                try:
                    # Check if we're already in an async context
                    try:
                        loop = asyncio.get_running_loop()
                        # We're in an async context, create a task
                        asyncio.create_task(
                            _save_auth_context_to_redis(
                                org_id=run.organization_id,
                                auth_module_slug=auth_module.slug,
                                environment_name=environment_name,
                                context_data=context_data,
                            )
                        )
                        # Fire and forget - don't wait
                        logger.info(
                            "Scheduled Redis save for auth module",
                            category=LogCategory.AUTH,
                            auth_module_slug=auth_module.slug,
                        )
                    except RuntimeError:
                        # No async context, create new loop
                        loop = asyncio.new_event_loop()
                        asyncio.set_event_loop(loop)
                        redis_saved = loop.run_until_complete(
                            _save_auth_context_to_redis(
                                org_id=run.organization_id,
                                auth_module_slug=auth_module.slug,
                                environment_name=environment_name,
                                context_data=context_data,
                            )
                        )
                        loop.close()

                        if redis_saved:
                            logger.info(
                                "Also saved to Redis cache for auth module",
                                category=LogCategory.AUTH,
                                auth_module_slug=auth_module.slug,
                            )
                except Exception as e:
                    logger.error(
                        "Failed to save to Redis cache",
                        category=LogCategory.AUTH,
                        error=str(e),
                    )
                    # Don't fail the whole operation if Redis save fails

            return True
        else:
            logger.error(
                "Save verification failed",
                category=LogCategory.TEST_EXECUTION,
                run_id=run_id,
                browser_context_present=bool(run.browser_context),
                context_saved_at=run.context_saved_at.isoformat()
                if run.context_saved_at
                else None,
            )
            return False

    except Exception as e:
        logger.error(
            "Exception saving browser context",
            category=LogCategory.TEST_EXECUTION,
            run_id=run_id,
            error=str(e),
        )
        db.rollback()
        return False


def get_auth_context_for_test(
    db: Session, test_id: int, max_age_hours: int = 24
) -> Optional[Dict[str, Any]]:
    """Get the most recent valid browser context for a test's auth module."""
    logger.info(
        "Checking for cached auth context", category=LogCategory.AUTH, test_id=test_id
    )

    # Get the test and its auth module
    test = db.query(TestCase).filter(TestCase.id == test_id).first()
    if not test:
        logger.error(
            "Test not found for auth context",
            category=LogCategory.AUTH,
            test_id=test_id,
        )
        return None

    logger.info(
        "Test found for auth context",
        category=LogCategory.AUTH,
        test_name=test.name,
        org_id=test.organization_id,
    )

    if not test.auth_module_id:
        logger.info(
            "Test has no auth module", category=LogCategory.AUTH, test_id=test_id
        )
        return None

    logger.info(
        "Test has auth module configured",
        category=LogCategory.AUTH,
        test_id=test_id,
        test_name=test.name,
        auth_module_id=test.auth_module_id,
    )

    # Get auth module details
    auth_module = db.query(TestCase).filter(TestCase.id == test.auth_module_id).first()
    if auth_module:
        logger.info(
            "Auth module found",
            category=LogCategory.AUTH,
            auth_module_name=auth_module.name,
            auth_module_id=auth_module.id,
        )
    else:
        logger.error(
            "Auth module not found",
            category=LogCategory.AUTH,
            auth_module_id=test.auth_module_id,
        )
        return None

    # NEW: Check Redis cache first for faster access
    try:
        # Default to "default" environment - could be enhanced to use test's environment
        environment_name = "default"

        # Handle async context properly
        redis_context = None
        try:
            # Check if we're already in an async context
            try:
                loop = asyncio.get_running_loop()
                # We're in an async context, but this is a sync function
                # We need to run the async function in a thread-safe way
                redis_context = asyncio.run_coroutine_threadsafe(
                    _get_auth_context_from_redis(
                        org_id=test.organization_id,
                        auth_module_slug=auth_module.slug,
                        environment_name=environment_name,
                    ),
                    loop,
                ).result(timeout=1.0)
            except RuntimeError:
                # No async context, create new loop
                loop = asyncio.new_event_loop()
                asyncio.set_event_loop(loop)
                redis_context = loop.run_until_complete(
                    _get_auth_context_from_redis(
                        org_id=test.organization_id,
                        auth_module_slug=auth_module.slug,
                        environment_name=environment_name,
                    )
                )
                loop.close()
        except Exception as e:
            logger.warning(
                "Could not get from Redis in current context",
                category=LogCategory.AUTH,
                error=str(e),
            )
            redis_context = None

        if redis_context:
            logger.info(
                "Found auth context in Redis cache",
                category=LogCategory.AUTH,
                auth_module_slug=auth_module.slug,
            )

            # Add expected redirect URL and login start URL from auth module
            if auth_module.expected_redirect_url:
                redis_context[
                    "expected_redirect_url"
                ] = auth_module.expected_redirect_url
            if auth_module.login_start_url:
                redis_context["login_start_url"] = auth_module.login_start_url
            logger.debug("Redis auth context found", context_keys=list(redis_context.keys()) if redis_context else None)
            return redis_context

    except Exception as e:
        logger.error(
            "Failed to check Redis cache", category=LogCategory.AUTH, error=str(e)
        )
        # Fall back to database lookup

    # Find the most recent successful run with saved auth context
    # This could be either:
    # 1. A run of the auth module test itself
    # 2. A run of any test that used this auth module and saved context
    # 3. A Studio session that ran the auth module
    cutoff_time = datetime.now(timezone.utc) - timedelta(hours=max_age_hours)
    logger.info(
        "Looking for auth runs within time window",
        category=LogCategory.AUTH,
        cutoff_time=cutoff_time.isoformat(),
        max_age_hours=max_age_hours,
    )
    logger.debug("Auth context from cache", context_keys=list(redis_context.keys()) if redis_context else None)

    # Debug: Check total runs with browser context
    total_with_context = (
        db.query(Run)
        .filter(
            Run.browser_context.isnot(None), Run.organization_id == test.organization_id
        )
        .count()
    )
    logger.info(
        "Total runs with browser context for organization",
        category=LogCategory.AUTH,
        org_id=test.organization_id,
        count=total_with_context,
    )

    # Check if ANY runs exist for this auth module
    any_auth_runs = (
        db.query(Run)
        .join(TestVersion)
        .filter(
            TestVersion.test_id == test.auth_module_id,
            Run.organization_id == test.organization_id,
            Run.status == RunStatus.completed,
        )
        .count()
    )
    logger.info(
        "Total completed runs for auth module",
        category=LogCategory.AUTH,
        auth_module_name=auth_module.name,
        count=any_auth_runs,
    )

    # Check runs with saved context
    runs_with_context = (
        db.query(Run)
        .join(TestVersion)
        .filter(
            TestVersion.test_id == test.auth_module_id,
            Run.organization_id == test.organization_id,
            Run.status == RunStatus.completed,
            Run.browser_context.isnot(None),
        )
        .count()
    )
    logger.info(
        "Runs with saved browser context",
        category=LogCategory.AUTH,
        count=runs_with_context,
    )

    # Check recent runs within time window
    recent_runs_with_context = (
        db.query(Run)
        .join(TestVersion)
        .filter(
            TestVersion.test_id == test.auth_module_id,
            Run.organization_id == test.organization_id,
            Run.status == RunStatus.completed,
            Run.browser_context.isnot(None),
            Run.context_saved_at.isnot(None),
            Run.context_saved_at > cutoff_time,
        )
        .count()
    )
    logger.info(
        "Recent runs with context within time window",
        category=LogCategory.AUTH,
        max_age_hours=max_age_hours,
        count=recent_runs_with_context,
    )

    # First, try to find auth context from regular test runs
    # Simplified query - just look for ANY run of the auth module with saved context
    auth_run = (
        db.query(Run)
        .join(TestVersion)
        .filter(
            TestVersion.test_id == test.auth_module_id,
            Run.organization_id == test.organization_id,
            Run.status == RunStatus.completed,
            Run.browser_context.isnot(None),
            Run.context_saved_at.isnot(None),
            Run.context_saved_at > cutoff_time,
        )
        .order_by(desc(Run.context_saved_at))
        .first()
    )

    # Debug: Log query results
    if auth_run:
        logger.info(
            "Found auth context from run",
            category=LogCategory.AUTH,
            run_id=auth_run.id,
            saved_at=auth_run.context_saved_at.isoformat()
            if auth_run.context_saved_at
            else None,
        )
    else:
        logger.info(
            "No recent auth runs found with saved context", category=LogCategory.AUTH
        )

        # Check if there are expired runs
        expired_runs = (
            db.query(Run)
            .join(TestVersion)
            .filter(
                TestVersion.test_id == test.auth_module_id,
                Run.organization_id == test.organization_id,
                Run.status == RunStatus.completed,
                Run.browser_context.isnot(None),
                Run.context_saved_at.isnot(None),
                Run.context_saved_at <= cutoff_time,
            )
            .count()
        )
        if expired_runs > 0:
            logger.info(
                "Found expired auth contexts",
                category=LogCategory.AUTH,
                count=expired_runs,
                max_age_hours=max_age_hours,
            )

    # If no auth context from test runs, check for Studio session auth context
    if not auth_run:
        auth_run = get_studio_auth_context(
            db, test.auth_module_id, test.organization_id, cutoff_time
        )

    if not auth_run:
        logger.warning(
            "No auth context found for auth module",
            category=LogCategory.AUTH,
            auth_module_id=test.auth_module_id,
            auth_module_name=auth_module.name,
        )
        return None

    if not auth_run.browser_context:
        logger.error(
            "Auth run has no browser context saved",
            category=LogCategory.AUTH,
            run_id=auth_run.id,
        )
        return None

    # Log which test the context came from
    run_test_name = (
        auth_run.test_version.test_case.name
        if auth_run.test_version and auth_run.test_version.test_case
        else "Unknown"
    )
    age_minutes = int(
        (datetime.now(timezone.utc) - auth_run.context_saved_at).total_seconds() / 60
    )
    logger.info(
        "Using auth context from run",
        category=LogCategory.AUTH,
        run_id=auth_run.id,
        test_name=run_test_name,
        age_minutes=age_minutes,
    )

    try:
        context_data: Dict[str, Any] = json.loads(auth_run.browser_context)
        logger.info(
            "Successfully loaded browser context",
            category=LogCategory.AUTH,
            cookies_count=len(context_data.get("cookies", [])),
        )

        # Add expected redirect URL and login start URL from auth module configuration
        auth_test = (
            db.query(TestCase).filter(TestCase.id == test.auth_module_id).first()
        )
        if auth_test:
            if auth_test.expected_redirect_url:
                context_data["expected_redirect_url"] = auth_test.expected_redirect_url
                logger.info(
                    "Added expected redirect URL",
                    category=LogCategory.AUTH,
                    expected_redirect_url=auth_test.expected_redirect_url,
                )
            if auth_test.login_start_url:
                context_data["login_start_url"] = auth_test.login_start_url
                logger.info(
                    "Added login start URL",
                    category=LogCategory.AUTH,
                    login_start_url=auth_test.login_start_url,
                )

        return context_data
    except json.JSONDecodeError as e:
        logger.error(
            "Failed to decode browser context", category=LogCategory.AUTH, error=str(e)
        )
        return None


def get_studio_auth_context(
    db: Session, auth_module_id: int, org_id: int, cutoff_time: datetime
) -> Optional[Run]:
    """Get auth context saved from Studio sessions for a specific auth module."""
    # Studio sessions save auth context as special runs with ci_meta containing studio auth info
    return (
        db.query(Run)
        .filter(
            Run.organization_id == org_id,
            Run.trigger == RunTrigger.manual,  # Studio auth uses manual trigger
            Run.status == RunStatus.completed,
            Run.browser_context.isnot(None),
            Run.context_saved_at > cutoff_time,
            Run.ci_meta["source"].astext == "studio",  # Check if it's from studio
            Run.ci_meta["auth_module_id"].astext == str(auth_module_id),
        )
        .order_by(desc(Run.context_saved_at))
        .first()
    )


async def save_studio_auth_context_async(
    db: Session,
    session_id: str,
    auth_module_id: int,
    org_id: int,
    context_data: Dict[str, Any],
) -> bool:
    """Save auth context from a Studio session for reuse (async version)."""
    logger.info(
        "Saving auth context from Studio session",
        category=LogCategory.AUTH,
        session_id=session_id,
    )

    try:
        # Get auth module details
        auth_module = db.query(TestCase).filter(TestCase.id == auth_module_id).first()
        if not auth_module:
            logger.error(
                "Auth module not found for Studio auth save",
                category=LogCategory.AUTH,
                auth_module_id=auth_module_id,
            )
            return False

        # Save to Redis directly (preferred for Studio auth)
        environment_name = "default"  # Studio typically uses default environment

        # We're already in async context, just await directly
        redis_saved = await _save_auth_context_to_redis(
            org_id=org_id,
            auth_module_slug=auth_module.slug,
            environment_name=environment_name,
            context_data=context_data,
        )

        if redis_saved:
            logger.info(
                "Successfully saved Studio auth context to Redis",
                category=LogCategory.AUTH,
                auth_module_slug=auth_module.slug,
            )

        # Also create a special run record for audit trail
        from backend.app.features.runs.schemas import RunCreate

        run_data = RunCreate(
            organization_id=org_id,
            test_version_id=None,  # No specific test version for Studio auth
            trigger=RunTrigger.manual,  # Use manual trigger for studio auth
            ci_meta={
                "auth_module_id": auth_module_id,
                "studio_session_id": session_id,
                "source": "studio",
            },
        )

        run = crud.create_run(db, run_data)
        run.status = RunStatus.completed
        run.browser_context = json.dumps(context_data)
        run.context_saved_at = datetime.now(timezone.utc)
        run.ended_at = datetime.now(timezone.utc)

        db.commit()

        logger.info(
            "Successfully saved Studio auth context",
            category=LogCategory.AUTH,
            auth_module_id=auth_module_id,
        )
        return True

    except Exception as e:
        logger.error(
            "Failed to save Studio auth context",
            category=LogCategory.AUTH,
            error=str(e),
        )
        db.rollback()
        return False


def save_studio_auth_context(
    db: Session,
    session_id: str,
    auth_module_id: int,
    org_id: int,
    context_data: Dict[str, Any],
) -> bool:
    """Save auth context from a Studio session for reuse."""
    logger.info(
        "Saving auth context from Studio session",
        category=LogCategory.AUTH,
        session_id=session_id,
    )

    try:
        # Get auth module details
        auth_module = db.query(TestCase).filter(TestCase.id == auth_module_id).first()
        if not auth_module:
            logger.error(
                "Auth module not found for Studio auth save",
                category=LogCategory.AUTH,
                auth_module_id=auth_module_id,
            )
            return False

        # Save to Redis directly (preferred for Studio auth)
        environment_name = "default"  # Studio typically uses default environment

        # Handle async context properly
        redis_saved = False
        try:
            # Check if we're already in an async context
            try:
                loop = asyncio.get_running_loop()
                # We're in an async context, create a task
                task = asyncio.create_task(
                    _save_auth_context_to_redis(
                        org_id=org_id,
                        auth_module_slug=auth_module.slug,
                        environment_name=environment_name,
                        context_data=context_data,
                    )
                )
                logger.info(
                    "Scheduled Redis save for auth module",
                    category=LogCategory.AUTH,
                    auth_module_slug=auth_module.slug,
                )
                # For Studio, we can wait briefly for the task
                redis_saved = asyncio.run_coroutine_threadsafe(task, loop).result(
                    timeout=2.0
                )
            except RuntimeError:
                # No async context, create new loop
                loop = asyncio.new_event_loop()
                asyncio.set_event_loop(loop)
                redis_saved = loop.run_until_complete(
                    _save_auth_context_to_redis(
                        org_id=org_id,
                        auth_module_slug=auth_module.slug,
                        environment_name=environment_name,
                        context_data=context_data,
                    )
                )
                loop.close()

        except Exception as e:
            logger.error(
                "Failed to save Studio auth to Redis",
                category=LogCategory.AUTH,
                error=str(e),
            )
            # Continue with DB save even if Redis fails

        if redis_saved:
            logger.info(
                "Successfully saved Studio auth context to Redis",
                category=LogCategory.AUTH,
                auth_module_slug=auth_module.slug,
            )

        # Also create a special run record for audit trail
        from backend.app.features.runs.schemas import RunCreate

        run_data = RunCreate(
            organization_id=org_id,
            test_version_id=None,  # No specific test version for Studio auth
            trigger=RunTrigger.manual,  # Use manual trigger for studio auth
            ci_meta={
                "auth_module_id": auth_module_id,
                "studio_session_id": session_id,
                "source": "studio",
            },
        )

        run = crud.create_run(db, run_data)
        run.status = RunStatus.completed
        run.browser_context = json.dumps(context_data)
        run.context_saved_at = datetime.now(timezone.utc)
        run.ended_at = datetime.now(timezone.utc)

        db.commit()

        logger.info(
            "Successfully saved Studio auth context",
            category=LogCategory.AUTH,
            auth_module_id=auth_module_id,
        )
        return True

    except Exception as e:
        logger.error(
            "Failed to save Studio auth context",
            category=LogCategory.AUTH,
            error=str(e),
        )
        db.rollback()
        return False


def should_run_auth_module(
    db: Session, test_id: int, force_fresh: bool = False
) -> bool:
    """Determine if auth module needs to be run before the test."""
    logger.info(
        "Checking if auth module should run", category=LogCategory.AUTH, test_id=test_id
    )

    if force_fresh:
        logger.info(
            "Force fresh auth requested - will run auth module",
            category=LogCategory.AUTH,
        )
        return True

    # Check if we have a valid cached context
    context = get_auth_context_for_test(db, test_id)

    if context is None:
        logger.info(
            "No valid cached context found - will run auth module",
            category=LogCategory.AUTH,
        )
        return True
    else:
        logger.info(
            "Valid cached context found - will skip auth module and reuse context",
            category=LogCategory.AUTH,
        )
        return False
