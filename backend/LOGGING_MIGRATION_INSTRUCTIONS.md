# Logging Migration Instructions for Subagents

## Overview
We're migrating from 3 separate logging systems to 1 unified structured logging system using structlog.

## Migration Pattern

### 1. Update Imports
Replace ALL of these old imports:
```python
# OLD - DO NOT USE:
import logging
from backend.app.utils.logger import get_logger
from backend.app.utils.logger import AppLogger
from backend.app.utils.logger import info, warning, error, debug
from backend.app.core.category_logger import log
```

With this new import:
```python
# NEW - USE THIS:
from backend.app.core.category_logger import LogCategory, get_logger
```

### 2. Initialize Logger
Replace ALL of these patterns:
```python
# OLD - DO NOT USE:
logger = logging.getLogger(__name__)
logger = logging.getLogger('some.name')
logger = get_logger()
self.logger = AppLogger().logger
```

With:
```python
# NEW - USE THIS:
logger = get_logger(__name__)
```

### 3. Update Logging Calls
Convert unstructured logging to structured logging with categories:

#### OLD Pattern:
```python
logger.info(f"[WARM POOL] Found {count} runners in pool")
logger.error(f"Failed to connect: {error}")
log(LogCategory.API, "Request processed")
```

#### NEW Pattern:
```python
logger.info(
    "Found runners in pool",
    category=LogCategory.WARM_POOL,
    count=count
)

logger.error(
    "Failed to connect",
    category=LogCategory.INTEGRATION,
    error=str(error)
)
```

### 4. Category Selection Guide

Choose the appropriate LogCategory based on the file/functionality:

| File/Directory Pattern | Category to Use |
|------------------------|----------------|
| `*/worker/*`, `*/tasks/*` | `LogCategory.WORKER` |
| `*/endpoints/*`, `*/routes/*`, middleware | `LogCategory.API` |
| `*/auth/*`, login, permissions | `LogCategory.AUTH` |
| email, slack, webhooks, external APIs | `LogCategory.INTEGRATION` |
| database operations, queries | `LogCategory.DATABASE` |
| `*/runs/*`, `*/tests/*`, test execution | `LogCategory.TEST_EXECUTION` |
| warm pool, containers, ECS | `LogCategory.WARM_POOL` |
| AI/ML operations | `LogCategory.AI` |
| Default/unsure | `LogCategory.GENERAL` |

### 5. Structured Data Guidelines

Instead of string interpolation, use structured fields:

#### BAD:
```python
logger.info(f"Processing run {run_id} for test {test_name} in env {env}")
```

#### GOOD:
```python
logger.info(
    "Processing test run",
    category=LogCategory.TEST_EXECUTION,
    run_id=run_id,
    test_name=test_name,
    environment=env
)
```

### 6. Common Patterns

#### Exception Logging:
```python
try:
    # code
except Exception as e:
    logger.exception(
        "Operation failed",
        category=LogCategory.WORKER,
        operation="data_processing",
        error=str(e)
    )
```

#### Performance Logging:
```python
start_time = time.time()
# ... operation ...
duration = time.time() - start_time
logger.info(
    "Operation completed",
    category=LogCategory.API,
    duration_seconds=duration,
    operation_type="database_query"
)
```

#### Multi-line to Single-line:
```python
# OLD:
logger.info(
    f"[WORKER] Task {task_id} started\n"
    f"Type: {task_type}\n"
    f"Queue: {queue_name}"
)

# NEW:
logger.info(
    "Task started",
    category=LogCategory.WORKER,
    task_id=task_id,
    task_type=task_type,
    queue_name=queue_name
)
```

## Important Notes

1. **Remove prefixes** like [WARM POOL], [AUTH], etc. - the category handles this
2. **Keep messages short** - put details in structured fields
3. **Use snake_case** for field names
4. **Convert numbers/objects** to appropriate types (not everything as strings)
5. **One log entry per event** - don't duplicate or split across multiple lines

## Files to Skip
- Migration scripts themselves
- Test files (can be done later)
- Already migrated files (check imports)
