#!/usr/bin/env python3
"""
Find and classify tests that use localhost URLs.
This helps identify which tests can be migrated to proxy mode.
"""
import asyncio
import json

from sqlalchemy import String, cast, or_, select
from sqlalchemy.orm import joinedload

from backend.app.db.models import BaseUrl, Organization, Suite, TestCase
from backend.app.db.session import async_session


async def find_local_url_tests():
    """Find all tests that use localhost URLs."""

    async with async_session() as db:
        # Find tests with localhost in base_url or steps
        query = (
            select(TestCase, Organization, Suite, BaseUrl)
            .join(Organization)
            .join(Suite, TestCase.suite_id == Suite.id)
            .join(BaseUrl, Suite.base_url_id == BaseUrl.id)
            .options(
                joinedload(TestCase.suite).joinedload(Suite.base_url),
                joinedload(TestCase.file_references),
            )
            .where(
                or_(
                    BaseUrl.url.contains("localhost"),
                    BaseUrl.url.contains("127.0.0.1"),
                    BaseUrl.url.contains("0.0.0.0"),
                    BaseUrl.url.contains(".local"),
                    cast(TestCase.steps, String).contains("localhost"),
                    cast(TestCase.steps, String).contains("127.0.0.1"),
                    cast(TestCase.steps, String).contains("0.0.0.0"),
                    cast(TestCase.steps, String).contains(".local"),
                )
            )
        )

        result = await db.execute(query)
        tests = result.fetchall()

        # Classify tests by complexity
        simple_tests = []
        file_tests = []
        env_tests = []
        complex_tests = []

        for test, org, _suite, base_url in tests:
            test_info = {
                "id": str(test.id),
                "name": test.name,
                "slug": test.slug,
                "org_id": str(test.organization_id),
                "org_name": org.name,
                "base_url": base_url.url,
                "has_files": len(test.file_references) > 0
                if test.file_references
                else False,
                "step_count": len(test.steps) if test.steps else 0,
            }

            # Analyze steps for complexity
            has_file_upload = False
            has_env_vars = False
            has_auth_module = False

            if test.steps:
                steps_str = json.dumps(test.steps)
                has_file_upload = (
                    "FILE_UPLOAD" in steps_str or "file" in steps_str.lower()
                )
                has_env_vars = "{{" in steps_str  # Variable substitution
                has_auth_module = "STEP_MODULE" in steps_str

            test_info["has_file_upload"] = has_file_upload
            test_info["has_env_vars"] = has_env_vars
            test_info["has_auth_module"] = has_auth_module

            # Classify test
            if has_auth_module or (has_file_upload and has_env_vars):
                complex_tests.append(test_info)
            elif has_file_upload or test_info["has_files"]:
                file_tests.append(test_info)
            elif has_env_vars:
                env_tests.append(test_info)
            else:
                simple_tests.append(test_info)

        return {
            "total": len(tests),
            "simple": simple_tests,
            "with_files": file_tests,
            "with_env": env_tests,
            "complex": complex_tests,
        }


async def generate_migration_report():
    """Generate a report of tests that can be migrated to proxy mode."""

    results = await find_local_url_tests()

    print("=" * 80)
    print("LOCALHOST URL TEST MIGRATION REPORT")
    print("=" * 80)
    print(f"\nTotal tests with localhost URLs: {results['total']}")
    print("\nClassification:")
    print(f"  - Simple tests (ready now):           {len(results['simple'])}")
    print(f"  - Tests with files (needs Phase 1):   {len(results['with_files'])}")
    print(f"  - Tests with env vars (needs Phase 1): {len(results['with_env'])}")
    print(f"  - Complex tests (needs Phase 2+):      {len(results['complex'])}")

    print("\n" + "-" * 80)
    print("SIMPLE TESTS (Can migrate immediately):")
    print("-" * 80)
    for test in results["simple"][:10]:  # Show first 10
        print(f"  - {test['org_name']}/{test['name']} ({test['slug']})")
        print(f"    URL: {test['base_url']}")

    if len(results["simple"]) > 10:
        print(f"  ... and {len(results['simple']) - 10} more")

    print("\n" + "-" * 80)
    print("TESTS WITH FILES (Ready after file provisioning):")
    print("-" * 80)
    for test in results["with_files"][:5]:
        print(f"  - {test['org_name']}/{test['name']} ({test['slug']})")
        print(
            f"    Has files: {test['has_files']}, Has upload: {test['has_file_upload']}"
        )

    # Save full report to JSON
    with open("localhost_tests_report.json", "w") as f:
        json.dump(results, f, indent=2)

    print("\nFull report saved to: localhost_tests_report.json")

    # Generate migration SQL
    print("\n" + "-" * 80)
    print("MIGRATION SQL (for simple tests):")
    print("-" * 80)

    if results["simple"]:
        test_ids = [test["id"] for test in results["simple"]]
        print(
            f"""
-- Mark simple tests as proxy-compatible
UPDATE test_cases
SET proxy_compatible = true,
    proxy_requirements = '{{}}'::jsonb
WHERE id IN ({','.join(f"'{id}'" for id in test_ids[:5])});
        """
        )

        if len(test_ids) > 5:
            print(f"-- ... and {len(test_ids) - 5} more tests")


if __name__ == "__main__":
    asyncio.run(generate_migration_report())
