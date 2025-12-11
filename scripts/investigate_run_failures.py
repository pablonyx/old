#!/usr/bin/env python3
"""Script to investigate recent run failures in the database"""

import os
from datetime import datetime

import psycopg2

# Database connection
DB_URL = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/keystone_dev"
)

try:
    conn = psycopg2.connect(DB_URL)
    cur = conn.cursor()
    print("✓ Database connection successful\n")
except Exception as e:
    print(f"✗ Failed to connect to database: {e}")
    exit(1)

# Check recent runs
print("=== Recent Test Runs (last 48 hours) ===")
cur.execute(
    """
    SELECT
        tr.id,
        tr.status,
        tr.created_at,
        tr.started_at,
        tr.ended_at,
        tr.error_message,
        tc.name as test_name,
        EXTRACT(EPOCH FROM (tr.ended_at - tr.started_at))/60 as duration_minutes
    FROM runs tr
    LEFT JOIN test_cases tc ON tr.test_id = tc.id
    WHERE tr.created_at > NOW() - INTERVAL '48 hours'
    ORDER BY tr.created_at DESC
    LIMIT 20
"""
)

runs = cur.fetchall()
print(f"Total runs in last 48 hours: {len(runs)}")

failed_runs = []
queued_timeout_runs = []

print("\nRun Details:")
for run in runs:
    run_id, status, created, started, ended, error, test_name, duration = run
    print(f"\n  Run ID: {run_id}")
    print(f"  Test: {test_name or 'Unknown'}")
    print(f"  Status: {status}")
    print(f"  Created: {created}")
    print(f"  Started: {started}")
    print(f"  Ended: {ended}")

    if duration:
        print(f"  Duration: {duration:.1f} minutes")

    if error:
        print(f"  Error: {error[:100]}...")

    # Check for 25-minute failures
    if status == "failed" and duration and 24 <= duration <= 26:
        failed_runs.append((run_id, test_name, duration, error))

    # Check for queued timeout
    if started is None and created:
        time_in_queue = (datetime.now(created.tzinfo) - created).total_seconds() / 60
        if time_in_queue > 25:
            queued_timeout_runs.append((run_id, test_name, time_in_queue))

print(f"\n=== Runs that failed around 25 minutes: {len(failed_runs)} ===")
for run_id, test_name, duration, error in failed_runs:
    print(f"\n  Run {run_id} ({test_name})")
    print(f"  Duration: {duration:.1f} minutes")
    print(f"  Error: {error[:200] if error else 'No error message'}")

print(f"\n=== Runs stuck in queue > 25 minutes: {len(queued_timeout_runs)} ===")
for run_id, test_name, time_in_queue in queued_timeout_runs:
    print(f"\n  Run {run_id} ({test_name})")
    print(f"  Time in queue: {time_in_queue:.1f} minutes")

# Check suite runs
print("\n\n=== Recent Suite Runs (last 48 hours) ===")
cur.execute(
    """
    SELECT
        sr.id,
        sr.status,
        sr.created_at,
        sr.started_at,
        sr.ended_at,
        sr.error_message,
        s.name as suite_name,
        EXTRACT(EPOCH FROM (sr.ended_at - sr.started_at))/60 as duration_minutes
    FROM suite_runs sr
    LEFT JOIN suites s ON sr.suite_id = s.id
    WHERE sr.created_at > NOW() - INTERVAL '48 hours'
    ORDER BY sr.created_at DESC
    LIMIT 10
"""
)

suite_runs = cur.fetchall()
print(f"Total suite runs: {len(suite_runs)}")

for run in suite_runs:
    run_id, status, created, started, ended, error, suite_name, duration = run
    print(f"\n  Suite Run ID: {run_id}")
    print(f"  Suite: {suite_name or 'Unknown'}")
    print(f"  Status: {status}")
    if duration:
        print(f"  Duration: {duration:.1f} minutes")
    if error:
        print(f"  Error: {error[:100]}...")

# Check for patterns in step results
print("\n\n=== Failed Step Analysis (last 24 hours) ===")
cur.execute(
    """
    SELECT
        sr.error_type,
        sr.error_message,
        sr.step_type,
        COUNT(*) as count
    FROM step_results sr
    JOIN runs tr ON sr.run_id = tr.id
    WHERE tr.created_at > NOW() - INTERVAL '24 hours'
        AND sr.status = 'failed'
        AND sr.error_message IS NOT NULL
    GROUP BY sr.error_type, sr.error_message, sr.step_type
    ORDER BY count DESC
    LIMIT 10
"""
)

step_errors = cur.fetchall()
print("Common step failures:")
for error_type, error_msg, step_type, count in step_errors:
    print(f"\n  Step Type: {step_type}")
    print(f"  Error Type: {error_type}")
    print(f"  Error: {error_msg[:100] if error_msg else 'No message'}")
    print(f"  Count: {count}")

# Check Celery task metadata if stored
print("\n\n=== Checking for Celery Task Records ===")
cur.execute(
    """
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
    AND table_name LIKE '%task%' OR table_name LIKE '%celery%'
"""
)

task_tables = cur.fetchall()
print(f"Task-related tables found: {[t[0] for t in task_tables]}")

cur.close()
conn.close()
