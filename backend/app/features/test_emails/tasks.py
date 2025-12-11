from __future__ import annotations

from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger
from backend.app.core.config import get_settings
from backend.app.db.session import SessionLocal
from backend.app.features.test_emails import service as email_service

logger = get_logger(__name__)
settings = get_settings()

# Note: In the actual implementation, this would be imported from the main Celery app
# For now, we'll define the task signatures for documentation


def cleanup_expired_email_inboxes() -> int:
    """
    Celery task to clean up expired email inboxes and their emails.

    This task should be scheduled to run periodically (e.g., every hour)
    using Celery Beat.

    Returns:
        int: Number of expired inboxes cleaned up
    """
    db: Session = SessionLocal()
    try:
        count = email_service.cleanup_expired_emails(db)
        logger.info(f"Cleaned up {count} expired email inboxes")
        return int(count)
    finally:
        db.close()


# Example Celery Beat schedule configuration (add to main Celery config):
"""
from celery.schedules import crontab

beat_schedule = {
    'cleanup-expired-email-inboxes': {
        'task': 'backend.app.features.test_emails.tasks.cleanup_expired_email_inboxes',
        'schedule': crontab(minute=0),  # Run every hour
    },
}
"""
