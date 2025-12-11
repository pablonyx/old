"""
Category-based logging system with runtime filtering.

This module provides a logging wrapper that allows filtering logs by category
using environment variables. Categories are passed as parameters to log calls.
"""

import os
from enum import Enum
from typing import Any, Optional, Set

import structlog


class LogCategory(str, Enum):
    """Enumeration of all log categories in the system."""

    # Core systems
    API = "api"
    AUTH = "auth"
    DATABASE = "database"
    REDIS = "redis"

    # Execution and runners
    RUNNER = "runner"
    RUNNER_V2 = "runner_v2"
    EXECUTION = "execution"
    TEST_EXECUTION = "test_execution"  # Added missing category
    WEBSOCKET = "websocket"

    # ECS and infrastructure
    ECS = "ecs"
    ECS_LAUNCHER = "ecs_launcher"
    ECS_CLEANUP = "ecs_cleanup"
    WARM_POOL = "warm_pool"

    # Test management
    TEST = "test"
    SUITE = "suite"
    SUITE_ORCHESTRATOR = "suite_orchestrator"

    # Workers and tasks
    WORKER = "worker"
    CELERY = "celery"
    SCHEDULER = "scheduler"

    # AI and agents
    AI = "ai"
    AI_CHAT = "ai_chat"
    AI_AGENT = "ai_agent"

    # Features
    RECORDING = "recording"
    VARIABLES = "variables"
    NOTIFICATIONS = "notifications"
    INTEGRATION = "integration"  # Added missing category

    # Debugging and monitoring
    DEBUG = "debug"
    PERFORMANCE = "performance"
    METRICS = "metrics"
    GENERAL = "general"  # Added missing category


class CategoryLogger:
    """
    Logger wrapper that filters based on categories.

    Usage:
        logger = CategoryLogger("my_module")
        logger.info("User logged in", user_id=123, category=LogCategory.AUTH)
        logger.error("Database connection failed", category=LogCategory.DATABASE)
    """

    _enabled_categories: Set[LogCategory] = set()
    _initialized = False

    def __init__(self, name: str):
        """Initialize logger with a module name."""
        self.logger = structlog.get_logger(name)
        if not CategoryLogger._initialized:
            CategoryLogger._initialize_categories()

    @classmethod
    def _initialize_categories(cls) -> None:
        """Initialize enabled categories from environment."""
        if cls._initialized:
            return

        # Parse enabled categories from environment
        enabled_categories_str = os.getenv("LOG_CATEGORIES", "").strip()

        if enabled_categories_str:
            if enabled_categories_str.lower() == "all":
                cls._enabled_categories = set(LogCategory)
            else:
                # Parse comma-separated list
                category_names = [
                    cat.strip().lower() for cat in enabled_categories_str.split(",")
                ]
                cls._enabled_categories = {
                    cat for cat in LogCategory if cat.value in category_names
                }
        else:
            # Default categories if none specified
            cls._enabled_categories = {
                LogCategory.API,
                LogCategory.AUTH,
                LogCategory.EXECUTION,
                LogCategory.ECS,
                LogCategory.WORKER,
                LogCategory.AI,
            }

        cls._initialized = True

    def _should_log(self, category: Optional[LogCategory]) -> bool:
        """Check if a log with the given category should be emitted."""
        if not category:
            # No category specified - always log
            return True

        # Check if debug mode (all categories enabled)
        if LogCategory.DEBUG in self._enabled_categories:
            return True

        # Check if specific category is enabled
        return category in self._enabled_categories

    def _filter_and_log(
        self,
        method_name: str,
        msg: str,
        category: Optional[LogCategory] = None,
        **kwargs: Any,
    ) -> None:
        """Filter and forward log call to underlying logger."""
        if not self._should_log(category):
            return

        # Add category to kwargs if provided
        if category:
            kwargs["category"] = category.value

        # Get the actual method and call it
        method = getattr(self.logger, method_name)
        method(msg, **kwargs)

    def debug(
        self, msg: str, category: Optional[LogCategory] = None, **kwargs: Any
    ) -> None:
        """Log a debug message with optional category."""
        self._filter_and_log("debug", msg, category, **kwargs)

    def info(
        self, msg: str, category: Optional[LogCategory] = None, **kwargs: Any
    ) -> None:
        """Log an info message with optional category."""
        self._filter_and_log("info", msg, category, **kwargs)

    def warning(
        self, msg: str, category: Optional[LogCategory] = None, **kwargs: Any
    ) -> None:
        """Log a warning message with optional category."""
        self._filter_and_log("warning", msg, category, **kwargs)

    def error(
        self, msg: str, category: Optional[LogCategory] = None, **kwargs: Any
    ) -> None:
        """Log an error message with optional category."""
        self._filter_and_log("error", msg, category, **kwargs)

    def critical(
        self, msg: str, category: Optional[LogCategory] = None, **kwargs: Any
    ) -> None:
        """Log a critical message with optional category."""
        self._filter_and_log("critical", msg, category, **kwargs)

    def exception(
        self, msg: str, category: Optional[LogCategory] = None, **kwargs: Any
    ) -> None:
        """Log an exception with optional category."""
        self._filter_and_log("exception", msg, category, **kwargs)

    @classmethod
    def get_enabled_categories(cls) -> Set[LogCategory]:
        """Get the set of enabled categories."""
        if not cls._initialized:
            cls._initialize_categories()
        return cls._enabled_categories.copy()

    @classmethod
    def is_category_enabled(cls, category: LogCategory) -> bool:
        """Check if a specific category is enabled."""
        if not cls._initialized:
            cls._initialize_categories()
        return category in cls._enabled_categories


