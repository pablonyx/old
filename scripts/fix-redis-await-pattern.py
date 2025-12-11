#!/usr/bin/env python3
"""
Fix the pattern: await _get_redis_client().method()
To: redis = await _get_redis_client(); await redis.method()
"""

import re
import sys


def fix_redis_pattern(content):
    """Fix Redis await patterns in the content."""
    # Pattern to match: await _get_redis_client().method(...)
    pattern = r"(\s*)await _get_redis_client\(\)\.(\w+)\("

    lines = content.split("\n")
    fixed_lines = []
    i = 0

    while i < len(lines):
        line = lines[i]
        match = re.search(pattern, line)

        if match:
            indent = match.group(1)
            method = match.group(2)

            # Check if this is part of a multi-line statement
            # Count opening and closing parentheses
            paren_count = line.count("(") - line.count(")")
            statement_lines = [line]
            j = i + 1

            while paren_count > 0 and j < len(lines):
                statement_lines.append(lines[j])
                paren_count += lines[j].count("(") - lines[j].count(")")
                j += 1

            # Reconstruct the statement
            full_statement = "\n".join(statement_lines)

            # Replace the pattern
            new_statement = full_statement.replace(
                f"await _get_redis_client().{method}(", f"redis.{method}("
            )

            # Add the redis assignment before the statement
            fixed_lines.append(f"{indent}redis = await _get_redis_client()")
            fixed_lines.append(f"{indent}await {new_statement.strip()}")

            # Skip the lines we just processed
            i = j
        else:
            fixed_lines.append(line)
            i += 1

    return "\n".join(fixed_lines)


def main():
    if len(sys.argv) != 2:
        print("Usage: python fix-redis-await-pattern.py <filename>")
        sys.exit(1)

    filename = sys.argv[1]

    with open(filename, "r") as f:
        content = f.read()

    fixed_content = fix_redis_pattern(content)

    with open(filename, "w") as f:
        f.write(fixed_content)

    print(f"Fixed {filename}")


if __name__ == "__main__":
    main()
