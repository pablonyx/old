#!/usr/bin/env python3
"""
Manual validation script for CI/CD endpoints.

Usage:
    python validate_ci_endpoints.py --api-key YOUR_API_KEY --suite-id SUITE_ID [--base-url http://localhost:8000]
"""

import argparse
import json
import time
from typing import Any, Dict, Optional

import requests
from rich.console import Console
from rich.progress import Progress, SpinnerColumn, TextColumn
from rich.table import Table

console = Console()


class CICDValidator:
    """Validates CI/CD endpoints for suite runs."""

    def __init__(self, base_url: str, api_key: str):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.headers = {"X-API-Key": api_key}

    def trigger_suite_run(
        self, suite_id: int, ci_metadata: Dict[str, Any]
    ) -> Optional[str]:
        """Trigger a suite run and return the suite_run_id."""
        console.print("\n[blue]1. Triggering Suite Run[/blue]")

        url = f"{self.base_url}/api/v1/suites/{suite_id}/ci/trigger"
        payload = {
            "base_url": ci_metadata.get("base_url", "https://staging.example.com"),
            "ci_run_id": ci_metadata.get(
                "ci_run_id", f"manual-test-{int(time.time())}"
            ),
            "branch": ci_metadata.get("branch", "main"),
            "commit": ci_metadata.get("commit", "abc123"),
        }

        console.print(f"   URL: {url}")
        console.print(f"   Payload: {json.dumps(payload, indent=2)}")

        try:
            response = requests.post(url, json=payload, headers=self.headers)
            response.raise_for_status()

            data = response.json()
            console.print("\n[green]✓ Success![/green] Suite run triggered")
            console.print(f"   Suite Run ID: {data['suite_run_id']}")
            console.print(f"   Status: {data['status']}")
            console.print(f"   Poll URL: {data['poll_url']}")
            console.print(f"   Run URL: {data['run_url']}")

            return data["suite_run_id"]

        except requests.exceptions.RequestException as e:
            console.print(f"\n[red]✗ Failed to trigger suite run:[/red] {e}")
            if hasattr(e.response, "text"):
                console.print(f"   Response: {e.response.text}")
            return None

    def poll_status(
        self, suite_run_id: str, max_polls: int = 30, interval: int = 2
    ) -> Dict[str, Any]:
        """Poll for suite run status until completion."""
        console.print(
            f"\n[blue]2. Polling for Status[/blue] (max {max_polls} polls, {interval}s interval)"
        )

        url = f"{self.base_url}/api/v1/suites/ci/{suite_run_id}/status"

        with Progress(
            SpinnerColumn(),
            TextColumn("[progress.description]{task.description}"),
            console=console,
        ) as progress:
            task = progress.add_task("Polling...", total=None)

            for _i in range(max_polls):
                try:
                    response = requests.get(url, headers=self.headers)
                    response.raise_for_status()

                    data = response.json()
                    status = data["status"]

                    # Update progress description
                    progress.update(
                        task,
                        description=f"Status: {status} | Tests: {data['total_tests']} total, "
                        f"{data['passed_tests']} passed, {data['failed_tests']} failed",
                    )

                    # Check if completed
                    if status in ["completed", "failed", "aborted"]:
                        progress.stop()
                        self._display_final_results(data)
                        return data

                    time.sleep(interval)

                except requests.exceptions.RequestException as e:
                    progress.stop()
                    console.print(f"\n[red]✗ Polling error:[/red] {e}")
                    return {}

        console.print("\n[yellow]⚠ Polling timeout reached[/yellow]")
        return {}

    def test_streaming(self, suite_run_id: str, duration: int = 10):
        """Test the SSE streaming endpoint."""
        console.print(f"\n[blue]3. Testing SSE Stream[/blue] (for {duration} seconds)")

        url = f"{self.base_url}/api/v1/suites/ci/{suite_run_id}/stream"

        try:
            with requests.get(url, headers=self.headers, stream=True) as response:
                response.raise_for_status()

                console.print("[green]✓ Connected to SSE stream[/green]")
                console.print("   Listening for events...\n")

                start_time = time.time()
                event_count = 0

                for line in response.iter_lines():
                    if time.time() - start_time > duration:
                        break

                    if line:
                        decoded_line = line.decode("utf-8")
                        if decoded_line.startswith("data: "):
                            event_count += 1
                            event_data = json.loads(decoded_line[6:])
                            console.print(
                                f"   Event #{event_count}: {event_data.get('event', 'unknown')}"
                            )

                            if event_data.get("event") == "complete":
                                console.print("\n[green]✓ Stream completed[/green]")
                                break

                console.print(f"\n   Total events received: {event_count}")

        except requests.exceptions.RequestException as e:
            console.print(f"\n[red]✗ Streaming error:[/red] {e}")

    def _display_final_results(self, data: Dict[str, Any]):
        """Display final test results in a table."""
        console.print("\n[green]✓ Suite Run Completed[/green]")
        console.print(f"   Final Status: {data['status']}")
        console.print(f"   Duration: {data.get('duration_ms', 0)}ms")

        # Create results table
        table = Table(title="Test Results")
        table.add_column("Test Name", style="cyan")
        table.add_column("Status", style="green")
        table.add_column("Duration", style="yellow")
        table.add_column("Steps", style="blue")

        for test in data.get("tests", []):
            status_style = "green" if test["status"] == "completed" else "red"
            table.add_row(
                test["test_name"],
                f"[{status_style}]{test['status']}[/{status_style}]",
                f"{test.get('duration_ms', 0)}ms",
                f"{test['steps_passed']}/{test['steps_total']}",
            )

        console.print(table)

    def validate_error_handling(self, suite_id: int):
        """Test error handling scenarios."""
        console.print("\n[blue]4. Testing Error Handling[/blue]")

        # Test with invalid API key
        console.print("\n   Testing invalid API key...")
        invalid_headers = {"X-API-Key": "invalid-key-123"}
        url = f"{self.base_url}/api/v1/suites/{suite_id}/ci/trigger"

        try:
            response = requests.post(
                url, json={"base_url": "test"}, headers=invalid_headers
            )
            if response.status_code == 401:
                console.print("   [green]✓[/green] Correctly rejected invalid API key")
            else:
                console.print(
                    f"   [red]✗[/red] Unexpected status: {response.status_code}"
                )
        except Exception as e:
            console.print(f"   [red]✗[/red] Error: {e}")

        # Test with non-existent suite
        console.print("\n   Testing non-existent suite...")
        url = f"{self.base_url}/api/v1/suites/99999/ci/trigger"

        try:
            response = requests.post(
                url, json={"base_url": "test"}, headers=self.headers
            )
            if response.status_code == 404:
                console.print(
                    "   [green]✓[/green] Correctly returned 404 for non-existent suite"
                )
            else:
                console.print(
                    f"   [red]✗[/red] Unexpected status: {response.status_code}"
                )
        except Exception as e:
            console.print(f"   [red]✗[/red] Error: {e}")


