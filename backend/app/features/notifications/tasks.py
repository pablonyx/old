"""
Tasks for sending notifications.
"""
from typing import Optional

from celery import shared_task

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.db import get_db
from backend.app.utils.email import send_org_email

logger = get_logger(__name__)


@shared_task(name="send_org_email_task")
def send_org_email_task(
    org_id: int,
    subject: str,
    html_body: str,
    from_email: Optional[str] = None,
    from_name: Optional[str] = None,
) -> bool:
    """
    Celery task to send an email to the organization's configured Gmail integration recipient.
    This task can be called asynchronously to avoid blocking API requests.

    Args:
        org_id: Organization ID
        subject: Email subject
        html_body: HTML content of the email
        from_email: Optional custom from email
        from_name: Optional custom from name

    Returns:
        bool: True if the email was sent, False otherwise
    """
    logger.info(
        "Starting send_org_email_task",
        category=LogCategory.INTEGRATION,
        org_id=org_id,
        subject=subject,
        from_email=from_email,
        from_name=from_name,
    )

    try:
        # Get DB session
        db = next(get_db())

        # Send email using the utility function
        result = send_org_email(
            db=db,
            org_id=org_id,
            subject=subject,
            html_body=html_body,
            from_email=from_email,
            from_name=from_name,
        )

        logger.info(
            "Email task completed",
            category=LogCategory.INTEGRATION,
            org_id=org_id,
            success=bool(result),
            result=result,
        )
        return bool(result)

    except Exception as e:
        logger.error(
            "Error in send_org_email_task",
            category=LogCategory.INTEGRATION,
            error=str(e),
            org_id=org_id,
        )
        return False
