# Background Execution with Celery

This document explains how to run tests in the background using Celery workers.

## Overview

The backend uses Celery to manage asynchronous execution of test runs. When a user requests a test to run, we:

1. Create a Run record in the database with status = "queued"
2. Schedule a Celery task to execute the run
3. Return a response immediately with the Run details
4. Process the Run asynchronously in the background
5. Update the Run status and store results as they arrive

## Environment Variables

The following environment variables are required:

```
# Celery configuration
CELERY_BROKER_URL=redis://localhost:6379/0
CELERY_RESULT_BACKEND=redis://localhost:6379/0

# Background runner configuration
RUNNER_IMAGE=runner:latest
S3_BUCKET=keystone-runs
AWS_REGION=us-east-1

# AI healing configuration (optional)
AI_HEALING_ENABLED=true         # Enable AI-powered self-healing for failing tests (default: true)
RRWEB_DEBUG=false              # Enable rrweb recording debug logs (default: false)
```

## Development Setup

1. Start Redis:
   ```
   docker-compose up -d redis
   ```

2. Start Celery worker:
   ```
   cd backend
   celery -A backend.app.workers.worker worker -l info -Q runs
   ```

3. Start Celery beat (for scheduled tasks):
   ```
   cd backend
   celery -A backend.app.workers.beat beat -l info
   ```

4. Run the API:
   ```
   uvicorn backend.app.main:app --reload
   ```

Using `make` you can simply:
```
make worker
```

## Architecture

The background execution flow is:

```
API Request
  → endpoint.create_background_run()
  → service.schedule_run() → Run(QUEUED) in DB
  → run_executor.delay(run_id) → Celery task queued
  → 202 Accepted response to client

[Asynchronously]
Worker picks up task
  → run_executor(run_id)
  → compile_step() converts test steps to runner commands
  → run Docker container with headless browser
  → stream commands to container
  → update Run status & StepResults as they complete
  → create artifacts in S3
```

## Observability

- Run logs stored in S3 bucket: `{S3_BUCKET}/{run_id}/logs.ndjson`
- Network events stored in S3 bucket: `{S3_BUCKET}/{run_id}/network.ndjson`
- Celery task status: `celery -A backend.app.workers.worker status`
- Prometheus metrics at `/metrics` endpoint (if `ENABLE_METRICS=true`)

## API Endpoints

- `POST /api/v1/runs/background?test_id={id}` - Schedule a run for background execution
- `GET /api/v1/runs/{id}` - Get run status and results
- `GET /api/v1/runs/{id}/logs` - Stream run logs from S3
- `GET /api/v1/runs/{id}/network` - Stream network events from S3
