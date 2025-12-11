#!/usr/bin/env python3
"""Generate a secure API key for runner authentication."""

import secrets
import string
import uuid


def generate_api_key():
    """Generate a secure API key."""
    # Method 1: UUID-based (recommended)
    uuid_key = str(uuid.uuid4())

    # Method 2: Random string (alternative)
    alphabet = string.ascii_letters + string.digits
    random_key = "".join(secrets.choice(alphabet) for _ in range(32))

    print("🔐 Runner API Key Generation")
    print("=" * 50)
    print("\nOption 1 - UUID-based (recommended):")
    print(f"RUNNER_API_KEY={uuid_key}")
    print("\nOption 2 - Random string:")
    print(f"RUNNER_API_KEY=sk_runner_{random_key}")
    print("\n" + "=" * 50)
    print("\n📝 Next Steps:")
    print("1. Choose one of the keys above")
    print("2. Add to GitHub Secrets: gh secret set RUNNER_API_KEY")
    print("3. Add to EC2 .env.production file")
    print("4. Add RUNNER_AUTH_ENABLED=true to .env.production")
    print("\n⚠️  Important: Keep this key secure and don't commit it to git!")


if __name__ == "__main__":
    generate_api_key()
