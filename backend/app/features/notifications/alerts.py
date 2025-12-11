"""Signal handlers for sending alert emails on task failures."""

from __future__ import annotations

from typing import Any, Optional

from celery.signals import task_failure

from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.notifications.tasks import send_org_email_task

logger = get_logger(__name__)


@task_failure.connect
def send_failure_alert(
    sender: Optional[Any] = None,
    task_id: Optional[str] = None,
    exception: Optional[Exception] = None,
    args: Optional[tuple[Any, ...]] = None,
    kwargs: Optional[dict[str, Any]] = None,
    traceback: Optional[Any] = None,
    einfo: Optional[Any] = None,
    **extra: Any,
) -> None:
    """Email an alert when a Celery task fails."""
    if not settings.EMAIL_ALERTS_ENABLED or not settings.EMAIL_ALERTS_ORG_ID:
        return
    if settings.LOCAL_DEV:
        return

    subject = f"Task {getattr(sender, 'name', 'unknown')} failed"
    message = f"<p>{str(exception)}</p>"
    try:
        send_org_email_task.delay(
            settings.EMAIL_ALERTS_ORG_ID,
            subject,
            message,
        )
        logger.info(
            "Alert email scheduled",
            category=LogCategory.INTEGRATION,
            task_name=getattr(sender, "name", None),
        )
    except Exception as exc:  # pragma: no cover - logging only
        logger.warning(
            "Failed to send alert email",
            category=LogCategory.INTEGRATION,
            error=str(exc),
        )
