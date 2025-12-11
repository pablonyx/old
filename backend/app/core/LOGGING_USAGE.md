# Category-Based Logging Usage Guide

## Overview

The platform now uses a category-based logging system that allows filtering logs by category through environment variables. This helps reduce log spam in production while maintaining detailed logs for debugging.

## Basic Usage

```python
from backend.app.core.category_logger import get_logger, LogCategory

# Get a logger instance
logger = get_logger(__name__)

# Log with a category
logger.info("User authenticated", user_id=123, category=LogCategory.AUTH)
logger.error("Database connection failed", error=str(e), category=LogCategory.DATABASE)
logger.debug("Processing request", request_id=req_id, category=LogCategory.API)

# Log without a category (always shown)
logger.info("Critical system message")
```

## Available Categories

- `API` - General API operations
- `AUTH` - Authentication and authorization
- `DATABASE` - Database operations
- `REDIS` - Redis operations
- `RUNNER` - Test runner operations
- `RUNNER_V2` - Runner v2 specific logs
- `EXECUTION` - Test execution
- `WEBSOCKET` - WebSocket connections
- `ECS` - ECS task management
- `ECS_LAUNCHER` - ECS task launching
- `ECS_CLEANUP` - ECS cleanup operations
- `WARM_POOL` - Warm pool management
- `TEST` - Test operations
- `SUITE` - Test suite operations
- `SUITE_ORCHESTRATOR` - Suite orchestration
- `WORKER` - Worker operations
- `CELERY` - Celery task processing
- `SCHEDULER` - Task scheduling
- `AI` - AI operations
- `AI_CHAT` - AI chat interactions
- `AI_AGENT` - AI agent operations
- `RECORDING` - Recording operations
- `VARIABLES` - Variable management
- `NOTIFICATIONS` - Notifications
- `DEBUG` - Debug information (enables all categories)
- `PERFORMANCE` - Performance metrics
- `METRICS` - General metrics

## Environment Configuration

Set the `LOG_CATEGORIES` environment variable to control which categories are logged:

```bash
# Enable specific categories (comma-separated)
LOG_CATEGORIES=auth,database,ecs

# Enable all categories
LOG_CATEGORIES=all

# Enable debug mode (shows all categories)
LOG_CATEGORIES=debug

# Default categories (if not specified)
# api, auth, execution, ecs, worker, ai
```

## Examples

### Authentication Module
```python
logger = get_logger(__name__)

def authenticate_user(email: str, password: str):
    logger.info("Authentication attempt", email=email, category=LogCategory.AUTH)
    try:
        user = verify_credentials(email, password)
        logger.info("Authentication successful", user_id=user.id, category=LogCategory.AUTH)
        return user
    except InvalidCredentialsError as e:
        logger.warning("Authentication failed", email=email, reason=str(e), category=LogCategory.AUTH)
        raise
```

### Database Operations
```python
logger = get_logger(__name__)

async def get_test_by_id(test_id: int):
    logger.debug("Fetching test", test_id=test_id, category=LogCategory.DATABASE)
    try:
        test = await db.fetch_one(query, {"id": test_id})
        logger.debug("Test fetched successfully", test_id=test_id, category=LogCategory.DATABASE)
        return test
    except DatabaseError as e:
        logger.error("Database query failed", test_id=test_id, error=str(e), category=LogCategory.DATABASE)
        raise
```

### ECS Task Management
```python
logger = get_logger(__name__)

async def launch_runner(session_id: str):
    logger.info("Launching ECS task", session_id=session_id, category=LogCategory.ECS_LAUNCHER)

    task_arn = await ecs_client.run_task(...)
    logger.info("ECS task launched", session_id=session_id, task_arn=task_arn, category=LogCategory.ECS_LAUNCHER)

    return task_arn
```

## Best Practices

1. **Always use categories** for better log filtering
2. **Choose appropriate log levels**:
   - `debug`: Detailed information for debugging
   - `info`: General informational messages
   - `warning`: Warning messages that don't prevent operation
   - `error`: Error messages for failures
   - `critical`: Critical failures that may crash the system

3. **Include relevant context** in log messages (user_id, session_id, etc.)
4. **Be consistent** with category usage within a module
5. **Don't log sensitive information** (passwords, tokens, etc.)

## Migration from Old Logging

Old style:
```python
from backend.app.core.logging import info
info("Something happened")
```

New style:
```python
from backend.app.core.category_logger import get_logger, LogCategory
logger = get_logger(__name__)
logger.info("Something happened", category=LogCategory.API)
```
