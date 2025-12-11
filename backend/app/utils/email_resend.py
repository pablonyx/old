"""
Email service for test result notifications using Resend.
This module handles sending beautiful HTML emails for test and suite results.
"""
from typing import Any, Dict, Optional

import resend
from sqlalchemy.orm import Session

from backend.app.core import settings
from backend.app.core.category_logger import get_logger
from backend.app.features.integrations.crud import get_all_recipient_emails

logger = get_logger(__name__)

# Initialize Resend with API key
if settings.RESEND_API_KEY:
    resend.api_key = settings.RESEND_API_KEY


def create_suite_email_template(
    suite_name: str,
    suite_run_id: str,
    total_tests: int,
    passed_tests: int,
    failed_tests: int,
    failed_test_name: Optional[str],
    error_message: Optional[str],
    environment: str,
    is_success: bool,
    recipient_name: str,
    failed_tests_details: Optional[list[Dict[str, Any]]] = None,
) -> str:
    """Create a beautiful HTML email template for suite results."""

    success_rate = int((passed_tests / total_tests) * 100) if total_tests > 0 else 0

    # Minimal color scheme - mostly black/white with subtle accents
    if is_success:
        primary_color = "#000000"  # Black
        bg_color = "#F8F8F8"  # Very light gray
        border_color = "#E0E0E0"  # Light gray
        status_emoji = "✅"
        status_text = "All Tests Passed"
        accent_color = "#059669"  # Subtle green for success only
    else:
        primary_color = "#000000"  # Black
        bg_color = "#F8F8F8"  # Very light gray
        border_color = "#E0E0E0"  # Light gray
        status_emoji = "❌"
        status_text = "Tests Failed"
        accent_color = "#DC2626"  # Subtle red for failures only

    # Progress bar color - mostly gray with accent at extremes
    if success_rate >= 80:
        progress_color = "#059669"  # Green only for high success
    elif success_rate <= 20:
        progress_color = "#DC2626"  # Red only for low success
    else:
        progress_color = "#6B7280"  # Gray for middle range

    html = f"""
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Test Results - {suite_name}</title>
    <!--[if mso]>
    <noscript>
        <xml>
            <o:OfficeDocumentSettings>
                <o:PixelsPerInch>96</o:PixelsPerInch>
            </o:OfficeDocumentSettings>
        </xml>
    </noscript>
    <![endif]-->
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #F3F4F6; color: #1F2937;">
    <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #F3F4F6;">
        <tr>
            <td align="center" style="padding: 40px 20px;">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="600" style="background-color: #FFFFFF; border-radius: 16px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06); overflow: hidden;">

                    <!-- Header -->
                    <tr>
                        <td style="background-color: #FFFFFF; border-bottom: 2px solid {primary_color}; padding: 32px 48px; text-align: center;">
                            <h1 style="margin: 0; color: {primary_color}; font-size: 28px; font-weight: 700; letter-spacing: -0.5px;">
                                {status_emoji} {status_text}
                            </h1>
                        </td>
                    </tr>

                    <!-- Main Content -->
                    <tr>
                        <td style="padding: 48px;">
                            <!-- Greeting -->
                            <p style="margin: 0 0 24px 0; font-size: 18px; line-height: 28px; color: #374151;">
                                Hi {recipient_name},
                            </p>

                            <p style="margin: 0 0 32px 0; font-size: 16px; line-height: 24px; color: #6B7280;">
                                {"Your test suite completed successfully! Here are the results:" if is_success else "Your test suite has completed with failures. Here are the details:"}
                            </p>

                            <!-- Suite Info Card -->
                            <div style="background-color: #FFFFFF; border: 1px solid #E0E0E0; border-radius: 8px; padding: 24px; margin-bottom: 32px;">
                                <h2 style="margin: 0 0 16px 0; font-size: 20px; font-weight: 600; color: #000000;">
                                    {suite_name}
                                </h2>

                                <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                                    <tr>
                                        <td style="padding: 8px 0;">
                                            <span style="color: #6B7280; font-size: 14px;">Environment:</span>
                                            <strong style="color: #000000; font-size: 14px; margin-left: 8px;">{environment}</strong>
                                        </td>
                                    </tr>
                                    <tr>
                                        <td style="padding: 8px 0;">
                                            <span style="color: #6B7280; font-size: 14px;">Run ID:</span>
                                            <code style="background-color: #F5F5F5; padding: 2px 8px; border-radius: 4px; font-size: 13px; color: #000000; margin-left: 8px; font-family: monospace;">{suite_run_id[:8]}</code>
                                        </td>
                                    </tr>
                                </table>
                            </div>

                            <!-- Test Results -->
                            <div style="background-color: {bg_color}; border: 1px solid {border_color}; border-radius: 8px; padding: 32px; margin-bottom: 32px;">
                                <h3 style="margin: 0 0 24px 0; font-size: 18px; font-weight: 600; color: #000000; text-align: center;">
                                    Test Results
                                </h3>

                                <!-- Stats Grid -->
                                <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="margin-bottom: 24px;">
                                    <tr>
                                        <td align="center" width="33.33%" style="padding: 0 8px;">
                                            <div style="text-align: center;">
                                                <div style="font-size: 36px; font-weight: 700; color: {accent_color if is_success else '#000000'}; margin-bottom: 4px;">
                                                    {passed_tests}
                                                </div>
                                                <div style="font-size: 14px; color: #6B7280;">
                                                    Passed
                                                </div>
                                            </div>
                                        </td>
                                        <td align="center" width="33.33%" style="padding: 0 8px;">
                                            <div style="text-align: center;">
                                                <div style="font-size: 36px; font-weight: 700; color: {accent_color if not is_success else '#000000'}; margin-bottom: 4px;">
                                                    {failed_tests}
                                                </div>
                                                <div style="font-size: 14px; color: #6B7280;">
                                                    Failed
                                                </div>
                                            </div>
                                        </td>
                                        <td align="center" width="33.33%" style="padding: 0 8px;">
                                            <div style="text-align: center;">
                                                <div style="font-size: 36px; font-weight: 700; color: #000000; margin-bottom: 4px;">
                                                    {total_tests}
                                                </div>
                                                <div style="font-size: 14px; color: #6B7280;">
                                                    Total
                                                </div>
                                            </div>
                                        </td>
                                    </tr>
                                </table>

                                <!-- Progress Bar -->
                                <div style="background-color: #E5E7EB; border-radius: 8px; height: 12px; overflow: hidden; margin-bottom: 12px;">
                                    <div style="background-color: {progress_color}; height: 100%; width: {success_rate}%; transition: width 0.3s ease;"></div>
                                </div>

                                <p style="margin: 0; text-align: center; font-size: 16px; font-weight: 600; color: #000000;">
                                    {success_rate}% Success Rate
                                </p>
                            </div>
    """

    # Add failure details if applicable
    if not is_success and failed_tests_details:
        html += """
                            <!-- Failed Tests Details -->
                            <div style="background-color: #F8F8F8; border: 1px solid #E0E0E0; border-radius: 8px; padding: 24px; margin-bottom: 32px;">
                                <h3 style="margin: 0 0 20px 0; font-size: 18px; font-weight: 600; color: #000000;">
                                    ⚠️ Failed Test Details
                                </h3>
        """

        # Add details for each failed test
        for i, test in enumerate(failed_tests_details):
            test_name = test.get("test_name", "Unknown Test")
            test_error = test.get("error_message", "No error message available")
            failed_step = test.get("failed_step", "Unknown step")
            ai_analysis = test.get("ai_analysis", {})
            run_id = test.get("run_id", "")

            # Add separator between tests (except for the first one)
            if i > 0:
                html += '<hr style="border: none; border-top: 1px solid #E0E0E0; margin: 24px 0;">'

            html += f"""
                                <div style="margin-bottom: 20px;">
                                    <h4 style="margin: 0 0 12px 0; font-size: 16px; font-weight: 600; color: #000000;">
                                        {i + 1}. {test_name}
                                    </h4>
                                    <div style="margin-bottom: 8px;">
                                        <span style="color: #6B7280; font-size: 14px;">Failed at:</span>
                                        <strong style="color: #000000; font-size: 14px; margin-left: 4px;">{failed_step}</strong>
                                    </div>
                                    <div style="background-color: #FFFFFF; border: 1px solid #E0E0E0; border-radius: 6px; padding: 12px; margin: 12px 0;">
                                        <pre style="margin: 0; font-family: 'SF Mono', Monaco, 'Courier New', monospace; font-size: 12px; color: #000000; white-space: pre-wrap; word-wrap: break-word;">{test_error[:500]}{"..." if len(test_error) > 500 else ""}</pre>
                                    </div>
            """

            # Add AI Analysis if available
            if ai_analysis and isinstance(ai_analysis, dict):
                root_cause = ai_analysis.get("root_cause", "")
                suggested_fixes = ai_analysis.get("suggested_fixes", [])

                if root_cause or suggested_fixes:
                    html += """
                                    <div style="background-color: #FFFFFF; border: 2px solid #000000; border-radius: 6px; padding: 16px; margin-top: 12px;">
                                        <h5 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 600; color: #000000;">
                                            🤖 AI Analysis
                                        </h5>
                    """

                    if root_cause:
                        html += f"""
                                        <p style="margin: 0 0 8px 0; font-size: 13px; color: #374151; line-height: 1.5;">
                                            <strong>Root Cause:</strong> {root_cause}
                                        </p>
                        """

                    if suggested_fixes:
                        html += """
                                        <p style="margin: 8px 0 4px 0; font-size: 13px; color: #374151;">
                                            <strong>Suggested Fixes:</strong>
                                        </p>
                                        <ul style="margin: 4px 0 0 0; padding-left: 20px;">
                        """
                        for fix in suggested_fixes[:3]:  # Limit to 3 suggestions
                            html += f'<li style="font-size: 13px; color: #374151; line-height: 1.5; margin: 2px 0;">{fix}</li>'
                        html += "</ul>"

                    html += "</div>"

            # Add link to individual test run
            html += f"""
                                    <div style="margin-top: 12px;">
                                        <a href="{settings.FRONTEND_URL}/results/test-runs/{run_id}" style="font-size: 13px; color: #000000; text-decoration: underline;">
                                            View Test Details →
                                        </a>
                                    </div>
                                </div>
            """

        html += "</div>"

    # Fallback to old behavior if no detailed list provided
    elif not is_success and failed_test_name:
        html += f"""
                            <!-- Failure Details -->
                            <div style="background-color: #F8F8F8; border: 1px solid #E0E0E0; border-radius: 8px; padding: 24px; margin-bottom: 32px;">
                                <h3 style="margin: 0 0 16px 0; font-size: 16px; font-weight: 600; color: #000000;">
                                    ⚠️ First Failed Test
                                </h3>
                                <p style="margin: 0 0 12px 0; font-size: 14px; color: #000000;">
                                    <strong>{failed_test_name}</strong>
                                </p>
                                {f'''
                                <div style="background-color: #FFFFFF; border: 1px solid #E0E0E0; border-radius: 8px; padding: 16px; margin-top: 12px;">
                                    <pre style="margin: 0; font-family: 'Courier New', monospace; font-size: 13px; color: #000000; white-space: pre-wrap; word-wrap: break-word;">{error_message[:500]}{"..." if len(error_message) > 500 else ""}</pre>
                                </div>
                                ''' if error_message else ''}
                            </div>
        """

    # Success celebration
    if is_success:
        html += """
                            <!-- Success Message -->
                            <div style="background-color: #F8F8F8; border: 1px solid #E0E0E0; border-radius: 8px; padding: 24px; margin-bottom: 32px; text-align: center;">
                                <p style="margin: 0; font-size: 20px; color: #000000;">
                                    🎉 <strong>Congratulations!</strong>
                                </p>
                                <p style="margin: 8px 0 0 0; font-size: 16px; color: #4B5563;">
                                    All tests passed successfully.
                                </p>
                            </div>
        """

    # Call to action and footer
    html += f"""
                            <!-- Call to Action -->
                            <div style="text-align: center; margin: 40px 0;">
                                <a href="{settings.FRONTEND_URL}/results/suite-runs/{suite_run_id}"
                                   style="display: inline-block; background-color: #000000; color: #FFFFFF; text-decoration: none; padding: 12px 32px; border-radius: 8px; font-size: 16px; font-weight: 600; transition: opacity 0.2s;">
                                    View Detailed Results →
                                </a>
                            </div>

                            <!-- Footer -->
                            <div style="border-top: 1px solid #E5E7EB; padding-top: 32px; margin-top: 48px;">
                                <p style="margin: 0; font-size: 14px; color: #9CA3AF; text-align: center; line-height: 20px;">
                                    This notification was sent because test suite <strong>{suite_name}</strong> {"completed" if is_success else "failed"}.
                                    <br>
                                    You're receiving this because you have notifications enabled for this suite.
                                </p>
                            </div>
                        </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                        <td style="background-color: #F9FAFB; padding: 24px 48px; text-align: center; border-top: 1px solid #E5E7EB;">
                            <p style="margin: 0 0 8px 0; font-size: 14px; color: #6B7280;">
                                Powered by
                            </p>
                            <a href="https://keystone-tests.com" style="text-decoration: none;">
                                <img src="https://keystone-tests.com/logo.png" alt="Keystone" height="24" style="height: 24px;">
                            </a>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
    """

    return html


