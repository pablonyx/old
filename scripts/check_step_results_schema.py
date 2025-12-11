#!/usr/bin/env python3
"""Check step_results table schema"""

import os

import psycopg2

DB_URL = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/keystone_dev"
)

conn = psycopg2.connect(DB_URL)
cur = conn.cursor()

# Check step_results table columns
cur.execute(
    """
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_name = 'step_results'
    ORDER BY ordinal_position
"""
)

print("step_results table columns:")
for col in cur.fetchall():
    print(f"  - {col[0]}: {col[1]}")

cur.close()
conn.close()