def get_logger(name: str) -> CategoryLogger:
    """
    Get a logger instance with category filtering.

    Args:
        name: Logger name (usually __name__)

    Returns:
        CategoryLogger instance

    Example:
        from backend.app.core.category_logger import get_logger, LogCategory

        logger = get_logger(__name__)
        logger.info("User authenticated", user_id=user.id, category=LogCategory.AUTH)
        logger.error("Failed to connect", error=str(e), category=LogCategory.DATABASE)
    """
    return CategoryLogger(name)


def init_logging(log_level: str = "INFO") -> None:
    """
    Initialize the structlog configuration and integrate with Python's logging.

    This should be called once at application startup.
    """
    import logging
    import sys

    # Remove all existing handlers from root logger to prevent duplicates
    root_logger = logging.getLogger()
    for handler in root_logger.handlers[:]:
        root_logger.removeHandler(handler)

    # Create a single console handler
    handler = logging.StreamHandler(sys.stdout)
    handler.setLevel(getattr(logging, log_level.upper()))

    # Simple formatter - just pass through the message since structlog handles formatting
    formatter = logging.Formatter("%(message)s")

    handler.setFormatter(formatter)
    root_logger.addHandler(handler)
    root_logger.setLevel(getattr(logging, log_level.upper()))

    # Disable propagation for specific noisy loggers
    for logger_name in [
        "uvicorn",
        "uvicorn.access",
        "uvicorn.error",
        "httpx",
        "httpcore",
    ]:
        logging.getLogger(logger_name).setLevel(logging.WARNING)

    # Custom renderer for clean aligned console output
    class AlignedConsoleRenderer:
        """Render logs in a clean, aligned format."""

        def __call__(self, logger, method_name, event_dict):
            # Extract key fields
            timestamp = event_dict.get("timestamp", "")
            # Get the log level from method_name (more reliable than event_dict)
            level = (
                method_name.upper()
                if method_name
                else event_dict.get("log_level", "INFO").upper()
            )

            # Extract logger name and simplify it
            logger_name = event_dict.get("logger", "unknown")
            # Remove common prefixes to make it shorter
            logger_name = logger_name.replace("backend.app.", "")
            logger_name = logger_name.replace("features.", "")
            logger_name = logger_name.replace("middleware.", "")

            # Truncate if still too long
            if len(logger_name) > 25:
                # Take the last meaningful part
                parts = logger_name.split(".")
                if len(parts) > 2:
                    logger_name = "..." + ".".join(parts[-2:])
                else:
                    logger_name = "..." + logger_name[-22:]

            # Extract the main message
            message = event_dict.get("event", "")

            # Extract category if present
            category = event_dict.get("category", None)

            # Format remaining fields as key=value pairs (but be selective)
            extra_fields = []
            # Only include certain important fields
            important_fields = {
                "session_id",
                "user_id",
                "org_id",
                "test_id",
                "run_id",
                "duration",
                "status_code",
                "error",
                "path",
                "method",
            }

            for key, value in sorted(event_dict.items()):
                if key in important_fields and key in event_dict:
                    if isinstance(value, str) and len(value) > 30:
                        value = value[:27] + "..."
                    extra_fields.append(f"{key}={value}")

            # Build the final message - much simpler format
            parts = [f"{timestamp} {level:5s}"]

            if category:
                parts.append(f"[{category}]")

            parts.append(f"{logger_name:25s}")
            parts.append(message)

            if extra_fields:
                parts.append("- " + " ".join(extra_fields))

            return " ".join(parts)

    # Configure structlog with simpler processors
    if os.getenv("ENV", "development") == "development":
        # Development: Clean console output
        processors = [
            structlog.stdlib.add_log_level,
            structlog.stdlib.add_logger_name,
            structlog.processors.TimeStamper(fmt="%Y-%m-%d %H:%M:%S"),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            AlignedConsoleRenderer(),  # Our custom console renderer
        ]
    else:
        # Production: JSON output
        processors = [
            structlog.stdlib.add_log_level,
            structlog.stdlib.add_logger_name,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            structlog.processors.JSONRenderer(),
        ]

    # Configure structlog
    structlog.configure(
        processors=processors,
        context_class=dict,
        logger_factory=structlog.stdlib.LoggerFactory(),
        cache_logger_on_first_use=True,
    )

    # Log initialization info
    logger = get_logger("category_logger")
    logger.info(
        "Logging system initialized",
        enabled_categories=[
            cat.value for cat in CategoryLogger.get_enabled_categories()
        ],
        log_level=log_level,
        category=LogCategory.API,
    )
