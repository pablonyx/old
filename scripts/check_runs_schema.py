#!/usr/bin/env python3
"""Check runs table schema"""

import os

import psycopg2

DB_URL = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/keystone_dev"
)

conn = psycopg2.connect(DB_URL)
cur = conn.cursor()

# Check runs table columns
cur.execute(
    """
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_name = 'runs'
    ORDER BY ordinal_position
"""
)

print("Runs table columns:")
for col in cur.fetchall():
    print(f"  - {col[0]}: {col[1]}")

# Check recent runs
print("\n\nSample runs:")
cur.execute("SELECT * FROM runs ORDER BY created_at DESC LIMIT 5")
cols = [desc[0] for desc in cur.description]
print(f"Columns: {cols}")

for row in cur.fetchall():
    print(f"\nRun ID: {row[0]}")
    for i, col in enumerate(cols):
        if row[i] is not None and col not in ["id"]:
            print(f"  {col}: {row[i]}")

cur.close()
conn.close()
