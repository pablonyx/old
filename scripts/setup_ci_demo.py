#!/usr/bin/env python
"""
Setup script for creating demo data to validate Celery test execution.

This script:
1. Creates a sample test case
2. Creates a test suite
3. Schedules the suite to run
4. Triggers a manual run

Usage:
    python scripts/setup_ci_demo.py
"""
import os
import sys
import uuid

import requests

# Set API base URL - adjust as needed
API_BASE = os.environ.get("API_BASE", "http://localhost:8000")
API_KEY = os.environ.get("API_KEY", "")

if not API_KEY:
    print("Error: API_KEY environment variable must be set")
    sys.exit(1)

# Headers for API requests
headers = {"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"}


def create_test():
    """Create a simple test case that visits a website and checks for content."""
    test_id = f"demo-test-{uuid.uuid4().hex[:8]}"

    # Define test steps
    test_yaml = f"""
schemaVersion: "1.0.0"
name: "Demo Test for Celery Execution"
slug: "{test_id}"
tags: ["demo", "celery"]
steps:
  - schema: "1.0.0"
    type: "NAVIGATE"
    url: "https://example.com"
    command: "goto https://example.com"
    playwright: "goto https://example.com"
  - schema: "1.0.0"
    type: "PAGE_CHECK"
    assertionType: "CONTENT"
    value: "Example Domain"
    caseSensitive: false
    command: "assert page contains 'Example Domain'"
    playwright: "expect(page).toHaveText('Example Domain')"
"""

    # Create the test
    response = requests.post(
        f"{API_BASE}/api/tests",
        headers=headers,
        json={
            "slug": test_id,
            "name": "Demo Test for Celery",
            "description": "A simple test to validate Celery execution",
            "default_tags": ["demo", "celery"],
            "base_url": "https://example.com",
        },
    )

    if response.status_code != 200:
        print(f"Error creating test: {response.text}")
        return None

    # Save test version
    version_response = requests.post(
        f"{API_BASE}/api/tests/direct-save",
        headers=headers,
        json={
            "branch": "main",
            "yaml_blob": test_yaml,
            "name": "Demo Test for Celery",
            "description": "A simple test to validate Celery execution",
            "slug": test_id,
            "steps": [
                {
                    "type": "NAVIGATE",
                    "payload": {
                        "schema": "1.0.0",
                        "url": "https://example.com",
                        "command": "goto https://example.com",
                        "playwright": "goto https://example.com",
                    },
                    "order": 0,
                },
                {
                    "type": "PAGE_CHECK",
                    "payload": {
                        "schema": "1.0.0",
                        "assertionType": "CONTENT",
                        "value": "Example Domain",
                        "caseSensitive": False,
                        "command": "assert page contains 'Example Domain'",
                        "playwright": "expect(page).toHaveText('Example Domain')",
                    },
                    "order": 1,
                },
            ],
        },
    )

    if version_response.status_code != 201:
        print(f"Error creating test version: {version_response.text}")
        return None

    print(f"Created test: {test_id}")
    return test_id


def create_suite(test_id):
    """Create a test suite containing our test."""
    if not test_id:
        return None

    # Create the suite
    response = requests.post(
        f"{API_BASE}/suites",
        headers=headers,
        json={
            "name": "Demo Suite for Celery",
            "description": "Suite for testing Celery background execution",
            "selector_type": "list",  # We'll add the test explicitly
        },
    )

    if response.status_code not in (200, 201):
        print(f"Error creating suite: {response.text}")
        return None

    suite_data = response.json()
    suite_id = suite_data.get("id")

    if not suite_id:
        print("Error: No suite ID returned")
        return None

    # Get the test ID (numeric)
    test_response = requests.get(
        f"{API_BASE}/api/tests/{test_id}/latest", headers=headers
    )

    if test_response.status_code != 200:
        print(f"Error getting test details: {test_response.text}")
        return None

    test_data = test_response.json()
    numeric_test_id = test_data.get("test", {}).get("id")

    if not numeric_test_id:
        print("Error: Could not get numeric test ID")
        return None

    # Add the test to the suite
    add_test_response = requests.post(
        f"{API_BASE}/suites/{suite_id}/tests", headers=headers, json=[numeric_test_id]
    )

    if add_test_response.status_code != 200:
        print(f"Error adding test to suite: {add_test_response.text}")
        return None

    print(f"Created suite {suite_id} with test {test_id}")
    return suite_id


def create_schedule(suite_id):
    """Create a schedule to run the suite every 10 minutes."""
    if not suite_id:
        return None

    # Schedule the suite (every 10 minutes)
    response = requests.post(
        f"{API_BASE}/suites/{suite_id}/schedule",
        headers=headers,
        json={"cron": "*/10 * * * *", "timezone": "UTC"},  # Every 10 minutes
    )

    if response.status_code != 200:
        print(f"Error creating schedule: {response.text}")
        return None

    print(f"Created schedule for suite {suite_id}: every 10 minutes")
    return True


def trigger_manual_run(suite_id):
    """Trigger a manual run of the suite."""
    if not suite_id:
        return None

    # Trigger a run
    response = requests.post(
        f"{API_BASE}/suites/{suite_id}/runs",
        headers=headers,
        json={"trigger": "manual", "status": "queued"},
    )

    if response.status_code not in (200, 201):
        print(f"Error triggering run: {response.text}")
        return None

    run_data = response.json()
    run_id = run_data.get("id")

    if not run_id:
        print("Error: No run ID returned")
        return None

    print(f"Triggered manual run {run_id} for suite {suite_id}")
    return run_id


def main():
    """Main function to set up demo data."""
    print("Setting up demo data for Celery background execution...")

    # Create test
    test_id = create_test()
    if not test_id:
        print("Failed to create test")
        return

    # Create suite
    suite_id = create_suite(test_id)
    if not suite_id:
        print("Failed to create suite")
        return

    # Create schedule
    schedule_result = create_schedule(suite_id)
    if not schedule_result:
        print("Failed to create schedule")

    # Trigger manual run
    run_id = trigger_manual_run(suite_id)
    if not run_id:
        print("Failed to trigger manual run")
        return

    print("\nSetup complete!")
    print("-------------------")
    print(f"Test ID: {test_id}")
    print(f"Suite ID: {suite_id}")
    print(f"Run ID: {run_id}")
    print("\nYou can monitor the run at:")
    print(f"{API_BASE}/suites/{suite_id}/runs/{run_id}")
    print("\nCelery workers should pick up this task automatically.")
    print("Check Celery logs for execution details.")


if __name__ == "__main__":
    main()
