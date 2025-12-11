import time
from typing import Optional

import resend
from sendgrid import SendGridAPIClient
from sendgrid.helpers.mail import Mail
from sqlalchemy.orm import Session

from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.integrations.crud import (
    get_all_recipient_emails,
)

logger = get_logger(__name__)

# Default values come from settings / env vars
DEFAULT_FROM_EMAIL = settings.EMAIL_FROM_ADDRESS
DEFAULT_FROM_NAME = settings.EMAIL_FROM_NAME

# Initialize Resend if API key is available
if settings.RESEND_API_KEY:
    resend.api_key = settings.RESEND_API_KEY


def send_org_email(
    db: Session,
    org_id: int,
    subject: str,
    html_body: str,
    from_email: Optional[str] = None,
    from_name: Optional[str] = None,
) -> bool:
    """
    Sends an email to all configured recipients for the organization's Gmail integration.

    Args:
        db: Database session
        org_id: Organization ID
        subject: Email subject
        html_body: HTML content of the email (can include {{recipient_name}} placeholder)
        from_email: Optional custom from email
        from_name: Optional custom from name

    Returns:
        bool: True if emails were sent to at least one recipient, False otherwise
    """
    # Get all recipient emails and names
    logger.info(
        "Getting recipients for org", category=LogCategory.INTEGRATION, org_id=org_id
    )
    recipients = get_all_recipient_emails(db, org_id)
    if not recipients:
        logger.warning(
            "No enabled Gmail integration or recipients for organization",
            category=LogCategory.INTEGRATION,
            org_id=org_id,
        )
        return False

    logger.info(
        "Found recipients for org",
        category=LogCategory.INTEGRATION,
        org_id=org_id,
        recipient_count=len(recipients),
        recipients=recipients,
    )

    # Set up from address
    from_email_address = from_email or DEFAULT_FROM_EMAIL

    # Use Resend domain if using Resend
    if settings.RESEND_API_KEY and not from_email:
        from_email_address = f"noreply@{settings.RESEND_EMAIL_DOMAIN}"

    if from_name:
        from_address = f"{from_name} <{from_email_address}>"
    else:
        from_address = from_email_address

    # Try Resend first if configured
    if settings.RESEND_API_KEY:
        try:
            logger.info(
                "Attempting to send via Resend",
                category=LogCategory.INTEGRATION,
                org_id=org_id,
            )
            success_count = 0

            for i, (email, name) in enumerate(recipients):
                try:
                    # Add delay after first email to respect rate limit (2 per second)
                    if i > 0:
                        time.sleep(0.6)  # Slightly more than 0.5s to be safe

                    # Personalize the HTML body with recipient name
                    personalized_html = html_body.replace("{{recipient_name}}", name)

                    # Send email using Resend
                    params: resend.Emails.SendParams = {
                        "from": from_address,
                        "to": [email],
                        "subject": subject,
                        "html": personalized_html,
                    }

                    response = resend.Emails.send(params)

                    if response.get("id"):
                        success_count += 1
                        logger.info(
                            "Email sent via Resend",
                            category=LogCategory.INTEGRATION,
                            email=email,
                            recipient_name=name,
                            resend_id=response["id"],
                        )
                    else:
                        logger.warning(
                            "Failed to send via Resend",
                            category=LogCategory.INTEGRATION,
                            email=email,
                            recipient_name=name,
                        )

                except Exception as e:
                    logger.exception(
                        "Error sending Resend email",
                        category=LogCategory.INTEGRATION,
                        email=email,
                        recipient_name=name,
                        error=str(e),
                    )
                    continue

            if success_count > 0:
                logger.info(
                    "Email summary via Resend",
                    category=LogCategory.INTEGRATION,
                    org_id=org_id,
                    success_count=success_count,
                    total_recipients=len(recipients),
                )
                return True
            else:
                logger.warning(
                    "Resend failed, falling back to SendGrid",
                    category=LogCategory.INTEGRATION,
                )

        except Exception as e:
            logger.exception(
                "Resend initialization failed, falling back to SendGrid",
                category=LogCategory.INTEGRATION,
                error=str(e),
            )

    # Fallback to SendGrid
    try:
        # Check if SendGrid API key is configured
        api_key = settings.SENDGRID_API_KEY
        if not api_key:
            logger.error(
                "Neither Resend nor SendGrid API keys are configured",
                category=LogCategory.INTEGRATION,
            )
            return False

        logger.info(
            "Using SendGrid",
            category=LogCategory.INTEGRATION,
            api_key_length=len(api_key),
        )

        # Set up SendGrid client
        sg = SendGridAPIClient(api_key)

        # Send individual emails to each recipient
        success_count = 0
        for email, name in recipients:
            try:
                # Personalize the HTML body with recipient name
                personalized_html = html_body.replace("{{recipient_name}}", name)

                # Create message for this recipient
                message = Mail(
                    from_email=from_address,
                    to_emails=email,
                    subject=subject,
                    html_content=personalized_html,
                )

                # Send email
                response = sg.send(message)
                if response.status_code in [200, 201, 202]:  # type: ignore[attr-defined]
                    success_count += 1
                    logger.info(
                        "Email sent via SendGrid",
                        category=LogCategory.INTEGRATION,
                        email=email,
                        recipient_name=name,
                        status_code=response.status_code,  # type: ignore[attr-defined]
                    )
                else:
                    logger.warning(
                        "Failed to send email via SendGrid",
                        category=LogCategory.INTEGRATION,
                        email=email,
                        recipient_name=name,
                        status_code=response.status_code,  # type: ignore[attr-defined]
                    )

            except Exception as e:
                logger.exception(
                    "Error sending email",
                    category=LogCategory.INTEGRATION,
                    email=email,
                    recipient_name=name,
                    error=str(e),
                )
                continue

        logger.info(
            "Email summary",
            category=LogCategory.INTEGRATION,
            org_id=org_id,
            success_count=success_count,
            total_recipients=len(recipients),
        )
        return success_count > 0

    except Exception as e:
        logger.exception(
            "Error setting up email sending",
            category=LogCategory.INTEGRATION,
            org_id=org_id,
            error=str(e),
        )
        return False
