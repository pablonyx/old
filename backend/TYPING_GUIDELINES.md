# Python Typing Best Practices for Keystone Platform

## Overview
This document establishes typing conventions and best practices for the Keystone platform backend. Strong typing improves code quality, catches bugs early, and enhances developer experience.

## Core Principles

1. **No `Any` or `Dict[str, Any]` returns** - Always use specific types
2. **Type everything** - All function parameters and returns must be typed
3. **Prefer composition** - Use Pydantic models and TypedDict over raw dicts
4. **Fail at development time** - Catch type errors before runtime

## Type Organization

### Directory Structure
```
backend/
├── app/
│   ├── core/
│   │   ├── schemas.py      # Shared Pydantic models
│   │   └── types.py        # Shared TypedDict, Enums, type aliases
│   └── features/
│       └── {feature}/
│           ├── schemas.py  # Feature-specific Pydantic models
│           ├── types.py    # Feature-specific types
│           └── models.py   # SQLAlchemy models
```

### Import Conventions
```python
# Absolute imports for shared types
from backend.app.core.schemas import BaseResponse, PaginatedResponse
from backend.app.core.types import EntityId, JsonDict

# Relative imports within features
from .schemas import TestCreate, TestRead
from .types import TestStatus, StepResult
```

## API Endpoints

### ❌ Bad: Returning Dict[str, Any]
```python
@router.post("/tests/{test_id}/run")
async def run_test(test_id: int) -> Dict[str, Any]:
    result = await test_service.run_test(test_id)
    return {
        "status": "success",
        "data": result,
        "timestamp": datetime.utcnow()
    }
```

### ✅ Good: Using Pydantic Models
```python
# schemas.py
class RunTestRequest(BaseModel):
    environment: str
    variables: Dict[str, str] = Field(default_factory=dict)

class RunTestResponse(BaseModel):
    status: Literal["success", "failed", "error"]
    run_id: int
    test_id: int
    timestamp: datetime

# endpoints.py
@router.post("/tests/{test_id}/run", response_model=RunTestResponse)
async def run_test(
    test_id: int,
    request: RunTestRequest,
    db: AsyncSession = Depends(get_db)
) -> RunTestResponse:
    run = await test_service.run_test(test_id, request)
    return RunTestResponse(
        status="success",
        run_id=run.id,
        test_id=test_id,
        timestamp=run.created_at
    )
```

## Service Functions

### ❌ Bad: Loose typing
```python
async def get_test_results(test_id: int) -> Dict[str, Any]:
    results = await db.query(...)
    return {
        "results": results,
        "summary": calculate_summary(results)
    }
```

### ✅ Good: Specific return types
```python
# types.py
class TestResultSummary(TypedDict):
    total_steps: int
    passed_steps: int
    failed_steps: int
    duration_ms: int

# schemas.py
class TestResults(BaseModel):
    test_id: int
    run_id: int
    steps: List[StepResult]
    summary: TestResultSummary

# service.py
async def get_test_results(
    test_id: int,
    db: AsyncSession
) -> TestResults:
    results = await db.query(...)
    return TestResults(
        test_id=test_id,
        run_id=results.run_id,
        steps=[StepResult.from_orm(s) for s in results.steps],
        summary=calculate_summary(results)
    )
```

## Background Tasks (Celery)

### ❌ Bad: Untyped task results
```python
@celery_app.task
def process_test_run(run_id: int) -> Dict[str, Any]:
    # Process run
    return {"status": "completed", "results": {...}}
```

### ✅ Good: Typed task results
```python
# types.py
class TaskResult(TypedDict):
    task_id: str
    status: Literal["pending", "running", "completed", "failed"]
    result: Optional[RunResult]
    error: Optional[str]

# tasks.py
@celery_app.task
def process_test_run(run_id: int) -> TaskResult:
    try:
        result = execute_run(run_id)
        return TaskResult(
            task_id=process_test_run.request.id,
            status="completed",
            result=result,
            error=None
        )
    except Exception as e:
        return TaskResult(
            task_id=process_test_run.request.id,
            status="failed",
            result=None,
            error=str(e)
        )
```

## WebSocket Messages

### ❌ Bad: Untyped messages
```python
async def handle_message(websocket: WebSocket, message: Dict[str, Any]):
    if message["type"] == "execute":
        await execute_command(message["data"])
```

### ✅ Good: Discriminated unions
```python
# types.py
class ExecuteMessage(TypedDict):
    type: Literal["execute"]
    payload: ExecutePayload
    id: str

class StatusMessage(TypedDict):
    type: Literal["status"]
    status: RunStatus
    id: str

WebSocketMessage = Union[ExecuteMessage, StatusMessage]

# websocket_handler.py
async def handle_message(
    websocket: WebSocket,
    message: WebSocketMessage
) -> None:
    if message["type"] == "execute":
        # TypeScript knows message is ExecuteMessage here
        await execute_command(message["payload"])
    elif message["type"] == "status":
        await update_status(message["status"])
```

## Common Patterns

### 1. API Response Wrapper
```python
# core/schemas.py
T = TypeVar('T')

class ApiResponse(BaseModel, Generic[T]):
    success: bool
    data: T
    error: Optional[str] = None
    timestamp: datetime = Field(default_factory=datetime.utcnow)

# Usage
@router.get("/tests", response_model=ApiResponse[List[TestRead]])
async def list_tests() -> ApiResponse[List[TestRead]]:
    tests = await test_service.list_tests()
    return ApiResponse(success=True, data=tests)
```

