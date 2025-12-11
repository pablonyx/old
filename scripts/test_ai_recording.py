#!/usr/bin/env python3
"""Test script to verify AI test generation with rrweb recording."""

import asyncio
import json

import aiohttp


async def test_ai_generation():
    """Test AI test generation with recording."""

    # API endpoint
    api_url = "http://localhost:8000/api/v1/ai/test-generator/submit"

    # Test payload
    payload = {
        "goal": "Test rrweb recording",
        "base_url": "https://example.com",
        "suite_id": 1,
    }

    print("Submitting test generation request...")
    print(f"URL: {api_url}")
    print(f"Payload: {json.dumps(payload, indent=2)}")

    async with aiohttp.ClientSession() as session:
        try:
            async with session.post(api_url, json=payload) as response:
                if response.status == 200:
                    result = await response.json()
                    job_id = result.get("job_id")
                    print("\nTest generation started!")
                    print(f"Job ID: {job_id}")
                    print(f"Response: {json.dumps(result, indent=2)}")

                    # Monitor the job
                    print("\nMonitoring job status...")
                    status_url = (
                        f"http://localhost:8000/api/v1/ai/test-generator/{job_id}"
                    )

                    for i in range(30):  # Poll for up to 30 seconds
                        await asyncio.sleep(1)
                        async with session.get(status_url) as status_response:
                            if status_response.status == 200:
                                status_data = await status_response.json()
                                print(
                                    f"\r[{i+1}s] Status: {status_data.get('status')}    ",
                                    end="",
                                )

                                # Check if we have rrweb_url
                                if status_data.get("rrweb_url"):
                                    print(
                                        f"\n\n✅ Recording URL found: {status_data['rrweb_url']}"
                                    )
                                    print(
                                        f"Event count: {status_data.get('rrweb_event_count', 'N/A')}"
                                    )
                                    print(
                                        f"Duration: {status_data.get('duration_ms', 'N/A')}ms"
                                    )
                                    break

                                if status_data.get("status") in ["completed", "failed"]:
                                    print(
                                        f"\n\nJob finished with status: {status_data.get('status')}"
                                    )
                                    if not status_data.get("rrweb_url"):
                                        print("❌ No recording URL found!")
                                    break

                    # Get final draft details
                    print("\n\nFetching draft details...")
                    drafts_url = "http://localhost:8000/api/v1/ai/drafts?suite_id=1"
                    async with session.get(drafts_url) as drafts_response:
                        if drafts_response.status == 200:
                            drafts = await drafts_response.json()
                            if drafts:
                                latest_draft = drafts[0]
                                print("\nLatest draft:")
                                print(f"  ID: {latest_draft.get('id')}")
                                print(f"  Goal: {latest_draft.get('goal')}")
                                print(f"  Status: {latest_draft.get('status')}")
                                print(
                                    f"  rrweb_url: {latest_draft.get('rrweb_url', 'NOT FOUND')}"
                                )
                                print(
                                    f"  rrweb_event_count: {latest_draft.get('rrweb_event_count', 'N/A')}"
                                )
                                print(
                                    f"  duration_ms: {latest_draft.get('duration_ms', 'N/A')}"
                                )

                else:
                    print(f"\nError: HTTP {response.status}")
                    error_text = await response.text()
                    print(f"Response: {error_text}")

        except Exception as e:
            print(f"\nError: {e}")
            import traceback

            traceback.print_exc()


if __name__ == "__main__":
    print("=== AI Test Generation Recording Test ===\n")
    asyncio.run(test_ai_generation())
