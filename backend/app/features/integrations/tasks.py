"""
Background tasks for integrations feature.
Handles sending notifications to various platforms when tests fail.
"""
import asyncio
from typing import Any, Optional

from celery import shared_task
from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.db import SessionLocal
from backend.app.features.integrations import service
from backend.app.features.runs.models import Run, RunStatus
from backend.app.tasks.types import NotificationResult

# Initialize logger
logger = get_logger(__name__)


@shared_task(
    queue="notifications", autoretry_for=(Exception,), retry_kwargs={"max_retries": 3}
)
def send_test_failure_notifications(run_id: str) -> NotificationResult:
    """
    Send test failure notifications to all configured integrations.
    This task is called after a test run completes with failures.
    """
    logger.info(
        f"Processing test failure notifications for run {run_id}",
        category=LogCategory.INTEGRATION,
    )
    logger.info(
        "Starting notification task with max retries: 3",
        category=LogCategory.INTEGRATION,
    )

    db = SessionLocal()
    try:
        # Get the run details
        logger.info(
            f"Querying database for run {run_id}", category=LogCategory.INTEGRATION
        )
        run = db.query(Run).filter(Run.id == run_id).first()
        if not run:
            logger.warning(
                f"Run {run_id} not found - skipping notifications",
                category=LogCategory.INTEGRATION,
            )
            return NotificationResult(
                status="skipped",
                notification_type="test_failure",
                recipient=None,
                error=None,
                message_id=None,
                reason="run_not_found",
                notifications_sent=None,
            )

        logger.info(
            f"Found run {run_id} with status: {run.status.value}",
            category=LogCategory.INTEGRATION,
        )

        # Only send notifications for failed runs
        if run.status != RunStatus.failed:
            logger.info(
                f"Run {run_id} status is {run.status.value} - skipping notifications",
                category=LogCategory.INTEGRATION,
            )
            return NotificationResult(
                status="skipped",
                notification_type="test_failure",
                recipient=None,
                error=None,
                message_id=None,
                reason="not_failed",
                notifications_sent=None,
            )

        # Get test details
        logger.info(
            f"Retrieving test case details for run {run_id}",
            category=LogCategory.INTEGRATION,
        )
        test_case = run.test_version.test_case if run.test_version else None
        if not test_case:
            logger.warning(
                f"Run {run_id} has no test case - skipping notifications",
                category=LogCategory.INTEGRATION,
            )
            logger.warning(
                f"Run {run_id} has no test case - skipping notifications",
                category=LogCategory.INTEGRATION,
            )
            return NotificationResult(
                status="skipped",
                notification_type="test_failure",
                recipient=None,
                error=None,
                message_id=None,
                reason="no_test_case",
                notifications_sent=None,
            )

        # Get failure details from step results
        failed_step = None
        error_message = None

        if run.step_results:
            for step_result in run.step_results:
                if step_result.status == "failed":
                    failed_step = f"Step {step_result.order + 1}"
                    error_message = step_result.error_message
                    break

        # Prepare notification data
        test_name = test_case.name
        test_id = str(test_case.id)  # Convert to string for consistency
        environment = run.environment.name if run.environment else "Default"

        notifications_sent = {
            "gmail": False,
            "slack": False,
        }

        # Get AI failure analysis if available
        ai_analysis = run.ai_failure_analysis

        # Send Gmail notification
        try:
            gmail_sent = send_gmail_notification(
                db,
                run.organization_id,
                test_name,
                test_id,
                run_id,
                error_message,
                failed_step,
                environment,
                ai_analysis,
            )
            notifications_sent["gmail"] = gmail_sent
        except Exception as e:
            logger.error(
                f"Failed to send Gmail notification: {str(e)}",
                category=LogCategory.INTEGRATION,
            )

        # Send Slack notification
        try:
            # Create new event loop for thread if needed
            try:
                loop = asyncio.get_event_loop()
            except RuntimeError:
                loop = asyncio.new_event_loop()
                asyncio.set_event_loop(loop)

            slack_sent: bool = loop.run_until_complete(
                send_slack_notification_async(
                    db,
                    run.organization_id,
                    test_name,
                    test_id,
                    run_id,
                    error_message,
                    failed_step,
                    environment,
                    ai_analysis,
                )
            )
            notifications_sent["slack"] = slack_sent
        except Exception as e:
            logger.error(
                f"Failed to send Slack notification: {str(e)}",
                category=LogCategory.INTEGRATION,
            )

        logger.info(
            f"Notifications sent for run {run_id}: {notifications_sent}",
            category=LogCategory.INTEGRATION,
        )
        return NotificationResult(
            status="completed",
            notification_type="test_failure",
            recipient=None,
            error=None,
            message_id=None,
            reason=None,
            notifications_sent=notifications_sent,
        )

    except Exception as e:
        logger.error(
            f"Error processing notifications for run {run_id}: {str(e)}",
            category=LogCategory.INTEGRATION,
        )
        raise
    finally:
        db.close()