### 2. Paginated Responses
```python
# core/schemas.py
class PaginatedResponse(BaseModel, Generic[T]):
    items: List[T]
    total: int
    page: int
    page_size: int
    total_pages: int

# Usage
@router.get("/tests", response_model=PaginatedResponse[TestRead])
async def list_tests(
    page: int = 1,
    page_size: int = 20
) -> PaginatedResponse[TestRead]:
    return await test_service.list_tests_paginated(page, page_size)
```

### 3. Database Models to Pydantic
```python
# models.py
class Test(Base):
    __tablename__ = "tests"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str]
    steps: Mapped[List[Dict[str, Any]]] = mapped_column(JSON)

# schemas.py
class TestRead(BaseModel):
    id: int
    name: str
    steps: List[StepDefinition]  # Not Dict[str, Any]!

    model_config = ConfigDict(from_attributes=True)
```

### 4. Configuration Types
```python
# types.py
class RedisConfig(TypedDict):
    host: str
    port: int
    db: int
    password: Optional[str]

class DatabaseConfig(TypedDict):
    url: str
    pool_size: int
    max_overflow: int

# config.py
def get_redis_config() -> RedisConfig:
    return RedisConfig(
        host=os.getenv("REDIS_HOST", "localhost"),
        port=int(os.getenv("REDIS_PORT", "6379")),
        db=int(os.getenv("REDIS_DB", "0")),
        password=os.getenv("REDIS_PASSWORD")
    )
```

## Type Choice Guidelines

### When to use Pydantic Models
- API request/response bodies
- Complex nested structures
- When you need validation
- Data that crosses service boundaries
- ORM model serialization

### When to use TypedDict
- Simple dictionary structures
- Internal service communication
- Configuration objects
- When you need dict compatibility
- Celery task results

### When to use Dataclasses
- Simple data containers
- Internal domain models
- When you need methods on the type
- Immutable data structures

### When to use Enums
- Fixed sets of values
- Status codes
- Step types
- Any "magic strings"

## Migration Strategy

### Phase 1: Stop the bleeding
1. Add typing requirement to PR checklist
2. All new code must follow these guidelines
3. Run `mypy --strict` on new files

### Phase 2: Critical paths
1. Type all API endpoints
2. Type service layer interfaces
3. Type background task results

### Phase 3: Full coverage
1. Gradually type remaining functions
2. Add mypy to CI/CD pipeline
3. Enforce strict typing mode

## Type Checking

### Local Development
```bash
# Check single file
mypy app/features/tests/endpoints.py --strict

# Check feature
mypy app/features/tests --strict

# Check everything
mypy app --strict
```

### Pre-commit Hook
```yaml
# .pre-commit-config.yaml
- repo: https://github.com/pre-commit/mirrors-mypy
  rev: v1.0.0
  hooks:
    - id: mypy
      args: [--strict, --ignore-missing-imports]
```

## Common Type Aliases

```python
# app/core/types.py

# IDs
EntityId = Union[int, str]
UserId = int
TestId = int
RunId = int

# JSON types
JsonValue = Union[str, int, float, bool, None, Dict[str, Any], List[Any]]
JsonDict = Dict[str, JsonValue]

# Time types
Timestamp = float
ISODatetime = str

# Common structures
Headers = Dict[str, str]
QueryParams = Dict[str, Union[str, List[str]]]
FormData = Dict[str, Union[str, bytes]]

# Step types
StepResult = Union[SuccessResult, FailureResult, ErrorResult]
```

## Examples from Our Codebase

### AI Service Types
```python
# features/ai/types.py
class AICompletionRequest(TypedDict):
    prompt: str
    model: Literal["gpt-4", "claude-3"]
    temperature: float
    max_tokens: int

class AICompletionResponse(BaseModel):
    text: str
    usage: TokenUsage
    model: str

# features/ai/service.py
async def complete(
    request: AICompletionRequest,
    user_id: UserId
) -> AICompletionResponse:
    # Implementation
    pass
```

### Test Execution Types
```python
# features/runs/schemas.py
class RunCreate(BaseModel):
    test_id: TestId
    environment: str
    variables: Dict[str, str] = Field(default_factory=dict)

class RunStatus(str, Enum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"

class RunRead(BaseModel):
    id: RunId
    test_id: TestId
    status: RunStatus
    started_at: Optional[datetime]
    completed_at: Optional[datetime]
    results: Optional[RunResults]
```

## Type Validation

### Runtime Validation
```python
from pydantic import validate_call

@validate_call
def process_step_result(
    step_id: int,
    result: StepResult
) -> ProcessedResult:
    # Pydantic validates inputs at runtime
    pass
```

### Static Analysis
```python
# mypy will catch these errors
result: TestResults = {"status": "ok"}  # Error: dict is not TestResults
test_id: TestId = "abc"  # Error: str is not int
```

## Enforcement

1. **Code Review**: Reject PRs with `Any` or `Dict[str, Any]` returns
2. **CI/CD**: Run `mypy --strict` in GitHub Actions
3. **Pre-commit**: Local type checking before commits
4. **Documentation**: Link to this guide in PR template

Remember: **Every `Dict[str, Any]` is a bug waiting to happen!**
