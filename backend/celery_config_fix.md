# Celery Configuration Fix

The Celery output you're seeing is normal startup logging, but the deprecation warnings can be fixed by updating the configuration.

## Issue
The warnings are caused by deprecated environment variable names:
- `CELERY_RESULT_BACKEND` → should be `result_backend`
- `S3_REGION` → should be `s3_region`
- `S3_ENDPOINT_URL` → should be `s3_endpoint_url`
- `S3_BUCKET` → should be `s3_bucket`

## Solutions

### 1. Quick Fix - Suppress Warnings (Temporary)
Add to your shell or .env:
```bash
export CELERY_DEPRECATE_CAPITAL_KEYS=false
```

### 2. Proper Fix - Update Configuration
The code in `app/tasks/__init__.py` is already handling this correctly by setting the lowercase versions:
- Line 33: `celery_app.conf.broker_url = CELERY_BROKER_URL`
- Line 34: `celery_app.conf.result_backend = CELERY_RESULT_BACKEND`
- Lines 38-42: Setting s3_bucket, s3_region, s3_endpoint_url

The warnings appear because Celery is detecting the uppercase environment variables before the code converts them.

### 3. Clean Up Celery Output
To reduce the verbose Celery banner output, you can:
```bash
# Set log level to WARNING to hide INFO messages
export CELERY_LOG_LEVEL=WARNING

# Or run celery with quiet flag
celery -A backend.app.tasks worker --loglevel=warning
```

### 4. Run the Upgrade Command
As suggested in the warning:
```bash
cd backend
celery upgrade settings app/core/config.py
```

This will automatically update any deprecated settings in your configuration file.

## The Banner
The ASCII art banner with dashes and asterisks is Celery's way of showing it's running properly. This is normal and indicates:
- Worker is starting
- Configuration is loaded
- Tasks are discovered
- Queues are set up

This is not an error - it's Celery's startup confirmation.
