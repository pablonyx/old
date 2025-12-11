"""Load test step verbs from spec/steps_spec.yaml."""

from pathlib import Path
from typing import Any, Dict, List

import structlog
import yaml

logger = structlog.get_logger(__name__)


def load_test_step_verbs() -> List[str]:
    """Load all available test step verbs from the spec file."""
    try:
        # Find the spec file relative to the backend directory
        backend_dir = Path(
            __file__
        ).parent.parent.parent  # backend/app/agents -> backend
        spec_path = backend_dir.parent / "spec" / "steps_spec.yaml"

        if not spec_path.exists():
            logger.error(f"Steps spec file not found at {spec_path}")
            # Return default list if file not found
            return [
                "NAVIGATE",
                "CLICK",
                "TYPE",
                "SELECT",
                "WAIT_FOR_URL",
                "ELEMENT_CHECK",
                "AI_ASSERTION",
                "STORE",
                "SCROLL",
                "HOVER",
                "COPY",
                "PASTE",
                "PAGE_CHECK",
                "JS_ASSERT",
                "FILE_UPLOAD",
                "RELOAD",
                "BROWSER_BACK",
                "BROWSER_FORWARD",
                "SCREENSHOT",
            ]

        with open(spec_path, "r") as f:
            spec = yaml.safe_load(f)

        # Extract top-level keys that are step verbs (all uppercase)
        verbs = []
        for key in spec.keys():
            if key.isupper() and key != "VERSION":
                verbs.append(key)

        logger.info(f"Loaded {len(verbs)} test step verbs from spec")
        return sorted(verbs)

    except Exception as e:
        logger.error(f"Failed to load step verbs from spec: {e}")
        # Return default list on error
        return [
            "NAVIGATE",
            "CLICK",
            "TYPE",
            "SELECT",
            "WAIT_FOR_URL",
            "ELEMENT_CHECK",
            "AI_ASSERTION",
            "STORE",
            "SCROLL",
            "HOVER",
            "COPY",
            "PASTE",
            "PAGE_CHECK",
            "JS_ASSERT",
            "FILE_UPLOAD",
            "RELOAD",
            "BROWSER_BACK",
            "BROWSER_FORWARD",
        ]


def get_test_step_metadata(verb: str) -> Dict[str, Any]:
    """Get metadata for a specific test step verb."""
    try:
        backend_dir = Path(__file__).parent.parent.parent
        spec_path = backend_dir.parent / "spec" / "steps_spec.yaml"

        with open(spec_path, "r") as f:
            spec = yaml.safe_load(f)

        if verb in spec:
            return dict(spec[verb].get("meta", {}))

        return {}

    except Exception as e:
        logger.error(f"Failed to load metadata for {verb}: {e}")
        return {}


def get_test_step_fields(verb: str) -> Dict[str, Any]:
    """Get field definitions for a specific test step verb."""
    try:
        backend_dir = Path(__file__).parent.parent.parent
        spec_path = backend_dir.parent / "spec" / "steps_spec.yaml"

        with open(spec_path, "r") as f:
            spec = yaml.safe_load(f)

        if verb in spec:
            return dict(spec[verb].get("fields", {}))

        return {}

    except Exception as e:
        logger.error(f"Failed to load fields for {verb}: {e}")
        return {}
