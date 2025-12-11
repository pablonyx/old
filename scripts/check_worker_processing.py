#!/usr/bin/env python3
"""Check what's happening with worker processing"""

import os

import psycopg2

DB_URL = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/keystone_dev"
)

conn = psycopg2.connect(DB_URL)
cur = conn.cursor()

# Check runs that started but took too long
print("=== Analyzing Run Processing Times ===\n")

cur.execute(
    """
    SELECT
        r.id,
        r.status,
        r.created_at,
        r.started_at,
        r.ended_at,
        r.runner_task_arn,
        EXTRACT(EPOCH FROM (r.started_at - r.created_at))/60 as queue_minutes,
        EXTRACT(EPOCH FROM (r.ended_at - r.started_at))/60 as run_minutes,
        r.duration_ms,
        tv.id as version_id,
        tc.name as test_name
    FROM runs r
    LEFT JOIN test_versions tv ON r.test_version_id = tv.id
    LEFT JOIN test_cases tc ON tv.test_id = tc.id
    WHERE r.created_at > NOW() - INTERVAL '24 hours'
        AND r.started_at IS NOT NULL
    ORDER BY r.created_at DESC
    LIMIT 20
"""
)

runs = cur.fetchall()
print(f"Runs that started in last 24h: {len(runs)}\n")

for run in runs:
    (
        run_id,
        status,
        created,
        started,
        ended,
        task_arn,
        queue_min,
        run_min,
        duration_ms,
        version,
        test,
    ) = run
    print(f"Run {run_id[:8]} ({test or 'Unknown'})")
    print(f"  Status: {status}")
    print(f"  Queue time: {queue_min:.1f} min")
    if run_min:
        print(f"  Run time: {run_min:.1f} min")
    if duration_ms:
        print(f"  Duration MS: {duration_ms} ({duration_ms/1000:.1f}s)")
    if task_arn:
        print(f"  Task ARN: ...{task_arn[-20:]}")
    print()

# Check step execution patterns
print("\n=== Step Execution Analysis ===")

cur.execute(
    """
    SELECT
        r.id,
        COUNT(sr.id) as total_steps,
        COUNT(CASE WHEN sr.status = 'success' THEN 1 END) as completed_steps,
        COUNT(CASE WHEN sr.status = 'failed' THEN 1 END) as failed_steps,
        MIN(sr.started_at) as first_step_start,
        MAX(sr.ended_at) as last_step_end,
        EXTRACT(EPOCH FROM (MAX(sr.ended_at) - MIN(sr.started_at)))/60 as step_execution_minutes
    FROM runs r
    LEFT JOIN step_results sr ON r.id = sr.run_id
    WHERE r.created_at > NOW() - INTERVAL '24 hours'
        AND r.started_at IS NOT NULL
    GROUP BY r.id
    HAVING COUNT(sr.id) > 0
    ORDER BY r.created_at DESC
    LIMIT 10
"""
)

step_data = cur.fetchall()
print("Step execution patterns:")
for run_id, total, completed, failed, _first_start, _last_end, exec_min in step_data:
    print(f"\nRun {run_id[:8]}")
    print(f"  Steps: {total} total, {completed} completed, {failed} failed")
    if exec_min:
        print(f"  Step execution time: {exec_min:.1f} minutes")

# Check for runner task issues
print("\n\n=== Runner Task Analysis ===")

cur.execute(
    """
    SELECT
        runner_task_arn,
        COUNT(*) as run_count,
        AVG(EXTRACT(EPOCH FROM (ended_at - started_at))/60) as avg_runtime_minutes
    FROM runs
    WHERE created_at > NOW() - INTERVAL '24 hours'
        AND runner_task_arn IS NOT NULL
        AND started_at IS NOT NULL
    GROUP BY runner_task_arn
    ORDER BY run_count DESC
"""
)

task_data = cur.fetchall()
print(f"Unique runner tasks: {len(task_data)}")
for task_arn, count, avg_runtime in task_data:
    if task_arn:
        print(f"  Task ...{task_arn[-30:]}: {count} runs, avg {avg_runtime:.1f} min")

# Check recent failed runs in detail
print("\n\n=== Recent Failed Run Details ===")

cur.execute(
    """
    SELECT
        r.id,
        r.status,
        r.started_at,
        r.ended_at,
        sr.verb,
        sr.status as step_status,
        sr.error_message,
        sr.started_at as step_start,
        sr.ended_at as step_end
    FROM runs r
    LEFT JOIN step_results sr ON r.id = sr.run_id
    WHERE r.created_at > NOW() - INTERVAL '12 hours'
        AND r.status = 'failed'
    ORDER BY r.created_at DESC, sr."order"
    LIMIT 50
"""
)

failed_details = cur.fetchall()
current_run = None
for row in failed_details:
    run_id = row[0]
    if run_id != current_run:
        current_run = run_id
        print(f"\n{'='*60}")
        print(f"Failed Run: {run_id}")
        if row[2] and row[3]:
            runtime = (row[3] - row[2]).total_seconds() / 60
            print(f"Total runtime: {runtime:.1f} minutes")

    if row[4]:  # Has step data
        step_time = None
        if row[7] and row[8]:
            step_time = (row[8] - row[7]).total_seconds()
        print(
            f"  Step {row[4]}: {row[5]} ({step_time:.1f}s)"
            if step_time
            else f"  Step {row[4]}: {row[5]}"
        )
        if row[6]:
            print(f"    Error: {row[6][:100]}")

cur.close()
conn.close()