def send_suite_result_email(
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
    is_success: bool,
    failed_tests_details: Optional[list[Dict[str, Any]]] = None,
) -> bool:
    """Send beautiful HTML emails for suite results using Resend."""

    if not settings.RESEND_API_KEY:
        logger.warning(
            "[RESEND] RESEND_API_KEY not configured, falling back to SendGrid"
        )
        return False

    # Get all recipient emails and names
    logger.info(f"[RESEND] Getting recipients for org {org_id}")
    recipients = get_all_recipient_emails(db, org_id)
    if not recipients:
        logger.warning(f"[RESEND] No recipients found for organization {org_id}")
        return False

    logger.info(f"[RESEND] Found {len(recipients)} recipients for org {org_id}")

    # Prepare subject
    if is_success:
        subject = f"✅ All tests passed: {suite_name}"
    else:
        subject = f"❌ Tests failed: {suite_name} ({failed_tests} failed)"

    success_count = 0

    for email, name in recipients:
        try:
            # Generate personalized HTML
            html_content = create_suite_email_template(
                suite_name=suite_name,
                suite_run_id=suite_run_id,
                total_tests=total_tests,
                passed_tests=passed_tests,
                failed_tests=failed_tests,
                failed_test_name=failed_test_name,
                error_message=error_message,
                environment=environment,
                is_success=is_success,
                recipient_name=name,
                failed_tests_details=failed_tests_details,
            )

            # Send email using Resend with custom domain
            from_address = f"noreply@{settings.RESEND_EMAIL_DOMAIN}"
            params: resend.Emails.SendParams = {
                "from": f"{settings.EMAIL_FROM_NAME} <{from_address}>",
                "to": [email],
                "subject": subject,
                "html": html_content,
            }

            response = resend.Emails.send(params)

            if response.get("id"):
                success_count += 1
                logger.info(
                    f"[RESEND] ✅ Email sent to {email} ({name}) - ID: {response['id']}"
                )
            else:
                logger.warning(f"[RESEND] ❌ Failed to send email to {email} ({name})")

        except Exception as e:
            logger.exception(
                f"[RESEND] Error sending email to {email} ({name}): {str(e)}"
            )
            continue

    logger.info(
        f"[RESEND] Summary: Successfully sent {success_count}/{len(recipients)} emails"
    )
    return success_count > 0


