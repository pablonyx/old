#!/usr/bin/env python3
"""
Debug script to check what auth context is saved in Redis
"""

import asyncio
import json
import os
import sys

# Add parent directory to path
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import redis.asyncio as redis  # noqa: E402

from backend.app.core.config import settings  # noqa: E402
from backend.app.core.crypto import CryptoService  # noqa: E402


async def check_auth_context():
    """Check auth context saved in Redis"""

    # Connect to Redis
    redis_client = redis.from_url(settings.REDIS_URL, decode_responses=True)

    # The key format based on the logs
    key = "auth_context:2:auth-module:default"

    print(f"Checking Redis key: {key}")
    print(f"Redis URL: {settings.REDIS_URL}")
    print("-" * 80)

    try:
        # Get the data
        data = await redis_client.get(key)

        if not data:
            print(f"No data found for key: {key}")
            # Try to list all auth_context keys
            print("\nSearching for all auth_context keys...")
            keys = await redis_client.keys("auth_context:*")
            if keys:
                print(f"Found {len(keys)} auth_context keys:")
                for k in keys[:10]:  # Show first 10
                    print(f"  - {k}")
            else:
                print("No auth_context keys found in Redis")
            return

        # Parse the JSON data
        cache_data = json.loads(data)

        print("Raw Redis data structure:")
        print(
            json.dumps({k: type(v).__name__ for k, v in cache_data.items()}, indent=2)
        )

        # Show metadata
        if "metadata" in cache_data:
            print("\nMetadata:")
            print(json.dumps(cache_data["metadata"], indent=2))

        # Decrypt the context
        if "encrypted_context" in cache_data:
            print("\nDecrypting context...")
            # Get the encryption key - same logic as _get_crypto_service
            encryption_key = settings.AUTH_CONTEXT_ENCRYPTION_KEY
            if encryption_key:
                crypto = CryptoService(encryption_key)
            else:
                # Use default crypto service (uses JWT_SECRET)
                crypto = CryptoService()

            try:
                decrypted = crypto.decrypt_dict(cache_data["encrypted_context"])
            except Exception as decrypt_error:
                print(f"Failed to decrypt with crypto service: {decrypt_error}")
                # Try without encryption as fallback
                if isinstance(cache_data["encrypted_context"], str):
                    try:
                        decrypted = json.loads(cache_data["encrypted_context"])
                    except json.JSONDecodeError:
                        raise decrypt_error
                else:
                    decrypted = cache_data["encrypted_context"]

            print("\nDecrypted context structure:")

            # Show structure without sensitive data
            def show_structure(obj, prefix=""):
                if isinstance(obj, dict):
                    for k, v in obj.items():
                        if isinstance(v, (dict, list)):
                            print(f"{prefix}{k}: {type(v).__name__} ({len(v)} items)")
                            show_structure(v, prefix + "  ")
                        else:
                            # Mask sensitive values
                            if k in ["value", "token", "password", "secret"]:
                                print(f"{prefix}{k}: [REDACTED]")
                            else:
                                print(
                                    f"{prefix}{k}: {type(v).__name__} = {repr(v)[:100]}"
                                )
                elif isinstance(obj, list) and obj:
                    print(f"{prefix}[0]: {type(obj[0]).__name__}")
                    if isinstance(obj[0], dict):
                        show_structure(obj[0], prefix + "  ")

            show_structure(decrypted)

            # Show specific important fields
            print("\nKey information:")
            if "cookies" in decrypted:
                print(f"  - Cookies: {len(decrypted['cookies'])} cookies")
                for cookie in decrypted["cookies"][:3]:  # Show first 3
                    print(
                        f"    - {cookie.get('name', 'unknown')}: domain={cookie.get('domain', 'unknown')}"
                    )

            if "localStorage" in decrypted:
                print(f"  - LocalStorage: {len(decrypted['localStorage'])} items")
                for key in list(decrypted["localStorage"].keys())[:3]:  # Show first 3
                    print(f"    - {key}")

            if "sessionStorage" in decrypted:
                print(f"  - SessionStorage: {len(decrypted['sessionStorage'])} items")
                for key in list(decrypted["sessionStorage"].keys())[:3]:  # Show first 3
                    print(f"    - {key}")

            if "savedAt" in decrypted:
                print(f"  - Saved at: {decrypted['savedAt']}")

    except Exception as e:
        print(f"Error: {e}")
        import traceback

        traceback.print_exc()

    finally:
        await redis_client.close()


if __name__ == "__main__":
    asyncio.run(check_auth_context())
