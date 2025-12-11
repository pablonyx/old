#!/bin/bash
# Fix all REDIS = get_redis() module-level calls

echo "=== Fixing Redis Async Issues ==="
echo

# List of files that need fixing
FILES=(
    "backend/app/features/worker/endpoints.py"
    "backend/app/features/worker/endpoints_v2.py"
    "backend/app/features/worker/proxy.py"
    "backend/app/features/worker/service_handlers.py"
    "backend/app/features/ai/endpoints.py"
)

cd /Users/pablo/platform

for file in "${FILES[@]}"; do
    echo "Processing $file..."

    # Check if file has the problematic pattern
    if grep -q "^REDIS = get_redis()" "$file"; then
        echo "  Found REDIS = get_redis() pattern, fixing..."

        # Create a temporary file with the fix
        cat > /tmp/redis_fix.py << 'EOF'
import sys

def fix_file(filename):
    with open(filename, 'r') as f:
        lines = f.readlines()

    # Find the line with REDIS = get_redis()
    for i, line in enumerate(lines):
        if line.strip() == "REDIS = get_redis()":
            # Replace with the async pattern
            lines[i] = """# Redis client will be initialized on first use
_redis_client = None

async def _get_redis():
    \"\"\"Get or create Redis client.\"\"\"
    global _redis_client
    if _redis_client is None:
        _redis_client = await get_redis()
    return _redis_client
"""
            break

    # Replace all REDIS. references with (await _get_redis()).
    for i, line in enumerate(lines):
        if 'REDIS.' in line and 'await REDIS' not in line:
            lines[i] = line.replace('REDIS.', '(await _get_redis()).')
        elif 'await REDIS.' in line:
            lines[i] = line.replace('await REDIS.', 'await (await _get_redis()).')

    with open(filename, 'w') as f:
        f.writelines(lines)

if __name__ == "__main__":
    fix_file(sys.argv[1])
EOF

        # Apply the fix
        python3 /tmp/redis_fix.py "$file"
        echo "  Fixed!"
    else
        echo "  No REDIS = get_redis() pattern found, skipping."
    fi
done

echo
echo "All files processed!"
echo
echo "Note: You may need to manually review the changes to ensure:"
echo "1. All REDIS references are properly replaced"
echo "2. Import statements are correctly maintained"
echo "3. The async pattern is properly applied"

# Clean up
rm -f /tmp/redis_fix.py
