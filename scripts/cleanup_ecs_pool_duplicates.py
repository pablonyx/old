#!/usr/bin/env python3
"""
Script to clean up duplicate entries in ecs:pool Redis sorted set.

This fixes the warm pool discrepancy issue where the same task_arn
appears multiple times in ecs:pool, causing inflated runner counts.
"""

import asyncio
import json
import logging
from collections import defaultdict
from typing import Dict, List, Tuple

import redis.asyncio as redis

# Configure logging
logging.basicConfig(
    level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s"
)
logger = logging.getLogger(__name__)


async def get_redis_client(redis_url: str = "redis://localhost:6379") -> redis.Redis:
    """Get Redis client."""
    return await redis.from_url(redis_url, decode_responses=True)


async def analyze_ecs_pool(
    redis_client: redis.Redis,
) -> Dict[str, List[Tuple[str, float]]]:
    """Analyze ecs:pool for duplicates."""
    logger.info("Analyzing ecs:pool for duplicates...")

    # Get all items with scores
    items = await redis_client.zrange("ecs:pool", 0, -1, withscores=True)

    # Group by task_arn
    task_arn_groups = defaultdict(list)

    for item_json, score in items:
        try:
            item = json.loads(item_json)
            task_arn = item.get("task_arn")
            if task_arn:
                task_arn_groups[task_arn].append((item_json, score))
        except json.JSONDecodeError:
            logger.warning(f"Failed to decode item: {item_json}")

    # Find duplicates
    duplicates = {
        task_arn: entries
        for task_arn, entries in task_arn_groups.items()
        if len(entries) > 1
    }

    logger.info(f"Total unique task_arns: {len(task_arn_groups)}")
    logger.info(f"Task_arns with duplicates: {len(duplicates)}")

    for task_arn, entries in duplicates.items():
        logger.info(f"  {task_arn}: {len(entries)} entries")

    return duplicates


async def cleanup_duplicates(
    redis_client: redis.Redis,
    duplicates: Dict[str, List[Tuple[str, float]]],
    dry_run: bool = True,
) -> int:
    """Remove duplicate entries, keeping only the most recent one."""
    total_removed = 0

    for task_arn, entries in duplicates.items():
        # Sort by score (timestamp) to keep the most recent
        entries_sorted = sorted(entries, key=lambda x: x[1], reverse=True)

        # Keep the first (most recent) and remove the rest
        to_remove = entries_sorted[1:]

        logger.info(f"\nProcessing {task_arn}:")
        logger.info(f"  Keeping entry with timestamp: {entries_sorted[0][1]}")

        for item_json, score in to_remove:
            logger.info(f"  Removing entry with timestamp: {score}")
            if not dry_run:
                removed = await redis_client.zrem("ecs:pool", item_json)
                if removed:
                    total_removed += 1
                    logger.info("    ✓ Removed successfully")
                else:
                    logger.warning("    ✗ Failed to remove")
            else:
                logger.info("    [DRY RUN] Would remove")
                total_removed += 1

    return total_removed


async def compare_pool_counts(redis_client: redis.Redis):
    """Compare legacy pool vs new pool counts."""
    logger.info("\nComparing pool counts...")

    # Legacy pool
    idle_count = await redis_client.llen("warm_pool:idle")
    in_use_count = await redis_client.scard("warm_pool:in_use")
    legacy_total = idle_count + in_use_count

    # New pool
    ecs_pool_items = await redis_client.zrange("ecs:pool", 0, -1)
    new_total = len(ecs_pool_items)

    # Count leased vs idle in new pool
    leased_count = 0
    for item_json in ecs_pool_items:
        try:
            item = json.loads(item_json)
            if item.get("leased", False):
                leased_count += 1
        except json.JSONDecodeError:
            pass

    new_idle = new_total - leased_count

    logger.info(
        f"Legacy system: {legacy_total} total ({idle_count} idle, {in_use_count} in_use)"
    )
    logger.info(
        f"New system: {new_total} total ({new_idle} idle, {leased_count} leased)"
    )
    logger.info(f"DISCREPANCY: {new_total - legacy_total} runners")


async def main():
    """Main function."""
    import argparse

    parser = argparse.ArgumentParser(
        description="Clean up duplicate entries in ecs:pool"
    )
    parser.add_argument(
        "--redis-url", default="redis://localhost:6379", help="Redis URL"
    )
    parser.add_argument(
        "--execute",
        action="store_true",
        help="Actually remove duplicates (default is dry run)",
    )
    args = parser.parse_args()

    redis_client = await get_redis_client(args.redis_url)

    try:
        # Show current state
        await compare_pool_counts(redis_client)

        # Analyze duplicates
        duplicates = await analyze_ecs_pool(redis_client)

        if duplicates:
            # Clean up
            removed = await cleanup_duplicates(
                redis_client, duplicates, dry_run=not args.execute
            )

            if args.execute:
                logger.info(f"\n✓ Removed {removed} duplicate entries")
                # Show new state
                await compare_pool_counts(redis_client)
            else:
                logger.info(f"\n[DRY RUN] Would remove {removed} duplicate entries")
                logger.info("Run with --execute to actually remove duplicates")
        else:
            logger.info("\n✓ No duplicates found!")

    finally:
        await redis_client.close()


if __name__ == "__main__":
    asyncio.run(main())
