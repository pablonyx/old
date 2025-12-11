# Redis-Based Auth Context Caching

## Overview

The auth context caching system has been upgraded to use Redis for improved performance and scalability. Instead of querying the database for auth contexts, the system now stores encrypted auth contexts in Redis with automatic TTL expiration.

## Benefits

- **Faster Access**: Sub-millisecond lookups vs database queries
- **Automatic Expiration**: Redis TTL automatically removes stale contexts
- **Encryption**: All auth data is encrypted using Fernet symmetric encryption
- **Environment Isolation**: Contexts are stored per org/auth-module/environment
- **Easy Invalidation**: Can clear specific auth modules or all contexts

## Configuration

Add these environment variables:

```bash
# Auth context TTL in hours (default: 24)
AUTH_CONTEXT_TTL_HOURS=24

# Optional: Custom encryption key for auth contexts
# If not set, falls back to JWT_SECRET-based key
AUTH_CONTEXT_ENCRYPTION_KEY=<base64-encoded-fernet-key>
```

To generate a new encryption key:
```python
from cryptography.fernet import Fernet
print(Fernet.generate_key().decode())
```

## Redis Key Structure

```
auth_context:{org_id}:{auth_module_slug}:{environment}
```

Example: `auth_context:123:login-flow:production`

## How It Works

1. **Saving Context**: When `AUTH_SAVE_CONTEXT` executes successfully:
   - Context saved to database (for audit trail)
   - Context encrypted and saved to Redis with TTL

2. **Retrieving Context**: When a test needs auth:
   - Check Redis first (fast path)
   - Fall back to database if not in Redis
   - Add to Redis if found in database

3. **Invalidation**: Auth contexts are invalidated when:
   - TTL expires (automatic)
   - Auth module is updated
   - Manual invalidation via API

## Migration

To migrate existing auth contexts from database to Redis:

```bash
cd /path/to/platform
python scripts/migrate_auth_contexts_to_redis.py
```

The script will:
- Find all auth contexts from the last 30 days
- Calculate remaining TTL for each
- Migrate non-expired contexts to Redis
- Report migration statistics

## API Usage

### Invalidate Auth Context Cache

```python
from backend.app.features.runs.service import invalidate_auth_context_cache

# Invalidate all contexts for an auth module
await invalidate_auth_context_cache(db, auth_module_id=123)
```

## Monitoring

Check Redis for auth context keys:

```bash
# Connect to Redis
redis-cli

# List all auth context keys
KEYS auth_context:*

# Check TTL of a specific key
TTL auth_context:123:login-flow:production

# Get key info (encrypted)
GET auth_context:123:login-flow:production
```

## Troubleshooting

### Context Not Being Reused

1. Check Redis connectivity
2. Verify encryption key is consistent
3. Check TTL hasn't expired
4. Ensure environment names match

### Migration Issues

- Ensure Redis is accessible
- Check for JSON parsing errors in old contexts
- Verify encryption key is set correctly

## Future Enhancements

- [ ] Per-environment TTL configuration
- [ ] Metrics for cache hit/miss rates
- [ ] API endpoint for manual cache management
- [ ] Webhook for auth module updates to auto-invalidate
