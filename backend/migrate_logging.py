#!/usr/bin/env python3
"""
Automated logging migration script.
This script helps migrate from old logging patterns to the new structured logging system.
"""

import re
from pathlib import Path
from typing import List

# Define migration patterns
IMPORT_PATTERNS = [
    # Pattern 1: Replace "import logging" with new import
    (
        r"^import logging$",
        "from backend.app.core.logging_config import LogCategory, get_logger",
    ),
    # Pattern 2: Replace "from backend.app.utils.logger import get_logger"
    (
        r"^from backend\.app\.utils\.logger import get_logger$",
        "from backend.app.core.logging_config import LogCategory, get_logger",
    ),
    # Pattern 3: Replace "from backend.app.utils.logger import AppLogger"
    (
        r"^from backend\.app\.utils\.logger import AppLogger$",
        "from backend.app.core.logging_config import LogCategory, get_logger",
    ),
    # Pattern 4: Replace specific function imports from utils.logger
    (
        r"^from backend\.app\.utils\.logger import (info|warning|error|debug|exception).*$",
        "from backend.app.core.logging_config import LogCategory, get_logger",
    ),
    # Pattern 5: Replace category_logger imports
    (
        r"^from backend\.app\.core\.category_logger import log.*$",
        "from backend.app.core.logging_config import LogCategory, get_logger",
    ),
]

# Logger initialization patterns
LOGGER_INIT_PATTERNS = [
    # Pattern 1: Replace "logger = logging.getLogger(__name__)"
    (
        r"^(\s*)logger = logging\.getLogger\(__name__\)$",
        r"\1logger = get_logger(__name__)",
    ),
    # Pattern 2: Replace "logger = logging.getLogger('some.name')"
    (
        r'^(\s*)logger = logging\.getLogger\(["\']([^"\']+)["\']\)$',
        r'\1logger = get_logger("\2")',
    ),
    # Pattern 3: Replace "logger = get_logger()" (old pattern)
    (r"^(\s*)logger = get_logger\(\)$", r"\1logger = get_logger(__name__)"),
    # Pattern 4: Replace "self.logger = AppLogger().logger"
    (
        r"^(\s*)self\.logger = AppLogger\(\)\.logger$",
        r"\1self.logger = get_logger(__name__)",
    ),
]

# Common logging call patterns to update with categories
LOG_CATEGORY_HINTS = {
    "api": ["endpoint", "route", "request", "response", "http"],
    "worker": ["worker", "task", "celery", "queue", "job"],
    "integration": ["email", "slack", "webhook", "external", "api_call"],
    "auth": ["login", "logout", "token", "permission", "auth"],
    "database": ["query", "transaction", "migration", "db"],
    "test_execution": ["run", "test", "step", "execution", "runner"],
    "warm_pool": ["pool", "container", "warm", "ecs"],
}


def detect_category(file_path: str, line_content: str) -> str:
    """Detect the appropriate log category based on file path and content."""
    path_lower = file_path.lower()
    content_lower = line_content.lower()

    # Check file path for hints
    if "worker" in path_lower or "tasks" in path_lower:
        return "LogCategory.WORKER"
    elif "endpoint" in path_lower or "route" in path_lower:
        return "LogCategory.API"
    elif "auth" in path_lower:
        return "LogCategory.AUTH"
    elif "integration" in path_lower or "email" in path_lower or "slack" in path_lower:
        return "LogCategory.INTEGRATION"
    elif "run" in path_lower or "test" in path_lower:
        return "LogCategory.TEST_EXECUTION"

    # Check content for hints
    for category, keywords in LOG_CATEGORY_HINTS.items():
        if any(keyword in content_lower for keyword in keywords):
            return f"LogCategory.{category.upper()}"

    # Default category
    return "LogCategory.GENERAL"