async def send_resend_email(
    to_email: str,
    subject: str,
    html_content: str,
    from_email: Optional[str] = None,
    from_name: Optional[str] = None,
    attachments: Optional[list] = None,
) -> bool:
    """Send a general email using Resend."""

    if not settings.RESEND_API_KEY:
        logger.warning("RESEND_API_KEY not configured")
        return False

    try:
        # Use provided from_email or default
        if not from_email:
            from_email = f"noreply@{settings.RESEND_EMAIL_DOMAIN}"

        if not from_name:
            from_name = settings.EMAIL_FROM_NAME

        # Prepare email parameters
        params: resend.Emails.SendParams = {
            "from": f"{from_name} <{from_email}>",
            "to": [to_email],
            "subject": subject,
            "html": html_content,
        }

        # Add attachments if provided
        if attachments:
            params["attachments"] = attachments  # type: ignore

        # Send email
        response = resend.Emails.send(params)

        if response.get("id"):
            logger.info(f"[RESEND] ✅ Email sent to {to_email} - ID: {response['id']}")
            return True
        else:
            logger.warning(f"[RESEND] ❌ Failed to send email to {to_email}")
            return False

    except Exception as e:
        logger.exception(f"[RESEND] Error sending email to {to_email}: {str(e)}")
        return False


