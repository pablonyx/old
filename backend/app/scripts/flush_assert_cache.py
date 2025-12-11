#!/usr/bin/env python3
"""
One-time script to flush the assertion cache after the format change.
This ensures no old cached responses with confidence fields are returned.
"""

import os
import sys

# Add the parent directory to the path so we can import the redis client
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

try:
    from backend.app.db.redis import sync_redis_client

    # Count keys before flushing
    keys = sync_redis_client.keys("ai:assert:*")
    count = len(keys)

    if count > 0:
        # Flush all assertion cache keys
        for key in keys:
            sync_redis_client.delete(key)
    else:
        pass

except Exception:
    sys.exit(1)

sys.exit(0)
