#!/usr/bin/env python3
"""Fix queue name inconsistencies across the codebase."""

import os
import re

# Files that should use underscores (Python convention)
PYTHON_FILES = [
    "backend/app/tasks/__init__.py",
    "backend/app/tasks/suite_orchestrator.py",
    "backend/app/tasks/scheduler.py",
    "backend/app/features/suites/endpoints.py",
    "scripts/push-queue-metrics.py",
]

# Files that should keep hyphens (URLs, service names)
KEEP_HYPHEN_PATTERNS = [
    r"/results/suite-runs/",  # Frontend URLs
    r"celery-suite-runs-worker",  # ECS service names
    r"suite-runs/celery-worker",  # Log stream prefixes
]


def should_replace(line, file_path):
    """Determine if suite-runs should be replaced with suite_runs."""
    # Keep hyphens in certain contexts
    for pattern in KEEP_HYPHEN_PATTERNS:
        if re.search(pattern, line):
            return False

    # Replace in Python queue definitions
    if file_path.endswith(".py"):
        if "queue=" in line or "routing_key" in line or "-Q" in line:
            return True

    return False


def fix_file(file_path):
    """Fix queue names in a single file."""
    if not os.path.exists(file_path):
        print(f"Skipping {file_path} - not found")
        return

    with open(file_path, "r") as f:
        content = f.read()

    lines = content.split("\n")
    modified = False

    for i, line in enumerate(lines):
        if "suite-runs" in line and should_replace(line, file_path):
            new_line = line.replace("suite-runs", "suite_runs")
            if new_line != line:
                lines[i] = new_line
                modified = True
                print(f"  Fixed: {line.strip()} -> {new_line.strip()}")

    if modified:
        with open(file_path, "w") as f:
            f.write("\n".join(lines))
        print(f"✅ Updated {file_path}")


if __name__ == "__main__":
    print("Fixing queue name inconsistencies...")
    for file_path in PYTHON_FILES:
        fix_file(file_path)
    print("\nDone! Review changes and test before committing.")