def send_gmail_notification(
    db: Session,
    org_id: int,
    test_name: str,
    test_id: str,
    run_id: str,
    error_message: Optional[str],
    failed_step: Optional[str],
    environment: str,
    ai_analysis: Optional[dict[str, Any]] = None,
) -> bool:
    """Send email notification for test failure."""

    from backend.app.core import settings
    from backend.app.features.integrations.crud import (
        get_integration as get_gmail_integration,
    )
    from backend.app.features.notifications.tasks import send_org_email_task
    from backend.app.utils.email_resend import (
        create_test_failure_email_template,
        send_test_failure_email,
    )

    integration = get_gmail_integration(db, org_id)
    if not integration or not integration.enabled:
        logger.info(
            f"Gmail integration not enabled for organization {org_id}",
            category=LogCategory.INTEGRATION,
        )
        return False

    # Try to use Resend first for better emails
    if settings.RESEND_API_KEY:
        try:
            logger.info(
                f"Attempting to send test failure notification via Resend for org {org_id}",
                category=LogCategory.INTEGRATION,
            )
            # Convert AI analysis to string if needed
            ai_analysis_str = None
            if ai_analysis:
                if isinstance(ai_analysis, dict):
                    ai_analysis_str = ai_analysis.get("analysis", str(ai_analysis))
                else:
                    ai_analysis_str = str(ai_analysis)  # type: ignore[unreachable]

            success = send_test_failure_email(
                db=db,
                org_id=org_id,
                test_name=test_name,
                test_id=int(test_id) if test_id.isdigit() else 0,
                run_id=run_id,
                error_message=error_message,
                failed_step=failed_step,
                environment=environment,
                ai_analysis=ai_analysis_str,
            )
            if success:
                logger.info(
                    "Test failure notification sent successfully via Resend",
                    category=LogCategory.INTEGRATION,
                )
                return True
            else:
                logger.warning(
                    "Failed to send via Resend, falling back to SendGrid",
                    category=LogCategory.INTEGRATION,
                )
        except Exception as e:
            logger.error(f"Resend email failed: {str(e)}, falling back to SendGrid")

    # Fallback to SendGrid (but use the beautiful template)

    # Build email subject
    subject = f"🚨 Test Failed: {test_name}"

    # Convert AI analysis to string if needed
    ai_analysis_str = None
    if ai_analysis:
        if isinstance(ai_analysis, dict):
            ai_analysis_str = ai_analysis.get("analysis", str(ai_analysis))
        else:
            ai_analysis_str = str(ai_analysis)  # type: ignore[unreachable]

    # ALWAYS use the beautiful Resend template regardless of which email service we use
    # Use a placeholder that will be replaced by send_org_email
    html_body = create_test_failure_email_template(
        test_name=test_name,
        test_id=int(test_id) if test_id.isdigit() else 0,
        run_id=run_id,
        error_message=error_message,
        failed_step=failed_step,
        environment=environment,
        ai_analysis=ai_analysis_str,
        recipient_name="{{recipient_name}}",  # This will be replaced per recipient
    )

    try:
        logger.info("SENDING ORG EMAIL FAILUUUURE", category=LogCategory.INTEGRATION)
        # Send email asynchronously via Celery
        send_org_email_task.delay(
            org_id=org_id,
            subject=subject,
            html_body=html_body,
            from_name="Keystone Alerts",
        )
        logger.info(
            f"Test failure email queued for {integration.primary_email}",
            category=LogCategory.INTEGRATION,
        )
        return True
    except Exception as e:
        logger.error(
            f"Failed to queue test failure email: {str(e)}",
            category=LogCategory.INTEGRATION,
        )
        return False


