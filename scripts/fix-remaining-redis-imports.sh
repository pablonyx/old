#!/bin/bash
# Fix remaining REDIS imports

echo "=== Fixing Remaining REDIS Imports ==="
cd /Users/pablo/platform

# Find all Python files that still import REDIS
echo "Finding files with REDIS imports..."
grep -r "from.*redis_client.*import.*REDIS\|from.*import.*REDIS" backend --include="*.py" | grep -v "__pycache__" | cut -d: -f1 | sort | uniq

# Replace REDIS imports with get_redis
echo
echo "Replacing REDIS imports..."
find backend -name "*.py" -type f | while read file; do
    if grep -q "from.*redis_client.*import.*REDIS" "$file"; then
        echo "Fixing: $file"
        sed -i '' 's/from.*redis_client.*import.*REDIS.*/from backend.app.redis_client import get_redis/g' "$file"
        sed -i '' 's/from.*import.*REDIS$/from backend.app.redis_client import get_redis/g' "$file"
    fi
done

echo
echo "Done! You may need to manually update the code to use:"
echo "  redis = await get_redis()"
echo "  await redis.command(...)"
echo
echo "Instead of:"
echo "  await REDIS.command(...)"