def create_test_failure_email_template(
    test_name: str,
    test_id: int,
    run_id: str,
    error_message: Optional[str],
    failed_step: Optional[str],
    environment: str,
    ai_analysis: Optional[str],
    recipient_name: str,
) -> str:
    """Create a beautiful HTML email template for test failures."""

    html = f"""
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Test Failed - {test_name}</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #F3F4F6; color: #1F2937;">
    <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #F3F4F6;">
        <tr>
            <td align="center" style="padding: 40px 20px;">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="600" style="background-color: #FFFFFF; border-radius: 16px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06); overflow: hidden;">

                    <!-- Header -->
                    <tr>
                        <td style="background-color: #FFFFFF; border-bottom: 2px solid #000000; padding: 32px 48px; text-align: center;">
                            <h1 style="margin: 0; color: #000000; font-size: 28px; font-weight: 700; letter-spacing: -0.5px;">
                                🚨 Test Failed
                            </h1>
                        </td>
                    </tr>

                    <!-- Main Content -->
                    <tr>
                        <td style="padding: 48px;">
                            <!-- Greeting -->
                            <p style="margin: 0 0 24px 0; font-size: 18px; line-height: 28px; color: #374151;">
                                Hi {recipient_name},
                            </p>

                            <p style="margin: 0 0 32px 0; font-size: 16px; line-height: 24px; color: #6B7280;">
                                A test has failed and requires your attention. Here are the details:
                            </p>

                            <!-- Test Info Card -->
                            <div style="background-color: #F8F8F8; border: 1px solid #E0E0E0; border-radius: 8px; padding: 24px; margin-bottom: 32px;">
                                <h2 style="margin: 0 0 16px 0; font-size: 20px; font-weight: 600; color: #000000;">
                                    {test_name}
                                </h2>

                                <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                                    <tr>
                                        <td style="padding: 8px 0;">
                                            <span style="color: #6B7280; font-size: 14px;">Test ID:</span>
                                            <strong style="color: #000000; font-size: 14px; margin-left: 8px;">#{test_id}</strong>
                                        </td>
                                    </tr>
                                    <tr>
                                        <td style="padding: 8px 0;">
                                            <span style="color: #6B7280; font-size: 14px;">Environment:</span>
                                            <strong style="color: #000000; font-size: 14px; margin-left: 8px;">{environment}</strong>
                                        </td>
                                    </tr>
                                    {f'''
                                    <tr>
                                        <td style="padding: 8px 0;">
                                            <span style="color: #6B7280; font-size: 14px;">Failed at:</span>
                                            <strong style="color: #000000; font-size: 14px; margin-left: 8px;">{failed_step}</strong>
                                        </td>
                                    </tr>
                                    ''' if failed_step else ''}
                                </table>
                            </div>
    """

    # Error details
    if error_message:
        html += f"""
                            <!-- Error Details -->
                            <div style="background-color: #000000; border-radius: 8px; padding: 24px; margin-bottom: 32px; overflow: hidden;">
                                <h3 style="margin: 0 0 16px 0; font-size: 16px; font-weight: 600; color: #FFFFFF;">
                                    Error Details
                                </h3>
                                <pre style="margin: 0; font-family: 'SF Mono', Monaco, 'Courier New', monospace; font-size: 13px; line-height: 20px; color: #F0F0F0; white-space: pre-wrap; word-wrap: break-word; overflow-x: auto;">{error_message[:1000]}{"..." if len(error_message) > 1000 else ""}</pre>
                            </div>
        """

    # AI Analysis
    if ai_analysis:
        html += f"""
                            <!-- AI Analysis -->
                            <div style="background-color: #FFFFFF; border: 2px solid #000000; border-radius: 8px; padding: 24px; margin-bottom: 32px;">
                                <h3 style="margin: 0 0 16px 0; font-size: 16px; font-weight: 600; color: #000000;">
                                    🤖 AI Analysis
                                </h3>
                                <div style="font-size: 14px; line-height: 22px; color: #000000;">
                                    {ai_analysis}
                                </div>
                            </div>
        """

    # Call to action and footer
    html += f"""
                            <!-- Call to Action -->
                            <div style="text-align: center; margin: 40px 0;">
                                <a href="{settings.FRONTEND_URL}/results/test-runs/{run_id}"
                                   style="display: inline-block; background-color: #000000; color: #FFFFFF; text-decoration: none; padding: 12px 32px; border-radius: 8px; font-size: 16px; font-weight: 600;">
                                    View Full Details →
                                </a>
                            </div>

                            <!-- Footer -->
                            <div style="border-top: 1px solid #E5E7EB; padding-top: 32px; margin-top: 48px;">
                                <p style="margin: 0; font-size: 14px; color: #9CA3AF; text-align: center; line-height: 20px;">
                                    This notification was sent because test <strong>{test_name}</strong> failed.
                                    <br>
                                    You're receiving this because you have failure notifications enabled.
                                </p>
                            </div>
                        </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                        <td style="background-color: #F9FAFB; padding: 24px 48px; text-align: center; border-top: 1px solid #E5E7EB;">
                            <p style="margin: 0 0 8px 0; font-size: 14px; color: #6B7280;">
                                Powered by
                            </p>
                            <a href="https://keystone-tests.com" style="text-decoration: none;">
                                <img src="https://keystone-tests.com/logo.png" alt="Keystone" height="24" style="height: 24px;">
                            </a>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
    """

    return html