async def send_slack_notification_async(
    db: Session,
    org_id: int,
    test_name: str,
    test_id: str,
    run_id: str,
    error_message: Optional[str],
    failed_step: Optional[str],
    environment: str,
    ai_analysis: Optional[dict[str, Any]] = None,
) -> bool:
    """Send Slack notification for test failure."""
    try:
        # If we have AI analysis, we need to modify the service call
        # Since the service doesn't accept ai_analysis, we'll format the error message to include it
        enhanced_error_message = error_message

        if ai_analysis and error_message:
            # Add a brief AI insight to the error message
            root_cause = ai_analysis.get("root_cause", "")
            if root_cause:
                enhanced_error_message = (
                    f"{error_message}\n\n🤖 AI Analysis: {root_cause}"
                )

        success: bool = await service.send_test_failure_notification(
            org_id=org_id,
            test_name=test_name,
            test_id=str(test_id),
            run_id=run_id,
            error_message=enhanced_error_message,
            failed_step=failed_step,
            environment=environment,
            db=db,
        )
        return success
    except Exception as e:
        logger.error(
            f"Failed to send Slack notification: {str(e)}",
            category=LogCategory.INTEGRATION,
        )
        return False


@shared_task(
    queue="notifications", autoretry_for=(Exception,), retry_kwargs={"max_retries": 3}
)
def send_suite_failure_notifications(suite_run_id: str) -> NotificationResult:
    """
    Send suite notifications to all configured integrations.
    This task is called after a suite run completes.
    Notifications are sent based on the suite's notification_trigger setting.
    """
    logger.info(
        f"Processing suite notifications for suite run {suite_run_id}",
        category=LogCategory.INTEGRATION,
    )

    db = SessionLocal()
    try:
        from backend.app.features.runs.crud import get_suite_run_with_runs
        from backend.app.features.suites.models import Suite

        # Get the suite run details
        suite_run = get_suite_run_with_runs(db, suite_run_id)
        if not suite_run:
            logger.warning(
                f"Suite run {suite_run_id} not found - skipping notifications",
                category=LogCategory.INTEGRATION,
            )
            return NotificationResult(
                status="skipped",
                notification_type="suite_completion",
                recipient=None,
                error=None,
                message_id=None,
                reason="suite_run_not_found",
                notifications_sent=None,
            )

        # Get suite details first to check notification settings
        suite = db.query(Suite).filter(Suite.id == suite_run.suite_id).first()
        if not suite:
            logger.warning(
                f"Suite for run {suite_run_id} not found - skipping notifications",
                category=LogCategory.INTEGRATION,
            )
            return NotificationResult(
                status="skipped",
                notification_type="suite_completion",
                recipient=None,
                error=None,
                message_id=None,
                reason="no_suite",
                notifications_sent=None,
            )

        # Check if notifications are enabled for this suite
        if not suite.notifications_enabled:
            logger.info(
                f"Notifications disabled for suite {suite.id} - skipping",
                category=LogCategory.INTEGRATION,
            )
            return NotificationResult(
                status="skipped",
                notification_type="suite_completion",
                recipient=None,
                error=None,
                message_id=None,
                reason="notifications_disabled",
                notifications_sent=None,
            )

        # Check notification trigger setting
        from backend.app.features.suites.models import NotificationTrigger

        # Handle backward compatibility - if notification_trigger is not set, default to on_failure
        notification_trigger = getattr(
            suite, "notification_trigger", NotificationTrigger.on_failure
        )

        if notification_trigger == NotificationTrigger.on_failure:
            # Only send notifications for failed suite runs
            if suite_run.status != RunStatus.failed:
                logger.info(
                    f"Suite run {suite_run_id} status is {suite_run.status.value} - skipping notifications (on_failure mode, category=LogCategory.INTEGRATION)"
                )
                return NotificationResult(
                    status="skipped",
                    notification_type="suite_completion",
                    recipient=None,
                    error=None,
                    message_id=None,
                    reason="not_failed",
                    notifications_sent=None,
                )
        # For ALWAYS mode, we send notifications for both success and failure

        # Count test results
        total_tests = len(suite_run.runs)
        failed_tests = len([r for r in suite_run.runs if r.status == RunStatus.failed])
        passed_tests = len(
            [r for r in suite_run.runs if r.status == RunStatus.completed]
        )

        # Collect ALL failed tests for comprehensive reporting
        failed_tests_details = []
        failed_test_name = None  # Keep for backwards compatibility
        error_message = None  # Keep for backwards compatibility

        for run in suite_run.runs:
            if run.status == RunStatus.failed:
                test_detail = {
                    "test_name": run.test_version.test_case.name
                    if run.test_version and run.test_version.test_case
                    else "Unknown Test",
                    "test_id": run.test_version.test_case.id
                    if run.test_version and run.test_version.test_case
                    else None,
                    "run_id": run.id,
                    "error_message": None,
                    "failed_step": None,
                    "ai_analysis": run.ai_failure_analysis,
                }

                # Get error details from step results
                if run.step_results:
                    for step_result in run.step_results:
                        if step_result.status == "failed":
                            test_detail["error_message"] = step_result.error_message
                            test_detail["failed_step"] = f"Step {step_result.order + 1}"
                            break

                failed_tests_details.append(test_detail)

                # Set first failed test info for backwards compatibility
                if failed_test_name is None:
                    failed_test_name = test_detail["test_name"]
                    error_message = test_detail["error_message"]

        # Prepare notification data
        suite_name = suite.name
        environment = suite_run.environment.name if suite_run.environment else "Default"
        is_success = suite_run.status == RunStatus.completed

        notifications_sent = {
            "gmail": False,
            "slack": False,
        }

        # Send Gmail notification
        try:
            gmail_sent = send_suite_gmail_notification(
                db,
                suite_run.suite.organization_id,
                suite_name,
                suite_run_id,
                total_tests,
                passed_tests,
                failed_tests,
                failed_test_name,
                error_message,
                environment,
                is_success,
                failed_tests_details,  # Pass the detailed list
            )
            notifications_sent["gmail"] = gmail_sent
        except Exception as e:
            logger.error(
                f"Failed to send Gmail notification for suite: {str(e)}",
                category=LogCategory.INTEGRATION,
            )

        # Send Slack notification
        try:
            # Create new event loop for thread if needed
            try:
                loop = asyncio.get_event_loop()
            except RuntimeError:
                loop = asyncio.new_event_loop()
                asyncio.set_event_loop(loop)

            slack_sent: bool = loop.run_until_complete(
                send_suite_slack_notification_async(
                    db,
                    suite_run.suite.organization_id,
                    suite_name,
                    suite_run_id,
                    total_tests,
                    passed_tests,
                    failed_tests,
                    failed_test_name,
                    error_message,
                    environment,
                    is_success,
                    failed_tests_details,
                )
            )
            notifications_sent["slack"] = slack_sent
        except Exception as e:
            logger.error(
                f"Failed to send Slack notification for suite: {str(e)}",
                category=LogCategory.INTEGRATION,
            )

        logger.info(
            f"Notifications sent for suite run {suite_run_id}: {notifications_sent}",
            category=LogCategory.INTEGRATION,
        )
        return NotificationResult(
            status="completed",
            notification_type="suite_completion",
            recipient=None,
            error=None,
            message_id=None,
            reason=None,
            notifications_sent=notifications_sent,
        )

    except Exception as e:
        logger.error(
            f"Error processing notifications for suite run {suite_run_id}: {str(e)}",
            category=LogCategory.INTEGRATION,
        )
        raise
    finally:
        db.close()


