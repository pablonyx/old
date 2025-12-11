#!/usr/bin/env python3
"""Fix all await _get_redis_client().method() patterns in worker service."""

import re

# Read the file
with open("/Users/pablo/platform/backend/app/features/worker/service.py", "r") as f:
    content = f.read()

# First, let's add a helper function after the _get_redis_client definition
helper_function = '''

# Helper to get Redis client (for backward compatibility)
async def _redis():
    """Get Redis client - shorter alias."""
    return await _get_redis_client()
'''

# Find where to insert the helper (after _get_redis_client definition)
insert_pos = content.find("async def _get_redis_client()")
if insert_pos != -1:
    # Find the end of the function
    lines = content[insert_pos:].split("\n")
    indent_level = len(lines[0]) - len(lines[0].lstrip())
    func_end = 0
    for i, line in enumerate(lines[1:], 1):
        if line.strip() and not line.startswith(" " * (indent_level + 4)):
            func_end = i
            break

    # Calculate actual position
    actual_end = insert_pos + len("\n".join(lines[:func_end]))

    # Insert helper function
    content = content[:actual_end] + helper_function + content[actual_end:]

# Now replace all patterns
# Pattern: await _get_redis_client().method(
content = re.sub(r"await _get_redis_client\(\)\.", "await (await _redis()).", content)

# Write back
with open("/Users/pablo/platform/backend/app/features/worker/service.py", "w") as f:
    f.write(content)

print("Fixed all Redis patterns in worker service!")
print(
    "The pattern 'await _get_redis_client().method()' has been replaced with 'await (await _redis()).method()'"
)
