#!/usr/bin/env python3
"""
Test script for CI/CD integration endpoints.

Usage:
    python test_ci_integration.py <api_key> <suite_id> [base_url]
"""

import sys

import requests


def test_ci_integration(
    api_key: str, suite_id: str, base_url: str = "https://example.com"
):
    """Test the CI/CD integration endpoints."""

    api_endpoint = "http://localhost:8000"  # Change to production URL when testing
    headers = {"X-API-Key": api_key, "Content-Type": "application/json"}

    print("🧪 Testing Keystone CI/CD Integration")
    print("=" * 50)

    # 1. Test trigger endpoint
    print("\n1. Testing trigger endpoint...")
    trigger_url = f"{api_endpoint}/api/v1/suites/{suite_id}/ci/trigger"
    trigger_payload = {
        "base_url": base_url,
        "ci_run_id": "test-run-123",
        "branch": "test-branch",
        "commit": "abc123",
    }

    try:
        response = requests.post(trigger_url, json=trigger_payload, headers=headers)
        print(f"   Status: {response.status_code}")

        if response.status_code == 200:
            data = response.json()
            suite_run_id = data.get("suite_run_id")
            print(f"   ✅ Suite run created: {suite_run_id}")
            print(f"   Suite name: {data.get('suite_name')}")
            print(f"   Run URL: {data.get('run_url')}")
        else:
            print(f"   ❌ Error: {response.text}")
            return
    except Exception as e:
        print(f"   ❌ Exception: {e}")
        return

    # 2. Test status endpoint
    print("\n2. Testing status endpoint...")
    status_url = f"{api_endpoint}/api/v1/suites/ci/{suite_run_id}/status"

    try:
        response = requests.get(status_url, headers=headers)
        print(f"   Status: {response.status_code}")

        if response.status_code == 200:
            data = response.json()
            print("   ✅ Status retrieved")
            print(f"   Suite status: {data.get('status')}")
            print(f"   Total tests: {data.get('total_tests')}")
            print(f"   Passed: {data.get('passed_tests')}")
            print(f"   Failed: {data.get('failed_tests')}")

            # Show test details
            tests = data.get("tests", [])
            if tests:
                print("\n   Test Results:")
                for test in tests[:3]:  # Show first 3 tests
                    print(f"   - {test['test_name']}: {test['status']}")
        else:
            print(f"   ❌ Error: {response.text}")
    except Exception as e:
        print(f"   ❌ Exception: {e}")

    # 3. Test streaming endpoint (just connect, don't wait)
    print("\n3. Testing streaming endpoint...")
    stream_url = f"{api_endpoint}/api/v1/suites/ci/{suite_run_id}/stream"

    try:
        # Just test that we can connect
        response = requests.get(stream_url, headers=headers, stream=True, timeout=2)
        print(f"   Status: {response.status_code}")

        if response.status_code == 200:
            print("   ✅ Stream endpoint accessible")
            response.close()  # Close the stream
        else:
            print(f"   ❌ Error: {response.text}")
    except requests.exceptions.Timeout:
        print("   ✅ Stream endpoint accessible (timeout expected)")
    except Exception as e:
        print(f"   ❌ Exception: {e}")

    print("\n" + "=" * 50)
    print("✨ CI/CD integration test complete!")
    print("\nYou can monitor the suite run at:")
    print(f"   {data.get('run_url', 'N/A')}")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: python test_ci_integration.py <api_key> <suite_id> [base_url]")
        sys.exit(1)

    api_key = sys.argv[1]
    suite_id = sys.argv[2]
    base_url = sys.argv[3] if len(sys.argv) > 3 else "https://example.com"

    test_ci_integration(api_key, suite_id, base_url)
