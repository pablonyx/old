import logging
from typing import Any, Literal, Optional

import sentry_sdk
from sentry_sdk.integrations.celery import CeleryIntegration
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.logging import LoggingIntegration
from sentry_sdk.integrations.redis import RedisIntegration
from sentry_sdk.integrations.sqlalchemy import SqlalchemyIntegration
from sentry_sdk.integrations.starlette import StarletteIntegration
from sentry_sdk.types import Event, Hint

from backend.app.core.config import settings


def init_sentry() -> None:
    """Initialize Sentry error tracking and performance monitoring."""
    if not settings.SENTRY_DSN:
        logging.info("Sentry DSN not configured, skipping Sentry initialization")
        return

    # Configure logging integration
    logging_integration = LoggingIntegration(
        level=logging.INFO,  # Capture info and above as breadcrumbs
        event_level=logging.ERROR,  # Send errors as events
    )

    sentry_sdk.init(
        dsn=settings.SENTRY_DSN,
        # Performance Monitoring
        traces_sample_rate=settings.SENTRY_TRACES_SAMPLE_RATE,
        # Profiling
        profiles_sample_rate=settings.SENTRY_PROFILES_SAMPLE_RATE,
        # Release tracking
        release=settings.RELEASE_VERSION,
        # Environment
        environment=settings.ENVIRONMENT,
        # Integrations
        integrations=[
            FastApiIntegration(
                transaction_style="endpoint",
                failed_request_status_codes={400, 401, 403, 404, 405, 422},
            ),
            StarletteIntegration(
                transaction_style="endpoint",
                failed_request_status_codes={400, 401, 403, 404, 405, 422},
            ),
            SqlalchemyIntegration(),
            RedisIntegration(),
            CeleryIntegration(
                monitor_beat_tasks=True,
                propagate_traces=True,
            ),
            logging_integration,
        ],
        # Configure breadcrumbs
        max_breadcrumbs=50,
        attach_stacktrace=True,
        send_default_pii=False,  # Don't send personally identifiable information
        # Configure error filtering
        before_send=before_send,
        # Configure transaction filtering
        before_send_transaction=before_send_transaction,
        # Additional options
        server_name=settings.SERVER_NAME,
        in_app_include=["app"],
        debug=settings.DEBUG and settings.ENVIRONMENT == "development",
    )

    logging.info("Sentry initialized successfully")


def before_send(event: Event, hint: Hint) -> Optional[Event]:
    """Filter and modify events before sending to Sentry."""
    # Skip health check errors
    if "transaction" in event and "/health" in event["transaction"]:
        return None

    # Skip expected 4xx errors
    if "exception" in event:
        exception = hint.get("original_exception", None)
        if exception:
            # Skip validation errors
            if hasattr(exception, "__class__") and exception.__class__.__name__ in [
                "RequestValidationError",
                "ValidationError",
            ]:
                return None

    # Remove sensitive data from request data
    if "request" in event and "data" in event["request"]:
        data = event["request"]["data"]
        if isinstance(data, dict):
            # Remove sensitive fields
            sensitive_fields = ["password", "token", "secret", "api_key", "auth"]
            for field in sensitive_fields:
                if field in data:
                    data[field] = "[REDACTED]"

    return event


def before_send_transaction(event: Event, hint: Hint) -> Optional[Event]:
    """Filter transactions before sending to Sentry."""
    # Skip health check transactions
    if event.get("transaction") in ["/health", "/api/health", "/metrics"]:
        return None

    # Skip static file transactions
    if event.get("transaction", "").startswith("/static/"):
        return None

    return event


def capture_message(
    message: str,
    level: Literal["fatal", "critical", "error", "warning", "info", "debug"] = "info",
    **kwargs: Any
) -> None:
    """Capture a message to Sentry with additional context."""
    with sentry_sdk.push_scope() as scope:
        for key, value in kwargs.items():
            scope.set_context(key, value)
        sentry_sdk.capture_message(message, level=level)


def capture_exception(exception: Exception, **kwargs: Any) -> None:
    """Capture an exception to Sentry with additional context."""
    with sentry_sdk.push_scope() as scope:
        for key, value in kwargs.items():
            scope.set_context(key, value)
        sentry_sdk.capture_exception(exception)
