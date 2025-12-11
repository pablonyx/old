#!/usr/bin/env python3
"""
Migrate existing auth contexts from database to Redis cache.

This script finds all runs with saved browser contexts that were from auth modules
and migrates them to the Redis cache for faster access.
"""

import asyncio
import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, create_engine
from sqlalchemy.orm import sessionmaker

from backend.app.core.config import settings
from backend.app.features.runs.models import Run, RunStatus
from backend.app.features.runs.service import _save_auth_context_to_redis
from backend.app.features.tests.models import TestCase, TestVersion

# Create database connection
engine = create_engine(settings.DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


async def migrate_auth_contexts():
    """Migrate auth contexts from database to Redis."""
    db = SessionLocal()

    try:
        print("Starting auth context migration to Redis...")

        # Find all runs with saved browser contexts from the last 30 days
        cutoff_date = datetime.now(timezone.utc) - timedelta(days=30)

        runs_with_context = (
            db.query(Run)
            .join(TestVersion)
            .join(TestCase)
            .filter(
                and_(
                    Run.browser_context.isnot(None),
                    Run.context_saved_at.isnot(None),
                    Run.context_saved_at > cutoff_date,
                    Run.status == RunStatus.completed,
                    TestCase.is_auth_module == True,  # noqa: E712
                )
            )
            .all()
        )

        print(f"Found {len(runs_with_context)} runs with auth contexts to migrate")

        migrated = 0
        failed = 0

        for run in runs_with_context:
            try:
                # Parse the context data
                context_data = json.loads(run.browser_context)

                # Get auth module details
                auth_module = run.test_version.test_case

                # Get environment name
                environment_name = "default"
                if run.environment_id and run.environment:
                    environment_name = run.environment.name

                # Calculate remaining TTL based on when it was saved
                age_hours = (
                    datetime.now(timezone.utc) - run.context_saved_at
                ).total_seconds() / 3600
                remaining_hours = max(0, settings.AUTH_CONTEXT_TTL_HOURS - age_hours)

                if remaining_hours <= 0:
                    print(
                        f"  Skipping expired context for {auth_module.slug} (saved {age_hours:.1f} hours ago)"
                    )
                    continue

                # Save to Redis
                saved = await _save_auth_context_to_redis(
                    org_id=run.organization_id,
                    auth_module_slug=auth_module.slug,
                    environment_name=environment_name,
                    context_data=context_data,
                )

                if saved:
                    migrated += 1
                    print(
                        f"  ✓ Migrated context for {auth_module.slug} (env: {environment_name}, TTL: {remaining_hours:.1f}h)"
                    )
                else:
                    failed += 1
                    print(f"  ✗ Failed to migrate context for {auth_module.slug}")

            except Exception as e:
                failed += 1
                print(f"  ✗ Error migrating run {run.id}: {e}")

        print(f"\nMigration complete: {migrated} migrated, {failed} failed")

    finally:
        db.close()


if __name__ == "__main__":
    asyncio.run(migrate_auth_contexts())
