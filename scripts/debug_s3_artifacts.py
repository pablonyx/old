#!/usr/bin/env python3
"""
Debug script to check S3 artifacts for a given run ID.
Usage: python debug_s3_artifacts.py <run_id>
"""

import os
import sys

import boto3
from dotenv import load_dotenv

# Load environment variables
load_dotenv(os.path.join(os.path.dirname(__file__), "../backend/.env"))


def check_s3_artifacts(run_id):
    # Get AWS credentials from environment
    aws_access_key = os.getenv("AWS_ACCESS_KEY_ID")
    aws_secret_key = os.getenv("AWS_SECRET_ACCESS_KEY")
    aws_region = os.getenv("AWS_REGION", "us-west-1")
    s3_bucket = os.getenv("S3_BUCKET", "keystone-runs-prod")

    if not aws_access_key or not aws_secret_key:
        print("❌ AWS credentials not found in environment")
        return

    print(f"🔍 Checking S3 artifacts for run: {run_id}")
    print(f"📦 Bucket: {s3_bucket}")
    print(f"🌍 Region: {aws_region}")
    print("-" * 60)

    # Create S3 client
    s3 = boto3.client(
        "s3",
        region_name=aws_region,
        aws_access_key_id=aws_access_key,
        aws_secret_access_key=aws_secret_key,
    )

    prefix = f"runs/{run_id}/"

    try:
        # List all objects with the run prefix
        paginator = s3.get_paginator("list_objects_v2")
        page_iterator = paginator.paginate(Bucket=s3_bucket, Prefix=prefix)

        all_objects = []
        for page in page_iterator:
            if "Contents" in page:
                all_objects.extend(page["Contents"])

        if not all_objects:
            print(f"❌ No objects found with prefix: {prefix}")
            print("\nPossible issues:")
            print("1. Run hasn't completed uploading artifacts yet")
            print("2. SESSION_ID doesn't match run_id")
            print("3. Upload failed during runner execution")
            return

        print(f"✅ Found {len(all_objects)} objects in S3\n")

        # Organize by type
        screenshots = []
        frames = []
        other_files = []

        for obj in all_objects:
            key = obj["Key"]
            size = obj["Size"]
            last_modified = obj["LastModified"]

            if "/screenshots/" in key:
                screenshots.append((key, size, last_modified))
            elif "/frames/" in key:
                frames.append((key, size, last_modified))
            else:
                other_files.append((key, size, last_modified))

        # Display organized results
        if other_files:
            print("📄 Core Files:")
            for key, size, modified in sorted(other_files):
                rel_key = key.replace(prefix, "")
                print(f"  • {rel_key:<40} {size:>10,} bytes  {modified}")

        if screenshots:
            print(f"\n📸 Screenshots ({len(screenshots)} files):")
            for key, size, modified in sorted(screenshots)[:10]:  # Show first 10
                rel_key = key.replace(prefix, "")
                print(f"  • {rel_key:<40} {size:>10,} bytes , {modified}")
            if len(screenshots) > 10:
                print(f"  ... and {len(screenshots) - 10} more")

        if frames:
            print(f"\n🎬 Frames ({len(frames)} files):")
            print(f"  • First frame: {frames[0][0].replace(prefix, '')}")
            print(f"  • Last frame: {frames[-1][0].replace(prefix, '')}")
            print(f"  • Total size: {sum(f[1] for f in frames):,} bytes")

        # Check for specific expected files
        print("\n🔍 Checking expected files:")
        expected_files = [
            "manifest.json",
            "console.ndjson.gz",
            "network.har.gz",
            "rrweb.ndjson.gz",
            "timeline.json",
        ]

        for expected in expected_files:
            full_key = prefix + expected
            exists = any(obj["Key"] == full_key for obj in all_objects)
            status = "✅" if exists else "❌"
            print(f"  {status} {expected}")

    except Exception as e:
        print(f"❌ Error accessing S3: {e}")
        print(f"   Error type: {type(e).__name__}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: python debug_s3_artifacts.py <run_id>")
        sys.exit(1)

    run_id = sys.argv[1]
    check_s3_artifacts(run_id)
