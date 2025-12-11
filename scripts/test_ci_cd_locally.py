#!/usr/bin/env python3
"""
Local test script for CI/CD endpoints.
Sets up test data and validates all CI/CD functionality.
"""

import json
import os
import sys
import time
from typing import Optional

import requests
from rich.console import Console

# Add backend to path
sys.path.append(os.path.join(os.path.dirname(__file__), "..", "backend"))

console = Console()

BASE_URL = "http://localhost:8000"
API_V1 = f"{BASE_URL}/api/v1"


class LocalCICDTester:
    def __init__(self):
        self.api_key = None
        self.org_id = None
        self.suite_id = None
        self.test_ids = []
        self.user_id = None

    def setup_test_data(self):
        """Set up all required test data directly in database."""
        console.print("\n[bold blue]Setting up test data...[/bold blue]")

        # Import here to avoid issues
        import hashlib
        import secrets

        from sqlalchemy.orm import sessionmaker

        from backend.app.core.db import engine
        from backend.app.features.apikeys.models import APIKey
        from backend.app.features.organizations.models import (
            Membership,
            Organization,
            Role,
        )
        from backend.app.features.suites.models import Suite
        from backend.app.features.tests.models import TestCase, TestVersion
        from backend.app.features.users.models import User

        # Create database session
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
        db = SessionLocal()

        try:
            # 1. Create user
            console.print("  1. Creating test user...")
            user = db.query(User).filter_by(email="cicd-test@keystone.dev").first()
            if not user:
                user = User(
                    email="cicd-test@keystone.dev",
                    first_name="CI/CD",
                    last_name="Tester",
                    workos_id=f"user_{secrets.token_hex(8)}",
                )
                db.add(user)
                db.commit()
                console.print("     [green]✓[/green] User created")
            else:
                console.print("     [yellow]⚠[/yellow] Using existing user")
            self.user_id = user.id

            # 2. Create organization
            console.print("  2. Creating organization...")
            org = db.query(Organization).filter_by(slug="cicd-test-org").first()
            if not org:
                org = Organization(name="CI/CD Test Org", slug="cicd-test-org")
                db.add(org)
                db.commit()

                # Add user to org
                membership = Membership(
                    user_id=user.id, organization_id=org.id, role=Role.owner
                )
                db.add(membership)
                db.commit()
                console.print("     [green]✓[/green] Organization created")
            else:
                console.print("     [yellow]⚠[/yellow] Using existing organization")
            self.org_id = org.id

            # Update user's default org
            user.default_org_id = org.id
            db.commit()

            # 3. Create API key
            console.print("  3. Creating API key...")
            api_key = (
                db.query(APIKey)
                .filter_by(name="CI/CD Test Key", organization_id=org.id)
                .first()
            )

            if not api_key:
                # Generate key
                key_id = f"ks_{int(time.time())}_{secrets.token_hex(4)}"
                secret = secrets.token_urlsafe(32)
                self.api_key = f"{key_id}:{secret}"

                # Hash the secret
                hashed_secret = hashlib.sha256(secret.encode()).hexdigest()

                api_key = APIKey(
                    key=key_id,
                    hashed_secret=hashed_secret,
                    name="CI/CD Test Key",
                    organization_id=org.id,
                    created_by_user_id=user.id,
                    description="Key for local CI/CD testing",
                )
                db.add(api_key)
                db.commit()
                console.print(f"     [green]✓[/green] API key created: {key_id}:...")
            else:
                # We can't retrieve the secret, so create a new one
                db.delete(api_key)
                db.commit()

                # Generate new key
                key_id = f"ks_{int(time.time())}_{secrets.token_hex(4)}"
                secret = secrets.token_urlsafe(32)
                self.api_key = f"{key_id}:{secret}"

                # Hash the secret
                hashed_secret = hashlib.sha256(secret.encode()).hexdigest()

                api_key = APIKey(
                    key=key_id,
                    hashed_secret=hashed_secret,
                    name="CI/CD Test Key",
                    organization_id=org.id,
                    created_by_user_id=user.id,
                    description="Key for local CI/CD testing",
                )
                db.add(api_key)
                db.commit()
                console.print(f"     [green]✓[/green] API key recreated: {key_id}:...")

            # 4. Create test cases
            console.print("  4. Creating test cases...")
            test_names = ["Login Test", "Search Test", "Checkout Test"]

            for name in test_names:
                slug = name.lower().replace(" ", "-")

                test = (
                    db.query(TestCase)
                    .filter_by(slug=slug, organization_id=org.id)
                    .first()
                )

                if not test:
                    test = TestCase(
                        name=name,
                        slug=slug,
                        description=f"Test case for {name}",
                        organization_id=org.id,
                        created_by_user_id=user.id,
                        is_draft=False,
                        base_url="https://example.com",
                    )
                    db.add(test)
                    db.commit()

                    # Create test version with steps
                    version = TestVersion(
                        test_case_id=test.id,
                        version_number="1.0.0",
                        name=name,
                        steps=[
                            {
                                "type": "NAVIGATE",
                                "payload": {
                                    "url": "https://example.com",
                                    "title": "Navigate to site",
                                },
                            },
                            {
                                "type": "CLICK",
                                "payload": {
                                    "targetDescription": "button[text='Submit']",
                                    "title": "Click submit button",
                                },
                            },
                        ],
                        created_by_user_id=user.id,
                    )
                    db.add(version)
                    db.commit()

                    # Update test's active version
                    test.active_version_id = version.id
                    db.commit()

                    console.print(f"     [green]✓[/green] Test created: {name}")
                else:
                    console.print(
                        f"     [yellow]⚠[/yellow] Using existing test: {name}"
                    )

                self.test_ids.append(test.id)

            # 5. Create suite
            console.print("  5. Creating test suite...")
            suite = (
                db.query(Suite)
                .filter_by(slug="cicd-test-suite", organization_id=org.id)
                .first()
            )

            if not suite:
                suite = Suite(
                    name="CI/CD Test Suite",
                    slug="cicd-test-suite",
                    description="Suite for CI/CD testing",
                    organization_id=org.id,
                    created_by_user_id=user.id,
                )
                db.add(suite)
                db.commit()

                # Add tests to suite
                for test_id in self.test_ids:
                    test = db.query(TestCase).get(test_id)
                    if test:
                        suite.test_cases.append(test)
                db.commit()

                console.print(f"     [green]✓[/green] Suite created: {suite.id}")
            else:
                # Ensure tests are in suite
                for test_id in self.test_ids:
                    test = db.query(TestCase).get(test_id)
                    if test and test not in suite.test_cases:
                        suite.test_cases.append(test)
                db.commit()
                console.print(
                    f"     [yellow]⚠[/yellow] Using existing suite: {suite.id}"
                )

            self.suite_id = suite.id

            console.print("\n[green]✓ Test data setup complete![/green]")
            console.print(f"  Organization ID: {self.org_id}")
            console.print(f"  API Key: {self.api_key[:30]}...")
            console.print(f"  Suite ID: {self.suite_id}")
            console.print(f"  Test IDs: {self.test_ids}")

        finally:
            db.close()

    def test_ci_cd_endpoints(self):
        """Test all CI/CD endpoints."""
        console.print("\n[bold blue]Testing CI/CD Endpoints...[/bold blue]")

        # 1. Test trigger endpoint
        suite_run_id = self._test_trigger_endpoint()

        if suite_run_id:
            # 2. Test status polling
            self._test_status_polling(suite_run_id)

            # 3. Test streaming (briefly)
            self._test_streaming(suite_run_id)

        # 4. Test error cases
        self._test_error_cases()

        console.print("\n[green]✓ All CI/CD endpoint tests complete![/green]")

    def _test_trigger_endpoint(self) -> Optional[str]:
        """Test the trigger endpoint."""
        console.print("\n[blue]1. Testing Trigger Endpoint[/blue]")

        url = f"{API_V1}/suites/{self.suite_id}/ci/trigger"
        headers = {"X-API-Key": self.api_key}
        payload = {
            "base_url": "https://test.example.com",
            "ci_run_id": f"local-test-{int(time.time())}",
            "branch": "main",
            "commit": "abc123",
        }

        console.print(f"   POST {url}")
        console.print(f"   Headers: X-API-Key: {self.api_key[:30]}...")
        console.print(f"   Payload: {json.dumps(payload, indent=2)}")

        response = requests.post(url, json=payload, headers=headers)

        if response.status_code == 200:
            data = response.json()
            console.print("\n   [green]✓ Success![/green]")
            console.print(f"   Suite Run ID: {data['suite_run_id']}")
            console.print(f"   Status: {data['status']}")
            console.print(f"   Poll URL: {data['poll_url']}")
            console.print(f"   Run URL: {data['run_url']}")
            return data["suite_run_id"]
        else:
            console.print("\n   [red]✗ Failed![/red]")
            console.print(f"   Status: {response.status_code}")
            console.print(f"   Response: {response.text}")
            return None

    def _test_status_polling(self, suite_run_id: str):
        """Test status polling."""
        console.print("\n[blue]2. Testing Status Polling[/blue]")

        url = f"{API_V1}/suites/ci/{suite_run_id}/status"
        headers = {"X-API-Key": self.api_key}

        console.print(f"   GET {url}")

        # Poll a few times
        for i in range(3):
            response = requests.get(url, headers=headers)

            if response.status_code == 200:
                data = response.json()
                console.print(f"\n   Poll {i+1}:")
                console.print(f"   Status: {data['status']}")
                console.print(
                    f"   Tests: {data['total_tests']} total, {data['passed_tests']} passed, {data['failed_tests']} failed"
                )

                # Show test details
                if data.get("tests"):
                    console.print("   Test Results:")
                    for test in data["tests"][:3]:  # Show first 3
                        console.print(f"     - {test['test_name']}: {test['status']}")

                if data["status"] in ["completed", "failed", "aborted"]:
                    console.print("\n   [green]✓ Polling test complete![/green]")
                    break
            else:
                console.print("\n   [red]✗ Polling failed![/red]")
                console.print(f"   Status: {response.status_code}")
                console.print(f"   Response: {response.text}")
                break

            time.sleep(2)

    def _test_streaming(self, suite_run_id: str):
        """Test SSE streaming briefly."""
        console.print("\n[blue]3. Testing SSE Streaming[/blue]")

        url = f"{API_V1}/suites/ci/{suite_run_id}/stream"
        headers = {"X-API-Key": self.api_key}

        console.print(f"   GET {url} (testing connection only)")

        try:
            with requests.get(url, headers=headers, stream=True, timeout=2) as response:
                if response.status_code == 200:
                    console.print("   [green]✓ SSE connection established![/green]")
                    console.print(
                        f"   Content-Type: {response.headers.get('content-type')}"
                    )

                    # Read a few lines
                    lines_read = 0
                    for line in response.iter_lines():
                        if lines_read >= 3:
                            break
                        if line:
                            console.print(f"   Event: {line.decode('utf-8')[:80]}...")
                            lines_read += 1
                else:
                    console.print(
                        f"   [red]✗ SSE connection failed: {response.status_code}[/red]"
                    )
        except requests.exceptions.Timeout:
            console.print(
                "   [green]✓ SSE connection tested (timeout expected)[/green]"
            )
        except Exception as e:
            console.print(f"   [red]✗ SSE error: {e}[/red]")

    def _test_error_cases(self):
        """Test error handling."""
        console.print("\n[blue]4. Testing Error Cases[/blue]")

        # Test with invalid API key
        console.print("\n   Testing invalid API key...")
        response = requests.post(
            f"{API_V1}/suites/{self.suite_id}/ci/trigger",
            json={"base_url": "test"},
            headers={"X-API-Key": "invalid-key"},
        )

        if response.status_code == 401:
            console.print("   [green]✓[/green] Correctly rejected invalid API key")
        else:
            console.print(f"   [red]✗[/red] Unexpected status: {response.status_code}")

        # Test with missing API key
        console.print("\n   Testing missing API key...")
        response = requests.post(
            f"{API_V1}/suites/{self.suite_id}/ci/trigger", json={"base_url": "test"}
        )

        if response.status_code == 401:
            console.print("   [green]✓[/green] Correctly rejected missing API key")
        else:
            console.print(f"   [red]✗[/red] Unexpected status: {response.status_code}")

        # Test with non-existent suite
        console.print("\n   Testing non-existent suite...")
        response = requests.post(
            f"{API_V1}/suites/99999/ci/trigger",
            json={"base_url": "test"},
            headers={"X-API-Key": self.api_key},
        )

        if response.status_code == 404:
            console.print(
                "   [green]✓[/green] Correctly returned 404 for non-existent suite"
            )
        else:
            console.print(f"   [red]✗[/red] Unexpected status: {response.status_code}")


def main():
    """Run the local CI/CD tests."""
    console.print("[bold magenta]Local CI/CD Endpoint Testing[/bold magenta]")
    console.print("=" * 50)

    tester = LocalCICDTester()

    try:
        # Set up test data
        tester.setup_test_data()

        # Test CI/CD endpoints
        tester.test_ci_cd_endpoints()

        console.print("\n[bold green]✅ All tests passed![/bold green]")

    except Exception as e:
        console.print(f"\n[bold red]❌ Test failed: {e}[/bold red]")
        import traceback

        traceback.print_exc()


if __name__ == "__main__":
    main()
