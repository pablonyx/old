#!/usr/bin/env python3
"""
Check for undefined variables and other critical errors using mypy.
This script focuses on catching the most dangerous errors that could cause runtime crashes.
"""

import subprocess
import sys
from pathlib import Path

# Critical error codes that indicate undefined variables or similar issues
CRITICAL_ERROR_CODES = {
    "name-defined",  # Name 'x' is not defined
    "used-before-def",  # Variable used before being defined
    "no-redef",  # Redefinition issues
    "import",  # Import errors that could lead to undefined names
    "attr-defined",  # Attribute not defined
    "has-type",  # Cannot determine type (often indicates undefined)
    "misc",  # Miscellaneous errors that might include undefined vars
}

# Additional patterns that indicate critical issues
CRITICAL_PATTERNS = [
    "is not defined",
    "has no attribute",
    "before assignment",
    "cannot import name",
    "No module named",
]


def run_mypy_check() -> int:
    """Run mypy with specific focus on undefined variable errors."""
    backend_dir = Path(__file__).parent.parent

    # Run mypy with specific error codes
    cmd = [
        "mypy",
        ".",
        "--show-error-codes",
        "--no-error-summary",
        "--follow-imports=normal",
        "--namespace-packages",
        "--explicit-package-bases",
    ]

    print("🔍 Checking for undefined variables and critical errors...")
    print(f"Running from: {backend_dir}")

    result = subprocess.run(cmd, cwd=backend_dir, capture_output=True, text=True)

    # Parse output for critical errors
    critical_errors = []
    for line in result.stdout.splitlines():
        # Skip empty lines
        if not line.strip():
            continue

        # Check if line contains any critical error code
        for error_code in CRITICAL_ERROR_CODES:
            if f"[{error_code}]" in line:
                critical_errors.append(line)
                break

        # Also check for critical patterns in the error message
        for pattern in CRITICAL_PATTERNS:
            if pattern in line and line not in critical_errors:
                critical_errors.append(line)
                break

    if critical_errors:
        print("\n❌ CRITICAL ERRORS FOUND:")
        print("-" * 80)
        for error in critical_errors:
            print(error)
        print("-" * 80)
        print(
            f"\nFound {len(critical_errors)} critical error(s) that could cause runtime crashes!"
        )
        return 1
    else:
        print("\n✅ No critical undefined variable errors found!")
        return 0


if __name__ == "__main__":
    sys.exit(run_mypy_check())
