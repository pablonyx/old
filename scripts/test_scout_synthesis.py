#!/usr/bin/env python3
"""Test script for Scout Discovery and Flow Synthesis."""

import time
from uuid import uuid4

import requests

# Configuration
API_BASE = "http://localhost:8000/api/v1"
AUTH_TOKEN = None  # Will be set after login


def login():
    """Login and get auth token."""
    global AUTH_TOKEN

    response = requests.post(
        f"{API_BASE}/auth/login",
        json={"email": "admin@example.com", "password": "password123"},
    )

    if response.status_code == 200:
        AUTH_TOKEN = response.json()["access_token"]
        print("✅ Logged in successfully")
        return True
    else:
        print(f"❌ Login failed: {response.text}")
        return False


def create_suite():
    """Create a test suite."""
    response = requests.post(
        f"{API_BASE}/suites",
        headers={"Authorization": f"Bearer {AUTH_TOKEN}"},
        json={
            "name": f"Scout Test Suite {uuid4().hex[:6]}",
            "base_url": "https://example.com",
            "description": "Test suite for scout discovery",
        },
    )

    if response.status_code == 200:
        suite = response.json()
        print(f"✅ Created suite: {suite['name']} (ID: {suite['id']})")
        return suite
    else:
        print(f"❌ Failed to create suite: {response.text}")
        return None


def start_scout_discovery(suite_id: int, auth_module_id: int = None):
    """Start scout discovery for a suite."""
    response = requests.post(
        f"{API_BASE}/user-qa/scout/suite/{suite_id}/discover-flows",
        headers={"Authorization": f"Bearer {AUTH_TOKEN}"},
        json={"auth_module_id": auth_module_id},
    )

    if response.status_code == 200:
        result = response.json()
        print(f"✅ Started scout discovery: {result['scout_run_id']}")
        return result["scout_run_id"]
    else:
        print(f"❌ Failed to start discovery: {response.text}")
        return None


def get_scout_run_status(scout_run_id: str):
    """Get status of a scout run."""
    response = requests.get(
        f"{API_BASE}/user-qa/scout/{scout_run_id}",
        headers={"Authorization": f"Bearer {AUTH_TOKEN}"},
    )

    if response.status_code == 200:
        return response.json()
    else:
        print(f"❌ Failed to get scout run: {response.text}")
        return None


def wait_for_scout_completion(scout_run_id: str, timeout: int = 300):
    """Wait for scout run to complete."""
    start_time = time.time()

    while time.time() - start_time < timeout:
        run = get_scout_run_status(scout_run_id)
        if not run:
            return None

        status = run["status"]
        print(f"⏳ Scout run status: {status}")

        if status in ["completed", "failed"]:
            return run

        time.sleep(5)

    print(f"❌ Scout run timed out after {timeout} seconds")
    return None


def get_synthesized_flows(scout_run_id: str):
    """Get synthesized flows for a scout run."""
    response = requests.get(
        f"{API_BASE}/user-qa/synth/flows",
        headers={"Authorization": f"Bearer {AUTH_TOKEN}"},
        params={"scout_run_id": scout_run_id},
    )

    if response.status_code == 200:
        flows = response.json()
        print(f"✅ Found {len(flows)} synthesized flows")
        return flows
    else:
        print(f"❌ Failed to get flows: {response.text}")
        return None


def main():
    """Run the test."""
    print("🚀 Starting Scout Discovery and Flow Synthesis Test\n")

    # Step 1: Login
    if not login():
        return

    # Step 2: Create a suite
    suite = create_suite()
    if not suite:
        return

    # Step 3: Start scout discovery
    scout_run_id = start_scout_discovery(suite["id"])
    if not scout_run_id:
        return

    # Step 4: Wait for completion
    print("\n⏳ Waiting for scout discovery to complete...")
    scout_run = wait_for_scout_completion(scout_run_id)

    if not scout_run:
        return

    if scout_run["status"] == "failed":
        print(f"❌ Scout run failed: {scout_run.get('error_message', 'Unknown error')}")
        return

    print("✅ Scout run completed!")
    print(f"   - Pages discovered: {scout_run.get('pages_discovered', 0)}")
    print(f"   - Events captured: {scout_run.get('events_captured', 0)}")

    # Step 5: Wait a bit for synthesis to complete
    print("\n⏳ Waiting for flow synthesis...")
    time.sleep(10)

    # Step 6: Get synthesized flows
    flows = get_synthesized_flows(scout_run_id)

    if flows:
        print("\n📋 Synthesized Flows:")
        for i, flow in enumerate(flows, 1):
            print(f"\n{i}. {flow['title']}")
            print(f"   URL: {flow['url_path']}")
            print(f"   Description: {flow['description']}")
            if flow.get("steps_json"):
                print(f"   Steps: {len(flow['steps_json'])}")

    print("\n✅ Test completed successfully!")


if __name__ == "__main__":
    main()