def send_suite_gmail_notification(
    db: Session,
    org_id: int,
    suite_name: str,
    suite_run_id: str,
    total_tests: int,
    passed_tests: int,
    failed_tests: int,
    failed_test_name: Optional[str],
    error_message: Optional[str],
    environment: str,
    is_success: bool = False,
    failed_tests_details: Optional[list[dict[str, Any]]] = None,
) -> bool:
    """Send email notification for suite completion."""

    from backend.app.core import settings
    from backend.app.features.integrations.crud import (
        get_integration as get_gmail_integration,
    )
    from backend.app.features.notifications.tasks import send_org_email_task
    from backend.app.utils.email_resend import (
        create_suite_email_template,
        send_suite_result_email,
    )

    integration = get_gmail_integration(db, org_id)
    if not integration or not integration.enabled:
        logger.info(
            f"Gmail integration not enabled for organization {org_id}",
            category=LogCategory.INTEGRATION,
        )
        return False

    # Try to use Resend first for better emails
    if settings.RESEND_API_KEY:
        try:
            logger.info(
                f"Attempting to send suite notification via Resend for org {org_id}",
                category=LogCategory.INTEGRATION,
            )
            success = send_suite_result_email(
                db=db,
                org_id=org_id,
                suite_name=suite_name,
                suite_run_id=suite_run_id,
                total_tests=total_tests,
                passed_tests=passed_tests,
                failed_tests=failed_tests,
                failed_test_name=failed_test_name,
                error_message=error_message,
                environment=environment,
                is_success=is_success,
                failed_tests_details=failed_tests_details,
            )
            if success:
                logger.info(
                    "Suite notification sent successfully via Resend",
                    category=LogCategory.INTEGRATION,
                )
                return True
            else:
                logger.warning(
                    "Failed to send via Resend, falling back to SendGrid",
                    category=LogCategory.INTEGRATION,
                )
        except Exception as e:
            logger.error(f"Resend email failed: {str(e)}, falling back to SendGrid")

    # Fallback to SendGrid (original implementation below)

    # Build email subject based on status
    if is_success:
        subject = f"✅ All tests passed: {suite_name}"
    else:
        subject = f"❌ Tests failed: {suite_name} ({failed_tests} failed)"

    # ALWAYS use the beautiful Resend template regardless of which email service we use
    # Use a placeholder that will be replaced by send_org_email
    html_body = create_suite_email_template(
        suite_name=suite_name,
        suite_run_id=suite_run_id,
        total_tests=total_tests,
        passed_tests=passed_tests,
        failed_tests=failed_tests,
        failed_test_name=failed_test_name,
        error_message=error_message,
        environment=environment,
        is_success=is_success,
        recipient_name="{{recipient_name}}",  # This will be replaced per recipient
        failed_tests_details=failed_tests_details,
    )

    try:
        # Send email asynchronously via Celery
        send_org_email_task.delay(
            org_id=org_id,
            subject=subject,
            html_body=html_body,
            from_name="Keystone Alerts",
        )
        logger.info(
            f"Suite {'success' if is_success else 'failure'} email queued for {integration.primary_email}",
            category=LogCategory.INTEGRATION,
        )
        return True
    except Exception as e:
        logger.error(
            f"Failed to queue suite {'success' if is_success else 'failure'} email: {str(e)}",
            category=LogCategory.INTEGRATION,
        )
        return False


