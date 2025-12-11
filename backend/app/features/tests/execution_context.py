"""Test execution context for determining which URL to use."""

import subprocess
from typing import Optional

from backend.app.features.tests.models import TestCase


class TestExecutionContext:
    """Determines which base URL to use based on execution context."""

    def __init__(
        self,
        test: TestCase,
        environment: str = "production",
        git_branch: Optional[str] = None,
    ):
        self.test = test
        self.environment = environment
        self.git_branch = git_branch or self._detect_git_branch()

    def get_base_url(self) -> str:
        """Determine which base URL to use based on context."""
        # Use the target base URL through suite relationship
        if self.test.suite and self.test.suite.base_url:
            return str(self.test.suite.base_url.url)

        # Last resort fallback
        return "http://localhost:3000"

    def _detect_git_branch(self) -> str:
        """Detect current git branch if running locally."""
        try:
            result = subprocess.run(
                ["git", "rev-parse", "--abbrev-ref", "HEAD"],
                capture_output=True,
                text=True,
                timeout=5,
            )
            if result.returncode == 0:
                return result.stdout.strip()
        except Exception:
            pass

        return "main"

    def should_use_dev_override(self) -> bool:
        """Check if dev override URL should be used."""
        # This is now handled in the frontend via session storage
        return False
