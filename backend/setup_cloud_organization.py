#!/usr/bin/env python3
"""
Set up a new organization in cloud PostgreSQL for pablo@keystone.com
"""

import json
import sys
from datetime import datetime
from typing import Tuple

from sqlalchemy import create_engine, text


def create_organization_and_user(
    database_url: str, user_email: str = "pablo@keystone.com"
) -> Tuple[int, int]:
    """Create a new organization and user in the cloud database."""
    engine = create_engine(database_url)

    with engine.begin() as conn:
        # Check if user exists
        result = conn.execute(
            text(
                """
            SELECT id, name FROM users WHERE email = :email
        """
            ),
            {"email": user_email},
        )
        user = result.fetchone()

        if user:
            user_id = user.id
            user_name = (
                f"{user.first_name or ''} {user.last_name or ''}".strip() or user.email
            )
            print(f"User already exists: {user_name} (ID: {user_id})")
        else:
            # Create user
            result = conn.execute(
                text(
                    """
                INSERT INTO users (email, name, auth_provider, auth_provider_id, created_at, updated_at, is_active)
                VALUES (:email, :name, :auth_provider, :auth_provider_id, NOW(), NOW(), true)
                RETURNING id
            """
                ),
                {
                    "email": user_email,
                    "name": "Pablo",
                    "auth_provider": "email",
                    "auth_provider_id": user_email,
                },
            )
            row = result.fetchone()
            if row is None:
                raise Exception("Failed to create user")
            user_id = row.id
            print(f"Created new user: Pablo (ID: {user_id})")

        # Create organization with unique slug
        org_slug = f"pablo-test-org-{datetime.now().strftime('%Y%m%d%H%M%S')}"
        result = conn.execute(
            text(
                """
            INSERT INTO organizations (name, slug, created_at, updated_at, is_active, settings)
            VALUES (:name, :slug, NOW(), NOW(), true, :settings)
            RETURNING id
        """
            ),
            {
                "name": "Pablo Test Organization",
                "slug": org_slug,
                "settings": json.dumps({}),
            },
        )
        row = result.fetchone()
        if row is None:
            raise Exception("Failed to create organization")
        org_id = row.id
        print(f"Created new organization: Pablo Test Organization (ID: {org_id})")

        # Create membership
        conn.execute(
            text(
                """
            INSERT INTO memberships (user_id, organization_id, role, created_at, updated_at, is_active)
            VALUES (:user_id, :org_id, 'admin', NOW(), NOW(), true)
        """
            ),
            {"user_id": user_id, "org_id": org_id},
        )
        print(f"Created admin membership for user {user_id} in organization {org_id}")

        # Create default base URLs for the organization
        default_urls = [
            {"name": "Production", "url": "https://example.com", "is_default": True},
            {
                "name": "Staging",
                "url": "https://staging.example.com",
                "is_default": False,
            },
            {
                "name": "Development",
                "url": "https://dev.example.com",
                "is_default": False,
            },
        ]

        for url_data in default_urls:
            conn.execute(
                text(
                    """
                INSERT INTO base_urls (organization_id, name, url, is_default, created_at, updated_at)
                VALUES (:org_id, :name, :url, :is_default, NOW(), NOW())
            """
                ),
                {
                    "org_id": org_id,
                    "name": url_data["name"],
                    "url": url_data["url"],
                    "is_default": url_data["is_default"],
                },
            )
        print(f"Created {len(default_urls)} default base URLs")

        print("\n" + "=" * 50)
        print("IMPORTANT: Save these IDs for the import process:")
        print(f"User ID: {user_id}")
        print(f"Organization ID: {org_id}")
        print("=" * 50)

        return user_id, org_id


def main() -> None:
    if len(sys.argv) < 2:
        print(
            "Usage: python setup_cloud_organization.py <cloud_database_url> [user_email]"
        )
        print(
            "Example: python setup_cloud_organization.py postgresql://user:pass@host:5432/db pablo@keystone.com"
        )
        sys.exit(1)

    database_url = sys.argv[1]
    user_email = sys.argv[2] if len(sys.argv) > 2 else "pablo@keystone.com"

    try:
        user_id, org_id = create_organization_and_user(database_url, user_email)

        # Show import command
        print("\nTo import the suite data, run:")
        print(
            f"python import_suite_data.py suite_2_export.json '{database_url}' {org_id} {user_id}"
        )

    except Exception as e:
        print(f"Error: {e}")
        sys.exit(1)


if __name__ == "__main__":
    main()
