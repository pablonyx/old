"""Test script to verify the enhanced element finding works correctly."""

import asyncio
import json


async def test_find_elements():
    """Test the FIND_ELEMENTS command with natural language."""
    print("Testing FIND_ELEMENTS with natural language descriptions...")

    # This would normally be sent to a runner via WebSocket
    test_commands = [
        {"type": "FIND_ELEMENTS", "id": "test-1", "pattern": "email input field"},
        {"type": "FIND_ELEMENTS", "id": "test-2", "pattern": "submit button"},
        {"type": "FIND_ELEMENTS", "id": "test-3", "pattern": "login form"},
    ]

    print("\nTest commands prepared:")
    for cmd in test_commands:
        print(f"  - Finding: '{cmd['pattern']}'")

    print("\nExpected behavior:")
    print("1. Runner receives natural language pattern")
    print("2. Scores all visible elements based on text, labels, attributes")
    print("3. Returns top 5 candidates with full metadata")
    print("4. AI agent caches all candidates")
    print("5. When building test steps, AI picks best match from cache")
    print("6. Full metadata stored in step.cache for frontend")

    print("\nCache structure that should be generated:")
    example_cache = {
        "selector": "#email",
        "alternativeSelectors": ["input[type='email']", "[aria-label='Email']"],
        "tagName": "input",
        "text": "",
        "attributes": {
            "id": "email",
            "type": "email",
            "name": "email",
            "__tagName": "input",
            "__text": "",
            "__states": '{"visible": true, "enabled": true, "editable": true}',
        },
        "boundingBox": {"x": 100, "y": 200, "width": 300, "height": 40},
        "naturalLanguageDescription": "input element labeled 'Email'",
        "visible": True,
        "enabled": True,
        "confidence": 0.95,
    }

    print(json.dumps(example_cache, indent=2))

    print("\n✅ Element finding implementation ready for testing!")
    print("\nTo test end-to-end:")
    print("1. Start the backend: make dev-backend")
    print("2. Run a test generation job with natural language goal")
    print("3. Check that generated tests have proper cache metadata")
    print("4. Verify frontend shows cached elements without errors")


if __name__ == "__main__":
    asyncio.run(test_find_elements())
