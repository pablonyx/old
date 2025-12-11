#!/usr/bin/env python3
"""
Test script to validate recording functionality is working.
This can be run after implementing the changes to test the recording flow.
"""

import os
import time

import requests

# Configuration
# Authentication settings

API_KEY = os.getenv("API_KEY", "test_key")
USERNAME = os.getenv("USERNAME", "test@example.com")
PASSWORD = os.getenv("PASSWORD", "password")

# Test data
TEST_NAME = "Recording Test"
TEST_DESCRIPTION = "Test to validate recording functionality"

# Session management
session = requests.Session()
cookies = {
    "session_id": "6312f6cf-2f02-446d-a8f3-02e40f89be2b",
    "wos_user_id": "user_01JT773RRAC9R5SFY1E8ARG4TV",
}


API_BASE = os.getenv("API_BASE", "http://localhost:8000")
ORG_ID = 2  # Replace with actual org ID
TEST_ID = 15  # Replace with actual test ID


def test_run_creation_and_replay():
    """Test creating a run and accessing replay data."""
    print("🧪 Testing run creation and replay functionality...")

    # 1. Create a test run
    print("1. Creating test run...")
    run_payload = {
        "test_id": TEST_ID,
        "environment_id": None,
        "trigger": "manual",
        "ci_meta": {"test": "recording_validation"},
    }

    try:
        response = requests.post(
            f"{API_BASE}/api/v1/runs",
            json=run_payload,
            headers={"Content-Type": "application/json"},
            cookies=cookies,
        )

        if response.status_code != 201:
            print(f"❌ Failed to create run: {response.status_code} - {response.text}")
            return False

        run_data = response.json()
        run_id = run_data["id"]
        print(f"✅ Created run: {run_id}")

        # 2. Wait for run to complete
        print("2. Waiting for run to complete...")
        max_wait = 300  # 5 minutes
        start_time = time.time()

        while time.time() - start_time < max_wait:
            response = requests.get(f"{API_BASE}/api/v1/runs/{run_id}", cookies=cookies)
            if response.status_code == 200:
                run_status = response.json()["status"]
                print(f"   Run status: {run_status}")

                if run_status in ["completed", "failed"]:
                    break

            time.sleep(5)

        # 3. Test replay endpoints
        print("3. Testing replay endpoints...")

        # Test manifest endpoint
        response = requests.get(
            f"{API_BASE}/api/v1/runs/{run_id}/replay/manifest", cookies=cookies
        )
        if response.status_code == 200:
            manifest = response.json()
            print(
                f"✅ Replay manifest available: {manifest['stepsCount']} steps recorded"
            )
        else:
            print(f"⚠️  Replay manifest not available: {response.status_code}")

        # Test network endpoint
        response = requests.get(
            f"{API_BASE}/api/v1/runs/{run_id}/replay/network", cookies=cookies
        )
        if response.status_code == 200:
            print("✅ Network HAR data available")
        else:
            print(f"⚠️  Network data not available: {response.status_code}")

        # Test console endpoint
        response = requests.get(
            f"{API_BASE}/api/v1/runs/{run_id}/replay/console", cookies=cookies
        )
        if response.status_code == 200:
            print("✅ Console logs available")
        else:
            print(f"⚠️  Console logs not available: {response.status_code}")

        print(f"✅ Test completed for run {run_id}")
        return True

    except Exception as e:
        print(f"❌ Test failed with error: {e}")
        return False


def validate_s3_structure():
    """Validate that S3 bucket structure is correct."""
    print("📁 Validating S3 structure...")

    import boto3
    from botocore.exceptions import ClientError

    try:
        s3 = boto3.client("s3")
        bucket = os.getenv("S3_BUCKET", "keystone-runs")

        # List objects in the runs/ prefix
        response = s3.list_objects_v2(Bucket=bucket, Prefix="runs/", MaxKeys=10)

        if "Contents" in response:
            print(f"✅ Found {len(response['Contents'])} objects in S3 bucket")
            for obj in response["Contents"][:5]:  # Show first 5
                print(f"   - {obj['Key']}")
        else:
            print(
                "⚠️  No objects found in S3 bucket (this is normal for new installations)"
            )

        return True

    except ClientError as e:
        print(f"❌ S3 validation failed: {e}")
        return False
    except Exception as e:
        print(f"❌ S3 validation error: {e}")
        return False


if __name__ == "__main__":
    print("🎬 Recording Functionality Test Suite")
    print("=" * 50)

    # Test 1: S3 Structure
    validate_s3_structure()
    print()

    # Test 2: API Integration
    test_run_creation_and_replay()

    print("\n🏁 Test suite completed!")
