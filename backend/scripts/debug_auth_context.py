#!/usr/bin/env python3
"""
Debug script for auth context reuse functionality.
Run this script to check the status of auth contexts in the database.

Usage:
    python debug_auth_context.py --org-id=1 --test-id=123
"""

import argparse
import json
import sys
from datetime import datetime, timedelta
from pathlib import Path

# Add the backend directory to the path
sys.path.insert(0, str(Path(__file__).parent.parent))

from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.features.runs.models import Run, RunStatus  # noqa: E402
from app.features.tests.models import TestCase, TestVersion  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Debug auth context reuse")
    parser.add_argument("--org-id", type=int, required=True, help="Organization ID")
    parser.add_argument("--test-id", type=int, help="Test ID to check")
    parser.add_argument("--auth-module-id", type=int, help="Auth module ID to check")
    parser.add_argument(
        "--max-age", type=int, default=24, help="Max age in hours (default: 24)"
    )
    args = parser.parse_args()

    # Create database connection
    engine = create_engine(settings.DATABASE_URL)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = SessionLocal()

    try:
        print("\n=== Auth Context Debug Tool ===")
        print(f"Organization ID: {args.org_id}")
        print(f"Max age: {args.max_age} hours")
        print()

        # If test ID provided, check its auth module
        if args.test_id:
            test = (
                db.query(TestCase)
                .filter(
                    TestCase.id == args.test_id, TestCase.organization_id == args.org_id
                )
                .first()
            )

            if not test:
                print(f"❌ Test {args.test_id} not found in org {args.org_id}")
                return

            print(f"Test: {test.name} (ID: {test.id})")

            if test.auth_module_id:
                auth_module = (
                    db.query(TestCase)
                    .filter(TestCase.id == test.auth_module_id)
                    .first()
                )
                print(
                    f"Auth Module: {auth_module.name if auth_module else 'Not found'} (ID: {test.auth_module_id})"
                )
                args.auth_module_id = test.auth_module_id
            else:
                print("❌ Test has no auth module configured")
                return
            print()

        # Check runs with browser context
        cutoff_time = datetime.utcnow() - timedelta(hours=args.max_age)

        # Total runs with context for org
        total_runs_with_context = (
            db.query(Run)
            .filter(
                Run.organization_id == args.org_id,
                Run.browser_context.isnot(None),
                Run.status == RunStatus.completed,
            )
            .count()
        )
        print(f"Total runs with saved context in org: {total_runs_with_context}")

        if args.auth_module_id:
            # Check runs for specific auth module
            auth_module = (
                db.query(TestCase).filter(TestCase.id == args.auth_module_id).first()
            )

            if auth_module:
                print(
                    f"\n--- Auth Module: {auth_module.name} (ID: {auth_module.id}) ---"
                )

                # All completed runs of auth module
                total_auth_runs = (
                    db.query(Run)
                    .join(TestVersion)
                    .filter(
                        TestVersion.test_id == args.auth_module_id,
                        Run.organization_id == args.org_id,
                        Run.status == RunStatus.completed,
                    )
                    .count()
                )
                print(f"Total completed runs: {total_auth_runs}")

                # Runs with saved context
                auth_runs_with_context = (
                    db.query(Run)
                    .join(TestVersion)
                    .filter(
                        TestVersion.test_id == args.auth_module_id,
                        Run.organization_id == args.org_id,
                        Run.status == RunStatus.completed,
                        Run.browser_context.isnot(None),
                        Run.context_saved_at.isnot(None),
                    )
                    .count()
                )
                print(f"Runs with saved context: {auth_runs_with_context}")

                # Recent runs within time window
                recent_auth_runs = (
                    db.query(Run)
                    .join(TestVersion)
                    .filter(
                        TestVersion.test_id == args.auth_module_id,
                        Run.organization_id == args.org_id,
                        Run.status == RunStatus.completed,
                        Run.browser_context.isnot(None),
                        Run.context_saved_at.isnot(None),
                        Run.context_saved_at > cutoff_time,
                    )
                    .order_by(Run.context_saved_at.desc())
                    .all()
                )

                print(f"Recent runs (within {args.max_age}h): {len(recent_auth_runs)}")

                if recent_auth_runs:
                    print("\nMost recent auth contexts:")
                    for i, run in enumerate(recent_auth_runs[:5]):
                        age = datetime.utcnow() - run.context_saved_at
                        age_str = (
                            f"{int(age.total_seconds() / 60)} minutes"
                            if age.total_seconds() < 3600
                            else f"{int(age.total_seconds() / 3600)} hours"
                        )
                        context_size = (
                            len(run.browser_context) if run.browser_context else 0
                        )
                        print(
                            f"  {i+1}. Run {run.id} - {age_str} ago - {context_size} bytes"
                        )
                        print(f"     Saved at: {run.context_saved_at}")

                        # Parse context to show details
                        if run.browser_context:
                            try:
                                context = json.loads(str(run.browser_context))
                                cookies = len(context.get("cookies", []))
                                local_storage = len(context.get("localStorage", {}))
                                session_storage = len(context.get("sessionStorage", {}))
                                print(
                                    f"     Content: {cookies} cookies, {local_storage} localStorage, {session_storage} sessionStorage"
                                )
                            except Exception:
                                print("     Content: Failed to parse")
                else:
                    print("\n❌ No recent auth contexts found!")

                    # Check for expired contexts
                    expired_runs = (
                        db.query(Run)
                        .join(TestVersion)
                        .filter(
                            TestVersion.test_id == args.auth_module_id,
                            Run.organization_id == args.org_id,
                            Run.status == RunStatus.completed,
                            Run.browser_context.isnot(None),
                            Run.context_saved_at <= cutoff_time,
                        )
                        .count()
                    )

                    if expired_runs > 0:
                        print(
                            f"   Found {expired_runs} expired auth contexts (older than {args.max_age}h)"
                        )

                        # Show the most recent expired one
                        most_recent_expired = (
                            db.query(Run)
                            .join(TestVersion)
                            .filter(
                                TestVersion.test_id == args.auth_module_id,
                                Run.organization_id == args.org_id,
                                Run.status == RunStatus.completed,
                                Run.browser_context.isnot(None),
                                Run.context_saved_at <= cutoff_time,
                            )
                            .order_by(Run.context_saved_at.desc())
                            .first()
                        )

                        if most_recent_expired:
                            age = (
                                datetime.utcnow() - most_recent_expired.context_saved_at
                            )
                            print(
                                f"   Most recent expired: {int(age.total_seconds() / 3600)} hours ago"
                            )

        # General statistics
        print("\n--- General Statistics ---")

        # Recent runs across all tests
        recent_all_runs = (
            db.query(Run)
            .filter(
                Run.organization_id == args.org_id,
                Run.status == RunStatus.completed,
                Run.browser_context.isnot(None),
                Run.context_saved_at > cutoff_time,
            )
            .count()
        )

        print(f"Total runs with context in last {args.max_age}h: {recent_all_runs}")

        # Show tests that have saved contexts
        print("\nTests with saved auth contexts:")
        test_runs = (
            db.query(TestCase.id, TestCase.name, Run.context_saved_at)
            .join(TestVersion, TestCase.id == TestVersion.test_id)
            .join(Run, TestVersion.id == Run.test_version_id)
            .filter(
                Run.organization_id == args.org_id,
                Run.status == RunStatus.completed,
                Run.browser_context.isnot(None),
                Run.context_saved_at > cutoff_time,
                TestCase.is_auth_module is True,
            )
            .order_by(Run.context_saved_at.desc())
            .limit(10)
            .all()
        )

        if test_runs:
            seen_tests = set()
            for test_id, test_name, saved_at in test_runs:
                if test_id not in seen_tests:
                    age = datetime.utcnow() - saved_at
                    age_str = (
                        f"{int(age.total_seconds() / 60)} minutes"
                        if age.total_seconds() < 3600
                        else f"{int(age.total_seconds() / 3600)} hours"
                    )
                    print(f"  - {test_name} (ID: {test_id}) - {age_str} ago")
                    seen_tests.add(test_id)
        else:
            print("  None found")

    finally:
        db.close()
        print("\n✅ Debug complete\n")


if __name__ == "__main__":
    main()