def main():
    parser = argparse.ArgumentParser(
        description="Validate CI/CD endpoints for suite runs"
    )
    parser.add_argument("--api-key", required=True, help="API key for authentication")
    parser.add_argument(
        "--suite-id", type=int, required=True, help="Suite ID to test with"
    )
    parser.add_argument(
        "--base-url", default="http://localhost:8000", help="Base URL of the API"
    )
    parser.add_argument("--ci-run-id", help="CI run ID (optional)")
    parser.add_argument("--branch", default="main", help="Branch name")
    parser.add_argument("--commit", default="abc123", help="Commit hash")
    parser.add_argument("--test-base-url", help="Base URL for test execution")
    parser.add_argument(
        "--skip-streaming", action="store_true", help="Skip SSE streaming test"
    )

    args = parser.parse_args()

    # Create validator
    validator = CICDValidator(args.base_url, args.api_key)

    console.print("[bold blue]CI/CD Endpoint Validation[/bold blue]")
    console.print(f"API Base URL: {args.base_url}")
    console.print(f"Suite ID: {args.suite_id}")

    # Prepare CI metadata
    ci_metadata = {
        "base_url": args.test_base_url or "https://staging.example.com",
        "ci_run_id": args.ci_run_id,
        "branch": args.branch,
        "commit": args.commit,
    }

    # Run validation steps
    suite_run_id = validator.trigger_suite_run(args.suite_id, ci_metadata)

    if suite_run_id:
        # Poll for completion
        result = validator.poll_status(suite_run_id)

        # Test streaming (unless skipped)
        if not args.skip_streaming and result.get("status") not in [
            "completed",
            "failed",
            "aborted",
        ]:
            validator.test_streaming(suite_run_id, duration=5)

    # Test error handling
    validator.validate_error_handling(args.suite_id)

    console.print("\n[bold green]✓ Validation Complete![/bold green]")


if __name__ == "__main__":
    main()
