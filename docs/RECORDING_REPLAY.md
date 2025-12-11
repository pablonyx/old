# Test Recording & Replay Functionality

This document explains the test recording and replay functionality that captures screenshots, network traffic, console logs, and timing data during test execution for debugging purposes.

## Overview

The system automatically records detailed execution data for both:
- **Studio mode** (live test creation/debugging)
- **Background execution** (automated test runs)

All recording happens transparently without affecting the existing Studio user experience.

## Architecture

### Data Flow
```
Test Execution → Runner Captures → S3 Storage → Backend APIs → Frontend Replay
```

### Storage Structure
```
s3://keystone-runs/runs/{run_id}/
├── manifest.json              # Index of all artifacts
├── console.ndjson.gz          # Console logs (gzipped)
├── network.har.gz             # Network traffic in HAR format (gzipped)
├── steps.ndjson.gz            # Step execution timing/metadata (gzipped)
└── screenshots/               # Screenshots directory
    ├── {step_id}-before.png   # Screenshot before action
    └── {step_id}-after.png    # Screenshot after action
```

## Recording Process

### 1. Runner Side (`runner/`)

#### `ctx.js` - Recording Context
- Captures screenshots before/after each action
- Tracks network requests/responses with HAR-compatible data
- Records console logs with timestamps
- Manages timing data for each step

#### `index.js` - Execution Integration
- Automatically captures "before" screenshots for visual steps (CLICK, TYPE, ELEMENT_CHECK)
- Captures "after" screenshots for all steps
- Records step start/end times
- Includes timing metadata in command responses

#### `agent.js` - S3 Upload
- Compresses all data using gzip
- Uploads to structured S3 paths on runner shutdown
- Creates manifest file with metadata

### 2. Backend Side (`backend/app/features/runs/`)

#### New Schemas (`schemas.py`)
- `ReplayManifest` - Complete replay session metadata
- `StepReplayData` - Individual step recording data
- `ScreenshotInfo` - Screenshot URL information
- `NetworkEntry` - Network request metadata
- `ConsoleEntry` - Console log entry

#### Service Layer (`service.py`)
- `get_replay_manifest()` - Fetches and parses S3 manifest
- `get_screenshot_url()` - Generates pre-signed URLs for screenshots
- `get_network_stream()` - Streams HAR data from S3
- `get_console_stream()` - Streams console logs from S3

#### API Endpoints (`endpoints.py`)
- `GET /{run_id}/replay/manifest` - Replay session metadata
- `GET /{run_id}/replay/screenshot/{step_id}/{timing}` - Individual screenshots
- `GET /{run_id}/replay/network` - HAR network data
- `GET /{run_id}/replay/console` - Console logs

## Configuration

### Environment Variables
```bash
# S3 Configuration
S3_BUCKET=keystone-runs
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=your_access_key
AWS_SECRET_ACCESS_KEY=your_secret_key
```

### Docker Compose
```yaml
runner:
  environment:
    - S3_BUCKET=${S3_BUCKET:-keystone-runs}
    - AWS_REGION=${AWS_REGION:-us-east-1}
    - AWS_ACCESS_KEY_ID=${AWS_ACCESS_KEY_ID}
    - AWS_SECRET_ACCESS_KEY=${AWS_SECRET_ACCESS_KEY}
```

## API Usage

### Get Replay Manifest
```bash
curl -X GET "/api/v1/runs/{run_id}/replay/manifest"
```

Response:
```json
{
  "runId": "run-123",
  "recordedAt": "2024-01-15T10:30:00Z",
  "stepsCount": 5,
  "steps": [
    {
      "stepId": "step-1",
      "actionId": "action-1",
      "type": "CLICK",
      "status": "completed",
      "startTime": "2024-01-15T10:30:01Z",
      "endTime": "2024-01-15T10:30:02Z",
      "duration": 1000,
      "screenshots": {
        "stepId": "step-1",
        "beforeUrl": "https://s3.../step-1-before.png",
        "afterUrl": "https://s3.../step-1-after.png"
      }
    }
  ],
  "consoleUrl": "s3://bucket/runs/run-123/console.ndjson.gz",
  "networkUrl": "s3://bucket/runs/run-123/network.har.gz",
  "screenshotsBaseUrl": "s3://bucket/runs/run-123/screenshots/"
}
```

### Get Screenshot
```bash
curl -X GET "/api/v1/runs/{run_id}/replay/screenshot/{step_id}/after"
```
Returns 302 redirect to pre-signed S3 URL.

### Get Network Data
```bash
curl -X GET "/api/v1/runs/{run_id}/replay/network"
```
Returns HAR file content.

### Get Console Logs
```bash
curl -X GET "/api/v1/runs/{run_id}/replay/console"
```
Returns NDJSON console log data.

## Data Formats

### HAR (HTTP Archive)
Network requests are stored in standard HAR format:
```json
{
  "log": {
    "version": "1.2",
    "creator": {"name": "Keystone", "version": "1.0"},
    "entries": [
      {
        "startedDateTime": "2024-01-15T10:30:01.000Z",
        "time": 150,
        "request": {
          "method": "GET",
          "url": "https://example.com/api/data",
          "headers": [{"name": "Accept", "value": "application/json"}]
        },
        "response": {
          "status": 200,
          "statusText": "OK",
          "headers": [{"name": "Content-Type", "value": "application/json"}]
        }
      }
    ]
  }
}
```

### Console Logs (NDJSON)
```json
{"ts": "2024-01-15T10:30:01.000Z", "level": "info", "message": "Page loaded", "data": {}}
{"ts": "2024-01-15T10:30:02.000Z", "level": "error", "message": "Failed to load resource", "data": {"url": "script.js"}}
```

### Step Data (NDJSON)
```json
{"stepId": "step-1", "start": 1705315801000, "end": 1705315802000, "duration": 1000, "status": "completed", "screenshotBefore": "runs/run-123/screenshots/step-1-before.png", "screenshotAfter": "runs/run-123/screenshots/step-1-after.png"}
```

## Testing

Run the validation script:
```bash
python scripts/test_recording.py
```

This will:
1. Create a test run
2. Wait for completion
3. Validate all replay endpoints
4. Check S3 bucket structure

## Debugging

### Common Issues

1. **No artifacts uploaded**
   - Check S3 credentials and permissions
   - Verify bucket exists and is accessible
   - Check runner logs for upload errors

2. **Screenshots missing**
   - Verify Chrome/Playwright is properly configured
   - Check runner has sufficient memory for screenshots
   - Look for screenshot capture errors in logs

3. **Network data incomplete**
   - Ensure all request handlers are properly attached
   - Check for CORS issues affecting request capture
   - Verify HAR format generation

### Log Monitoring
```bash
# Runner logs
docker logs keystone-runner

# Backend logs
docker logs keystone-backend

# S3 upload status
grep "ARTIFACTS" runner_logs.txt
```

## Performance Considerations

- Screenshots are captured at viewport resolution (1440x900) for performance
- All data is gzipped before S3 upload
- Network data uses request/response streaming to minimize memory usage
- Pre-signed URLs expire after 1 hour for security

## Future Enhancements

- [ ] Frontend replay viewer component
- [ ] Step-by-step visual replay
- [ ] Network waterfall visualization
- [ ] Console log filtering and search
- [ ] Artifact retention policies
- [ ] Performance metrics integration
