#!/usr/bin/env python3
"""
Test connections to AWS ElastiCache Redis and RDS PostgreSQL
"""
import os
import sys
from urllib.parse import urlparse

import psycopg2
import redis


def test_redis_connection(redis_url):
    """Test Redis connection"""
    print("🔍 Testing Redis connection...")
    print(f"   URL: {redis_url}")

    try:
        # Parse Redis URL
        parsed = urlparse(redis_url)
        host = parsed.hostname
        port = parsed.port or 6379
        db = int(parsed.path.lstrip("/")) if parsed.path else 0

        # Connect to Redis
        r = redis.Redis(host=host, port=port, db=db, decode_responses=True)

        # Test basic operations
        r.ping()
        print("✅ Redis PING successful")

        # Set and get a test value
        r.set("test:connection", "success")
        value = r.get("test:connection")
        print(f"✅ Redis SET/GET test: {value}")

        # Clean up
        r.delete("test:connection")

        # Get some info
        info = r.info()
        print(f"✅ Redis version: {info['redis_version']}")
        print(f"✅ Connected clients: {info['connected_clients']}")
        print(f"✅ Used memory: {info['used_memory_human']}")

        return True

    except Exception as e:
        print(f"❌ Redis connection failed: {e}")
        return False


def test_postgres_connection(database_url):
    """Test PostgreSQL connection"""
    print("\n🔍 Testing PostgreSQL connection...")
    print(f"   URL: {database_url.replace(urlparse(database_url).password, '***')}")

    try:
        # Connect to PostgreSQL
        conn = psycopg2.connect(database_url)
        cur = conn.cursor()

        # Test basic query
        cur.execute("SELECT version()")
        version = cur.fetchone()[0]
        print(f"✅ PostgreSQL version: {version}")

        # Test current database
        cur.execute("SELECT current_database()")
        db_name = cur.fetchone()[0]
        print(f"✅ Connected to database: {db_name}")

        # Test table creation
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS connection_test (
                id SERIAL PRIMARY KEY,
                message TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """
        )
        conn.commit()
        print("✅ Table creation test successful")

        # Test insert
        cur.execute(
            "INSERT INTO connection_test (message) VALUES (%s) RETURNING id",
            ("Test connection successful",),
        )
        test_id = cur.fetchone()[0]
        conn.commit()
        print(f"✅ Insert test successful (ID: {test_id})")

        # Clean up
        cur.execute("DROP TABLE connection_test")
        conn.commit()
        print("✅ Cleanup successful")

        # Close connection
        cur.close()
        conn.close()

        return True

    except Exception as e:
        print(f"❌ PostgreSQL connection failed: {e}")
        return False


def main():
    """Main test function"""
    print("🚀 AWS Infrastructure Connection Test")
    print("=====================================\n")

    # Get connection strings from environment or use production values
    redis_url = os.getenv(
        "REDIS_URL",
        "redis://keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com:6379/0",
    )
    database_url = os.getenv(
        "DATABASE_URL",
        "postgresql://postgres:w6gnVSKUoc9xpK43a3Fo@keystone-postgres.cvucye2o8c87.us-west-1.rds.amazonaws.com:5432/keystone",
    )

    # Test connections
    redis_ok = test_redis_connection(redis_url)
    postgres_ok = test_postgres_connection(database_url)

    # Summary
    print("\n📊 Test Summary")
    print("===============")
    print(f"Redis:      {'✅ PASS' if redis_ok else '❌ FAIL'}")
    print(f"PostgreSQL: {'✅ PASS' if postgres_ok else '❌ FAIL'}")

    if redis_ok and postgres_ok:
        print("\n🎉 All connections successful!")
        return 0
    else:
        print(
            "\n⚠️  Some connections failed. Check your security groups and network configuration."
        )
        return 1


if __name__ == "__main__":
    sys.exit(main())
