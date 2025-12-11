#!/usr/bin/env python3
"""Test Redis auth context caching functionality."""

import asyncio
import json
from datetime import datetime

from backend.app.features.runs.service import (
    _get_auth_context_from_redis,
    _save_auth_context_to_redis,
)
from backend.app.redis_client import get_redis


async def test_redis_auth_cache():
    """Test Redis auth context caching."""
    print("Testing Redis auth context caching...")

    # Test data
    org_id = 999
    auth_module_slug = "test-auth-module"
    environment_name = "test"

    test_context = {
        "cookies": [
            {
                "name": "session",
                "value": "test-session-123",
                "domain": ".example.com",
                "path": "/",
                "httpOnly": True,
                "secure": True,
            }
        ],
        "localStorage": {
            "auth_token": "test-token-456",
            "user_id": "user-789",
        },
        "sessionStorage": {
            "temp_data": "temp-value",
        },
        "savedAt": datetime.utcnow().isoformat(),
    }

    # Test 1: Save to Redis
    print("\n1. Testing save to Redis...")
    saved = await _save_auth_context_to_redis(
        org_id=org_id,
        auth_module_slug=auth_module_slug,
        environment_name=environment_name,
        context_data=test_context,
    )

    if saved:
        print("   ✓ Successfully saved auth context to Redis")
    else:
        print("   ✗ Failed to save auth context to Redis")
        return

    # Test 2: Retrieve from Redis
    print("\n2. Testing retrieval from Redis...")
    retrieved = await _get_auth_context_from_redis(
        org_id=org_id,
        auth_module_slug=auth_module_slug,
        environment_name=environment_name,
    )

    if retrieved:
        print("   ✓ Successfully retrieved auth context from Redis")
        print("retrieved successfully")
        print(retrieved)

        # Verify data integrity
        if retrieved.get("cookies") == test_context["cookies"]:
            print("   ✓ Cookies match")
        else:
            print("   ✗ Cookies don't match")

        if retrieved.get("localStorage") == test_context["localStorage"]:
            print("   ✓ localStorage matches")
        else:
            print("   ✗ localStorage doesn't match")

        if retrieved.get("sessionStorage") == test_context["sessionStorage"]:
            print("   ✓ sessionStorage matches")
        else:
            print("   ✗ sessionStorage doesn't match")
    else:
        print("   ✗ Failed to retrieve auth context from Redis")

    # Test 3: Check key in Redis directly
    print("\n3. Checking Redis key directly...")
    redis_client = await get_redis()
    key = f"auth_context:{org_id}:{auth_module_slug}:{environment_name}"

    raw_data = await redis_client.get(key)
    if raw_data:
        print(f"   ✓ Key exists: {key}")

        # Check TTL
        ttl = await redis_client.ttl(key)
        print(f"   ✓ TTL: {ttl} seconds ({ttl/3600:.1f} hours)")

        # Parse and display metadata
        cache_data = json.loads(raw_data)
        metadata = cache_data.get("metadata", {})
        print(f"   ✓ Created at: {metadata.get('created_at')}")
        print(f"   ✓ Expires at: {metadata.get('expires_at')}")
    else:
        print(f"   ✗ Key not found: {key}")

    # Cleanup
    print("\n4. Cleaning up test data...")
    await redis_client.delete(key)
    print("   ✓ Test key deleted")

    print("\n✅ All tests completed!")


if __name__ == "__main__":
    asyncio.run(test_redis_auth_cache())
