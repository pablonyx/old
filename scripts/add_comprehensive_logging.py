#!/usr/bin/env python3
"""Add comprehensive logging to all warm pool operations."""

import re


def add_logging_to_srem_operations(file_path):
    """Add logging before every srem operation on warm pool."""

    with open(file_path, "r") as f:
        content = f.read()

    # Pattern to find srem operations on warm pool
    patterns = [
        (
            r'(\s+)(await cast\(Any, redis_client\.srem\("warm_pool:in_use", ([^)]+)\)\))',
            r'\1logger.info(f"DEBUG_RUNNER: [SREM_INUSE] location={__name__}:{sys._getframe().f_lineno} session_var=\2 worker_id={os.getpid()}")\n\1\2',
        ),
        (
            r"(\s+)(await cast\(Any, redis_client\.srem\(WARM_INUSE_KEY, ([^)]+)\)\))",
            r'\1logger.info(f"DEBUG_RUNNER: [SREM_INUSE] location={__name__}:{sys._getframe().f_lineno} session_var=\3 worker_id={os.getpid()}")\n\1\2',
        ),
        (
            r'(\s+)(removed = await cast\(Any, redis_client\.srem\("warm_pool:in_use", ([^)]+)\)\))',
            r'\1logger.info(f"DEBUG_RUNNER: [SREM_INUSE_BEFORE] location={__name__}:{sys._getframe().f_lineno} session_var=\3 worker_id={os.getpid()}")\n\1\2',
        ),
        (
            r"(\s+)(redis_client\.srem\(WARM_INUSE_KEY,)",
            r'\1logger.info(f"DEBUG_RUNNER: [SREM_INUSE] location={__name__}:{sys._getframe().f_lineno} worker_id={os.getpid()}")\n\1\2',
        ),
    ]

    for pattern, replacement in patterns:
        content = re.sub(pattern, replacement, content)

    # Show what would be changed
    print("Proposed changes:")
    print("-" * 80)

    # Find all srem operations
    srem_lines = []
    for i, line in enumerate(content.split("\n")):
        if "srem" in line and ("warm_pool:in_use" in line or "WARM_INUSE_KEY" in line):
            srem_lines.append((i + 1, line.strip()))

    print(f"Found {len(srem_lines)} srem operations on warm pool:")
    for line_no, line in srem_lines:
        print(f"  Line {line_no}: {line[:80]}...")
        # Check if there's a DEBUG_RUNNER log within 5 lines before
        lines = content.split("\n")
        has_log = False
        for j in range(max(0, line_no - 6), line_no - 1):
            if "DEBUG_RUNNER" in lines[j]:
                has_log = True
                break
        if not has_log:
            print("    ⚠️  NO LOGGING before this removal!")
        else:
            print("    ✓ Has logging")

    return content


if __name__ == "__main__":
    print("This script shows where we need to add logging.")
    print("Run it to see all unlogged srem operations:")
    print()
    print("python scripts/add_comprehensive_logging.py")

    file_path = "backend/app/features/worker/service.py"
    add_logging_to_srem_operations(file_path)