async def send_suite_slack_notification_async(
    db: Session,
    org_id: int,
    suite_name: str,
    suite_run_id: str,
    total_tests: int,
    passed_tests: int,
    failed_tests: int,
    failed_test_name: Optional[str],
    error_message: Optional[str],
    environment: str,
    is_success: bool = False,
    failed_tests_details: Optional[list[dict[str, Any]]] = None,
) -> bool:
    """Send Slack notification for suite completion."""
    try:
        from backend.app.core import settings

        logger = get_logger(__name__)

        # Build the message blocks
        header_text = "✅ Suite Passed" if is_success else "🚨 Suite Failed"
        blocks = [
            {
                "type": "header",
                "text": {
                    "type": "plain_text",
                    "text": header_text,
                    "emoji": True,
                },
            },
            {
                "type": "section",
                "fields": [
                    {"type": "mrkdwn", "text": f"*Suite:*\n{suite_name}"},
                    {
                        "type": "mrkdwn",
                        "text": f"*Environment:*\n{environment}",
                    },
                ],
            },
            {
                "type": "section",
                "text": {
                    "type": "mrkdwn",
                    "text": f"*Test Results:*\n✅ Passed: {passed_tests}\n❌ Failed: {failed_tests}\n📊 Total: {total_tests}",
                },
            },
        ]

        if failed_test_name:
            blocks.append(
                {
                    "type": "section",
                    "text": {
                        "type": "mrkdwn",
                        "text": f"*First Failed Test:*\n{failed_test_name}",
                    },
                }
            )

        if error_message:
            blocks.append(
                {
                    "type": "section",
                    "text": {
                        "type": "mrkdwn",
                        "text": f"*Error:*\n```{error_message[:200]}...```",
                    },
                }
            )

        # Add action buttons
        blocks.append(
            {
                "type": "actions",
                "elements": [
                    {
                        "type": "button",
                        "text": {"type": "plain_text", "text": "View Suite Run"},
                        "url": f"{settings.FRONTEND_URL}/results/suite-runs/{suite_run_id}",
                        "style": "primary",
                    },
                ],
            }
        )

        # Add footer
        blocks.append(
            {
                "type": "context",
                "elements": [
                    {
                        "type": "mrkdwn",
                        "text": f"Suite Run ID: `{suite_run_id}` | Powered by Keystone",
                    },
                ],
            }
        )

        # Fallback text for notifications
        fallback_text = (
            f"Suite '{suite_name}' failed in {environment} environment. "
            f"{failed_tests} out of {total_tests} tests failed."
        )

        success: bool = await service.send_slack_notification(
            org_id, fallback_text, blocks, db
        )
        return success
    except Exception as e:
        logger.error(
            f"Failed to send Slack notification for suite: {str(e)}",
            category=LogCategory.INTEGRATION,
        )
        return False
