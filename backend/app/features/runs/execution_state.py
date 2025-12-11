"""Execution state management for real-time test monitoring.

This module provides Redis-based storage for test execution state,
allowing the UI to show live progress even after page reloads.
"""
import json
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel

from backend.app.db.redis import sync_redis_client


class StepExecutionState(BaseModel):
    """State of a single step during execution."""

    step_id: str
    step_type: str
    description: str
    status: str  # "pending", "running", "passed", "failed"
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    current_command: Optional[str] = None
    error: Optional[str] = None


class ExecutionState(BaseModel):
    """Overall execution state for a test run."""

    run_id: str
    status: str  # "starting", "running", "completed", "failed"
    current_step_index: int
    total_steps: int
    steps: List[StepExecutionState]
    started_at: datetime
    updated_at: datetime
    test_name: Optional[str] = None
    execution_mode: str = "regular"  # "regular" or "natural_language"


async def set_execution_state(run_id: str, state: ExecutionState) -> None:
    """Store execution state in Redis with TTL.

    Args:
        run_id: The run ID
        state: The execution state to store
    """
    # Use the synchronous client; wrap in async function – this is fast enough and
    # avoids importing a second async redis implementation.
    redis = sync_redis_client
    key = f"execution_state:{run_id}"
    # Use custom encoder to handle datetime
    state_json = json.dumps(state.model_dump(), default=str)
    redis.setex(key, 3600, state_json)  # 1 hour TTL


async def get_execution_state(run_id: str) -> Optional[ExecutionState]:
    """Retrieve current execution state.

    Args:
        run_id: The run ID

    Returns:
        ExecutionState if found, None otherwise
    """
    redis = sync_redis_client
    key = f"execution_state:{run_id}"
    data = redis.get(key)
    if data:
        # Parse JSON and convert datetime strings back to datetime objects
        state_dict = json.loads(data)
        # Convert datetime strings back to datetime objects
        if state_dict.get("started_at"):
            state_dict["started_at"] = datetime.fromisoformat(state_dict["started_at"])
        if state_dict.get("updated_at"):
            state_dict["updated_at"] = datetime.fromisoformat(state_dict["updated_at"])
        # Convert step datetimes
        for step in state_dict.get("steps", []):
            if step.get("started_at"):
                step["started_at"] = datetime.fromisoformat(step["started_at"])
            if step.get("completed_at"):
                step["completed_at"] = datetime.fromisoformat(step["completed_at"])
        return ExecutionState(**state_dict)
    return None


async def update_step_state(
    run_id: str,
    step_index: int,
    status: Optional[str] = None,
    current_command: Optional[str] = None,
    error: Optional[str] = None,
    started_at: Optional[datetime] = None,
    completed_at: Optional[datetime] = None,
) -> None:
    """Update a specific step's state.

    Args:
        run_id: The run ID
        step_index: Index of the step to update
        status: New status
        current_command: Current command being executed
        error: Error message if any
        started_at: When the step started
        completed_at: When the step completed
    """
    state = await get_execution_state(run_id)
    if not state or step_index >= len(state.steps):
        return

    step = state.steps[step_index]
    if status:
        step.status = status
    if current_command is not None:
        step.current_command = current_command
    if error is not None:
        step.error = error
    if started_at:
        step.started_at = started_at
    if completed_at:
        step.completed_at = completed_at

    state.updated_at = datetime.utcnow()
    if status == "running":
        state.current_step_index = step_index

    await set_execution_state(run_id, state)


async def clear_execution_state(run_id: str) -> None:
    """Clear execution state from Redis.

    Args:
        run_id: The run ID
    """
    redis = sync_redis_client
    key = f"execution_state:{run_id}"
    redis.delete(key)