def update_logging_calls(content: str, file_path: str) -> str:
    """Update logging calls to include categories."""
    lines = content.split("\n")
    updated_lines = []

    for line in lines:
        # Skip if already has category
        if "category=" in line:
            updated_lines.append(line)
            continue

        # Match common logging patterns
        log_match = re.match(
            r"^(\s*)(logger|self\.logger)\.(info|warning|error|debug|exception)\((.*)\)$",
            line,
        )
        if log_match:
            indent = log_match.group(1)
            logger_ref = log_match.group(2)
            level = log_match.group(3)
            args = log_match.group(4)

            # Detect appropriate category
            category = detect_category(file_path, line)

            # Simple case: just a string message
            if args.startswith('"') or args.startswith("'"):
                # Insert category parameter
                updated_line = (
                    f"{indent}{logger_ref}.{level}({args}, category={category})"
                )
            else:
                # More complex case - might have f-strings or multiple args
                # For now, just append category
                updated_line = (
                    f"{indent}{logger_ref}.{level}({args}, category={category})"
                )

            updated_lines.append(updated_line)
        else:
            updated_lines.append(line)

    return "\n".join(updated_lines)


def migrate_file(file_path: Path) -> bool:
    """Migrate a single file to the new logging system."""
    try:
        content = file_path.read_text()
        original_content = content

        # Apply import replacements
        for pattern, replacement in IMPORT_PATTERNS:
            content = re.sub(pattern, replacement, content, flags=re.MULTILINE)

        # Apply logger initialization replacements
        for pattern, replacement in LOGGER_INIT_PATTERNS:
            content = re.sub(pattern, replacement, content, flags=re.MULTILINE)

        # Update logging calls to include categories
        content = update_logging_calls(content, str(file_path))

        # Only write if changes were made
        if content != original_content:
            file_path.write_text(content)
            return True
        return False
    except Exception as e:
        print(f"Error processing {file_path}: {e}")
        return False


def find_files_to_migrate(root_dir: Path) -> List[Path]:
    """Find all Python files that might need migration."""
    files_to_migrate = []

    for py_file in root_dir.rglob("*.py"):
        # Skip migration script itself
        if py_file.name == "migrate_logging.py":
            continue

        # Skip __pycache__ directories
        if "__pycache__" in str(py_file):
            continue

        # Skip test files for now (can be migrated separately)
        if "test_" in py_file.name or "_test.py" in py_file.name:
            continue

        try:
            content = py_file.read_text()
            # Check if file needs migration
            if any(
                pattern in content
                for pattern in [
                    "import logging",
                    "from backend.app.utils.logger",
                    "from backend.app.core.category_logger",
                    "AppLogger",
                    "logging.getLogger",
                ]
            ):
                files_to_migrate.append(py_file)
        except Exception:
            pass

    return files_to_migrate


def main():
    """Main migration function."""
    backend_dir = Path("/Users/pablo/platform/backend")

    print("🔍 Scanning for files to migrate...")
    files = find_files_to_migrate(backend_dir)

    print(f"📁 Found {len(files)} files that need migration")

    # Show sample of files
    print("\nFiles to migrate:")
    for f in files[:10]:
        print(f"  - {f.relative_to(backend_dir)}")
    if len(files) > 10:
        print(f"  ... and {len(files) - 10} more")

    # Ask for confirmation
    response = input("\n🚀 Proceed with migration? (yes/no): ")
    if response.lower() != "yes":
        print("❌ Migration cancelled")
        return

    # Perform migration
    print("\n📝 Migrating files...")
    migrated_count = 0
    for file_path in files:
        if migrate_file(file_path):
            migrated_count += 1
            print(f"  ✅ {file_path.relative_to(backend_dir)}")
        else:
            print(f"  ⏭️  {file_path.relative_to(backend_dir)} (no changes needed)")

    print(f"\n✨ Migration complete! Updated {migrated_count} files")
    print("\n📋 Next steps:")
    print("1. Review the changes with: git diff")
    print("2. Run tests to ensure everything works")
    print("3. Manually review complex logging patterns")
    print("4. Update any remaining logging calls to use structured format")


if __name__ == "__main__":
    main()
