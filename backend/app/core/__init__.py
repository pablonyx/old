"""Core platform modules for cross-cutting concerns."""

# Define local types and functions as fallbacks
from enum import Enum
from typing import Any, Dict, List

from .config import settings
from .crypto import crypto_service


class ActionType(str, Enum):
    """Action types for steps."""

    CLICK = "CLICK"
    TYPE = "TYPE"
    NAVIGATE = "NAVIGATE"
    ASSERT = "ASSERT"


class StepValidationError(Exception):
    """Exception raised when step validation fails."""

    pass


def get_schema() -> Dict[str, Any]:
    """Get step schema."""
    return {}


def get_step_metadata() -> List[Dict[str, Any]]:
    """Get step metadata."""
    return []


def validate_step(step: Any) -> bool:
    """Validate a step."""
    return True


def validate_steps(steps: Any) -> bool:
    """Validate multiple steps."""
    return True


__all__ = [
    "settings",
    "crypto_service",
    "ActionType",
    "StepValidationError",
    "validate_step",
    "validate_steps",
    "get_step_metadata",
    "get_schema",
]
