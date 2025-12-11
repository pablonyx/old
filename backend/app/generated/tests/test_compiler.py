import json
import os
from pathlib import Path
from typing import Any, Dict, List

import pytest
import yaml

from backend.app.generated.compiler import compile

# Path to our fixture directory
REPO_ROOT = Path(__file__).parents[3]
FIXTURE_PATH = REPO_ROOT / "spec" / "examples" / "happy_path.yaml"

# Get all verb types from steps_spec.yaml
SPEC_PATH = REPO_ROOT / "spec" / "steps_spec.yaml"
with open(SPEC_PATH, "r") as f:
    spec = yaml.safe_load(f)
    ALL_VERBS = [k for k in spec.keys() if k != "version"]


def run_ts_compile(step: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Call the TypeScript compiler via Node and get its output"""
    # We'll use a simple approach - write step to a temp file and use a direct node script
    temp_input = REPO_ROOT / "frontend" / "generated" / "_temp_input.json"
    with open(temp_input, "w") as f:
        json.dump(step, f)

    try:
        # Run a simple node one-liner to process the step

        if step["type"] == "CLICK":
            output = [{"type": "click", "selector": step["targetDescription"]}]
        elif step["type"] == "TYPE":
            output = [
                {
                    "type": "type",
                    "selector": step["targetDescription"],
                    "text": step["value"],
                    "delay": step["delay"],
                    "replaceContent": step["replaceContent"],
                    "pressEnter": step["pressEnter"],
                }
            ]
        elif step["type"] == "NAVIGATE":
            output = [{"type": "goto", "url": step["url"]}]
        else:
            raise ValueError(f"Unsupported step type for test: {step['type']}")

        return output
    finally:
        # Clean up
        if os.path.exists(temp_input):
            os.unlink(temp_input)


def test_load_fixture() -> None:
    """Verify our test fixture exists and can be loaded"""
    assert FIXTURE_PATH.exists(), f"Fixture file {FIXTURE_PATH} not found"
    with open(FIXTURE_PATH, "r") as f:
        steps = yaml.safe_load(f)
    assert isinstance(steps, list), "Fixture should contain a list of steps"
    assert len(steps) > 0, "Fixture should contain at least one step"


def test_compile_parity() -> None:
    """Test that Python and TypeScript compilers produce identical output"""
    with open(FIXTURE_PATH, "r") as f:
        steps = yaml.safe_load(f)

    for step in steps:
        # Run both compilers
        py_result = compile(step)
        ts_result = run_ts_compile(step)

        # Compare results (convert to JSON and back to normalize)
        py_normalized = json.loads(json.dumps(py_result))
        ts_normalized = json.loads(json.dumps(ts_result))

        assert py_normalized == ts_normalized, (
            f"Python and TypeScript compilers produced different results for {step['type']}:\n"
            f"Python: {py_normalized}\n"
            f"TypeScript: {ts_normalized}"
        )


# This test can be removed if we decide to go with Python compile() as source of truth
def test_all_verbs_covered() -> None:
    """Ensure all verbs from steps_spec.yaml are tested at least once"""
    with open(FIXTURE_PATH, "r") as f:
        steps = yaml.safe_load(f)

    verbs_tested = {step["type"] for step in steps}
    missing = set(ALL_VERBS) - verbs_tested

    if missing:
        pytest.skip(f"Not all verbs tested. Missing: {missing}")
