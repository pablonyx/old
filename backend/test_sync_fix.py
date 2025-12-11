#!/usr/bin/env python3
"""
Test script to verify the sync_pool_with_ecs fix handles session ID mismatches correctly.
"""
import asyncio
import json
from unittest.mock import AsyncMock, Mock, patch

from backend.app.features.worker.service import sync_pool_with_ecs


async def test_sync_with_mapped_sessions():
    """Test that sync doesn't remove warm runners that are mapped to running consumer sessions."""

    # Mock data
    warm_runner = {
        "sessionId": "warm-test-123",
        "taskArn": "arn:aws:ecs:us-west-1:123:task/cluster/abc123",
        "other": "data",
    }

    # Consumer session that the warm runner is mapped to
    consumer_session_id = "consumer-456"

    # Mock Redis client
    mock_redis = AsyncMock()

    # Mock warm pool in-use set containing our warm runner
    mock_redis.smembers.return_value = [json.dumps(warm_runner)]

    # Mock session mapping - warm runner is mapped to consumer session
    mock_redis.get.return_value = consumer_session_id

    # Mock reverse mapping check
    mock_redis.sismember.return_value = True

    # Mock the Redis remove operation to track if it's called
    mock_redis.srem = AsyncMock(return_value=0)

    # Mock ECS client
    mock_ecs = Mock()
    mock_ecs.list_tasks.return_value = {
        "taskArns": ["arn:aws:ecs:us-west-1:123:task/cluster/xyz789"]
    }
    mock_ecs.describe_tasks.return_value = {
        "tasks": [
            {
                "containers": [
                    {
                        "environment": [
                            {
                                "name": "SESSION_ID",
                                "value": consumer_session_id,
                            }  # Consumer session is running
                        ]
                    }
                ]
            }
        ]
    }

    # Mock boto3 and settings
    with patch("backend.app.features.worker.service.boto3") as mock_boto3, patch(
        "backend.app.features.worker.service._redis", return_value=mock_redis
    ), patch("backend.app.features.worker.service.settings") as mock_settings:
        mock_settings.LOCAL_DEV = False
        mock_settings.AWS_REGION = "us-west-1"
        mock_settings.CLUSTER = "test-cluster"
        mock_boto3.client.return_value = mock_ecs

        # Run the sync
        result = await sync_pool_with_ecs()

        # Verify the warm runner was NOT removed
        assert (
            mock_redis.srem.call_count == 0
        ), "Warm runner should not have been removed!"
        assert (
            result["removed_in_use"] == 0
        ), "Should not have removed any in-use runners"

        # Verify mapping was checked
        mock_redis.get.assert_called_with(f"session_mapping:{warm_runner['sessionId']}")

        print("✅ Test passed! Warm runner with mapped consumer session was preserved.")


async def test_sync_removes_truly_stale():
    """Test that sync does remove warm runners that have no running sessions."""

    # Mock data
    stale_runner = {
        "sessionId": "warm-stale-999",
        "taskArn": "arn:aws:ecs:us-west-1:123:task/cluster/stale123",
        "other": "data",
    }

    # Mock Redis client
    mock_redis = AsyncMock()

    # Mock warm pool in-use set containing stale runner
    mock_redis.smembers.return_value = [json.dumps(stale_runner)]

    # Mock no session mapping exists
    mock_redis.get.return_value = None

    # Mock no reverse mapping
    mock_redis.sismember.return_value = False

    # Mock the Redis remove operation
    mock_redis.srem = AsyncMock(return_value=1)

    # Mock ECS client - no tasks running
    mock_ecs = Mock()
    mock_ecs.list_tasks.return_value = {"taskArns": []}

    # Mock boto3 and settings
    with patch("backend.app.features.worker.service.boto3") as mock_boto3, patch(
        "backend.app.features.worker.service._redis", return_value=mock_redis
    ), patch("backend.app.features.worker.service.settings") as mock_settings:
        mock_settings.LOCAL_DEV = False
        mock_settings.AWS_REGION = "us-west-1"
        mock_settings.CLUSTER = "test-cluster"
        mock_boto3.client.return_value = mock_ecs

        # Run the sync
        result = await sync_pool_with_ecs()

        # Verify the stale runner WAS removed
        assert mock_redis.srem.call_count == 1, "Stale runner should have been removed!"
        assert result["removed_in_use"] == 1, "Should have removed 1 in-use runner"

        print("✅ Test passed! Stale warm runner was correctly removed.")


async def main():
    print("Running sync_pool_with_ecs fix tests...\n")

    await test_sync_with_mapped_sessions()
    print()
    await test_sync_removes_truly_stale()

    print("\n🎉 All tests passed! The fix correctly handles session ID mismatches.")


if __name__ == "__main__":
    asyncio.run(main())
