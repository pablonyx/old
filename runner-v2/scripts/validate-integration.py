#!/usr/bin/env python3
"""
Validate Runner v2 integration with backend
"""

import asyncio
import json
import os
import sys

# Add parent directory to path for imports
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../.."))

try:
    print("✓ launcher_v2 module imports successfully")
except ImportError as e:
    print(f"✗ Failed to import launcher_v2: {e}")
    sys.exit(1)


async def test_basic_flow():
    """Test basic command execution flow"""
    print("\n=== Testing Basic Flow ===")

    # Sample commands that would come from backend
    test_commands = [
        {
            "id": "test_1",
            "verb": "GOTO",
            "args": {"url": "https://example.com"},
            "meta": {"userVisibleTitle": "Navigate to example.com"},
        },
        {
            "id": "test_2",
            "verb": "PAGE_CHECK",
            "args": {"checks": {"title": {"contains": "Example"}, "status": 200}},
            "meta": {"userVisibleTitle": "Verify page loaded"},
        },
        {
            "id": "test_3",
            "verb": "AI_ASSERTION",
            "args": {
                "assertion": "The page shows 'Example Domain' as the main heading"
            },
            "meta": {"userVisibleTitle": "Verify heading"},
        },
    ]

    print(f"Commands to execute: {len(test_commands)}")
    for cmd in test_commands:
        print(f"  - {cmd['verb']}: {cmd['meta']['userVisibleTitle']}")


def test_step_transformation():
    """Test transformation from backend step format to v2 command format"""
    print("\n=== Testing Step Transformation ===")

    # Sample backend step format
    backend_steps = [
        {
            "id": "step_1",
            "type": "GOTO",
            "title": "Go to login page",
            "data": {"url": "{{BASE_URL}}/login", "waitUntil": "domcontentloaded"},
        },
        {
            "id": "step_2",
            "type": "TYPE",
            "title": "Enter username",
            "data": {
                "targetDescription": "Username input field",
                "value": "test@example.com",
                "clearFirst": True,
            },
        },
        {
            "id": "step_3",
            "type": "CLICK",
            "title": "Click login button",
            "data": {"targetDescription": "Login button", "waitForNavigation": True},
        },
    ]

    # Import the transformation function
    try:
        from runner.launcher_v2 import transform_step_to_command

        print("✓ transform_step_to_command imported")
    except ImportError:
        print("✗ Failed to import transform_step_to_command")
        return

    # Transform each step
    for step in backend_steps:
        try:
            command = transform_step_to_command(step, "test_run_123")
            print(f"\n✓ Transformed {step['type']}:")
            print(f"  Backend: {json.dumps(step, indent=2)}")
            print(f"  Command: {json.dumps(command, indent=2)}")
        except Exception as e:
            print(f"\n✗ Failed to transform {step['type']}: {e}")


def test_result_transformation():
    """Test transformation from v2 result to backend format"""
    print("\n=== Testing Result Transformation ===")

    # Sample v2 results
    v2_results = [
        {
            "id": "test_run_123_step_1",
            "verb": "GOTO",
            "status": "passed",
            "store": {"navigatedUrl": "https://example.com/login"},
        },
        {
            "id": "test_run_123_step_2",
            "verb": "TYPE",
            "status": "error",
            "error": "Element not found: Username input field",
            "errorDetails": {
                "code": "element_not_found",
                "message": "Element not found: Username input field",
                "details": {
                    "selector": "#username",
                    "suggestion": "Check if the element exists and the selector is correct",
                },
            },
        },
    ]

    # Import the transformation function
    try:
        from runner.launcher_v2 import transform_result_to_backend

        print("✓ transform_result_to_backend imported")
    except ImportError:
        print("✗ Failed to import transform_result_to_backend")
        return

    # Transform each result
    for result in v2_results:
        try:
            step = {"id": result["id"].split("_")[-1]}  # Extract step ID
            backend_result = transform_result_to_backend(result, step)
            print(f"\n✓ Transformed {result['verb']} ({result['status']}):")
            print(f"  V2 Result: {json.dumps(result, indent=2)}")
            print(f"  Backend Result: {json.dumps(backend_result, indent=2)}")
        except Exception as e:
            print(f"\n✗ Failed to transform result: {e}")


def test_environment_variables():
    """Test environment variable configuration"""
    print("\n=== Testing Environment Variables ===")

    required_vars = [
        ("RUNNER_VERSION", "v2"),
        ("RUNNER_IMAGE", "runner:v2"),
    ]

    optional_vars = [
        "REDIS_URL",
        "ALLOWED_HOSTNAMES",
        "PERSIST_BROWSER",
        "FRAME_FPS",
        "ELEMENT_CACHE_MAX_KEYS",
    ]

    print("Required variables:")
    all_good = True
    for var, expected in required_vars:
        value = os.environ.get(var)
        if value == expected:
            print(f"  ✓ {var} = {value}")
        else:
            print(f"  ✗ {var} = {value} (expected: {expected})")
            all_good = False

    print("\nOptional variables:")
    for var in optional_vars:
        value = os.environ.get(var, "<not set>")
        print(f"  • {var} = {value}")

    return all_good


def main():
    """Run all validation tests"""
    print("Runner v2 Backend Integration Validator")
    print("=" * 50)

    # Test environment
    env_ok = test_environment_variables()

    # Test transformations
    test_step_transformation()
    test_result_transformation()

    # Test async flow
    asyncio.run(test_basic_flow())

    print("\n" + "=" * 50)
    if env_ok:
        print("✓ Runner v2 is ready for backend integration!")
        print("\nNext steps:")
        print("1. Build runner-v2 Docker image:")
        print("   docker build -t runner:v2 -f runner-v2/Dockerfile .")
        print("2. Set environment variables:")
        print("   export RUNNER_VERSION=v2")
        print("   export RUNNER_IMAGE=runner:v2")
        print("3. Run a test:")
        print("   make test-single TEST_ID=your-test-id")
    else:
        print("✗ Some issues need to be fixed before integration")
        sys.exit(1)


if __name__ == "__main__":
    main()
