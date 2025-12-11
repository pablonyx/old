"""Action steps validation and typing for the test DSL."""

from pathlib import Path
from typing import Any, Dict, List

import yaml
from jsonschema import ValidationError, validate

# Path to schema files (relative to repo root)
BASE = Path(__file__).parents[2] / "shared" / "steps"
SCHEMA_PATH = BASE / "schema.yaml"
META_PATH = BASE / "meta.yaml"

# Load schema at import time
with open(SCHEMA_PATH, "r") as f:
    STEP_SCHEMA = yaml.safe_load(f)

# Load metadata at import time
with open(META_PATH, "r") as f:
    STEP_META = yaml.safe_load(f)

# Create a Literal type for ActionType based on schema
action_types = STEP_SCHEMA["properties"]["type"]["enum"]


class StepValidationError(Exception):
    """Exception raised when step validation fails."""

    def __init__(self, error: ValidationError):
        self.error = error
        super().__init__(str(error))


def validate_step(step_data: Dict[str, Any]) -> None:
    """
    Validate a step against the JSON schema.

    Args:
        step_data: Dictionary containing step data

    Raises:
        StepValidationError: If validation fails
    """
    try:
        validate(instance=step_data, schema=STEP_SCHEMA)
    except ValidationError as e:
        raise StepValidationError(e) from e


def validate_steps(steps: List[Dict[str, Any]]) -> None:
    """
    Validate multiple steps against the JSON schema.

    Args:
        steps: List of dictionaries containing step data

    Raises:
        StepValidationError: If validation fails for any step
    """
    for i, step in enumerate(steps):
        try:
            validate_step(step)
        except StepValidationError as e:
            raise StepValidationError(f"Error in step {i+1}: {e}") from e


def get_step_metadata() -> list[dict[str, Any]]:
    """
    Get step metadata for UI display.

    Returns:
        List of step metadata objects
    """
    return list(STEP_META)


def get_schema() -> dict[str, Any]:
    """
    Get the full JSON schema.

    Returns:
        JSON schema as a dictionary
    """
    return dict(STEP_SCHEMA)