def send_test_failure_email(
    db: Session,
    org_id: int,
    test_name: str,
    test_id: int,
    run_id: str,
    error_message: Optional[str],
    failed_step: Optional[str],
    environment: str,
    ai_analysis: Optional[str],
) -> bool:
    """Send beautiful HTML emails for test failures using Resend."""

    if not settings.RESEND_API_KEY:
        logger.warning(
            "[RESEND] RESEND_API_KEY not configured, falling back to SendGrid"
        )
        return False

    # Get all recipient emails and names
    logger.info(f"[RESEND] Getting recipients for org {org_id}")
    recipients = get_all_recipient_emails(db, org_id)
    if not recipients:
        logger.warning(f"[RESEND] No recipients found for organization {org_id}")
        return False

    logger.info(f"[RESEND] Found {len(recipients)} recipients for org {org_id}")

    # Prepare subject
    subject = f"🚨 Test Failed: {test_name}"

    success_count = 0

    for email, name in recipients:
        try:
            # Generate personalized HTML
            html_content = create_test_failure_email_template(
                test_name=test_name,
                test_id=test_id,
                run_id=run_id,
                error_message=error_message,
                failed_step=failed_step,
                environment=environment,
                ai_analysis=ai_analysis,
                recipient_name=name,
            )

            # Send email using Resend with custom domain
            from_address = f"noreply@{settings.RESEND_EMAIL_DOMAIN}"
            params: resend.Emails.SendParams = {
                "from": f"{settings.EMAIL_FROM_NAME} <{from_address}>",
                "to": [email],
                "subject": subject,
                "html": html_content,
            }

            response = resend.Emails.send(params)

            if response.get("id"):
                success_count += 1
                logger.info(
                    f"[RESEND] ✅ Email sent to {email} ({name}) - ID: {response['id']}"
                )
            else:
                logger.warning(f"[RESEND] ❌ Failed to send email to {email} ({name})")

        except Exception as e:
            logger.exception(
                f"[RESEND] Error sending email to {email} ({name}): {str(e)}"
            )
            continue

    logger.info(
        f"[RESEND] Summary: Successfully sent {success_count}/{len(recipients)} emails"
    )
    return success_count > 0
