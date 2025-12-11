#!/usr/bin/env python3
"""
Debug script to check run artifacts in the database.
Usage: python debug_run_artifacts.py <run_id>
"""

import os
import sys

from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

# Load environment variables
load_dotenv(os.path.join(os.path.dirname(__file__), "../backend/.env"))


def check_run_artifacts(run_id):
    # Get database URL
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        print("❌ DATABASE_URL not found in environment")
        return

    print(f"🔍 Checking database artifacts for run: {run_id}")
    print("-" * 60)

    # Create database connection
    engine = create_engine(database_url)
    Session = sessionmaker(bind=engine)

    with Session() as session:
        # Get run information
        run_query = text(
            """
            SELECT
                id,
                status,
                created_at,
                ended_at,
                artefacts_url,
                logs_url,
                network_url,
                frames_url,
                timeline_url,
                rrweb_url,
                duration_ms,
                platform_error
            FROM runs
            WHERE id = :run_id
        """
        )

        result = session.execute(run_query, {"run_id": run_id}).fetchone()

        if not result:
            print(f"❌ Run not found: {run_id}")
            return

        print("📊 Run Information:")
        print(f"  • Status: {result.status}")
        print(f"  • Created: {result.created_at}")
        print(f"  • Ended: {result.ended_at}")
        print(
            f"  • Duration: {result.duration_ms}ms"
            if result.duration_ms
            else "  • Duration: N/A"
        )

        if result.platform_error:
            print(f"  • Platform Error: {result.platform_error}")

        print("\n📁 Artifact URLs:")
        urls = {
            "Artifacts": result.artefacts_url,
            "Logs": result.logs_url,
            "Network": result.network_url,
            "Frames": result.frames_url,
            "Timeline": result.timeline_url,
            "RRWeb": result.rrweb_url,
        }

        for name, url in urls.items():
            if url:
                print(f"  ✅ {name}: {url}")
            else:
                print(f"  ❌ {name}: Not set")

        # Get step results
        steps_query = text(
            """
            SELECT
                action_id,
                "order",
                verb,
                status,
                description,
                error_message,
                duration_ms
            FROM step_results
            WHERE run_id = :run_id
            ORDER BY "order"
        """
        )

        steps = session.execute(steps_query, {"run_id": run_id}).fetchall()

        print(f"\n📋 Step Results ({len(steps)} steps):")
        for step in steps[:10]:  # Show first 10 steps
            status_icon = "✅" if step.status == "passed" else "❌"
            print(
                f"  {status_icon} Step {step.order}: {step.verb or 'N/A'} - {step.action_id}"
            )
            if step.error_message:
                print(f"     Error: {step.error_message[:100]}...")

        if len(steps) > 10:
            print(f"  ... and {len(steps) - 10} more steps")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: python debug_run_artifacts.py <run_id>")
        sys.exit(1)

    run_id = sys.argv[1]
    check_run_artifacts(run_id)
