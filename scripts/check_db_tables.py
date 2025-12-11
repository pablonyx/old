#!/usr/bin/env python3
"""Check database tables"""

import os

import psycopg2

DB_URL = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/keystone_dev"
)

conn = psycopg2.connect(DB_URL)
cur = conn.cursor()

# List all tables
cur.execute(
    """
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_name
"""
)

tables = cur.fetchall()
print("Database tables:")
for table in tables:
    print(f"  - {table[0]}")

cur.close()
conn.close()
