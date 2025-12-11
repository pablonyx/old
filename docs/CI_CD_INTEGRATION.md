# Keystone CI/CD Integration Guide

Run your Keystone test suites as part of your CI/CD pipeline to automatically validate your staging deployments.

## Overview

Keystone provides multiple ways to integrate test suites into your CI/CD workflow:

- **GitHub Actions**: Native integration with GitHub workflows
- **CLI Tool**: Python script for any CI/CD platform
- **Direct API**: REST endpoints for custom integrations

All methods support:
- ✅ Dynamic base URL configuration (test against your staging environment)
- ✅ Real-time status updates
- ✅ Pass/fail exit codes for CI/CD pipeline control
- ✅ Detailed test results and logs

## Quick Start

### 1. Get Your API Key

1. Log in to your Keystone dashboard
2. Navigate to **Settings → API Keys**
3. Create a new API key with a descriptive name (e.g., "CI/CD Integration")
4. Store the API key securely in your CI/CD secrets

### 2. Find Your Suite ID

1. Go to **Suites** in your dashboard
2. Click on the suite you want to run
3. Copy the suite ID from the URL (e.g., `suites/123`)

## GitHub Actions Integration

### Basic Example

```yaml
name: E2E Tests

on:
  push:
    branches: [main, staging]
  pull_request:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v3

      # Your deployment steps here...

      - name: Run Keystone Tests
        uses: keystone-dev/keystone-suite-runner@v1
        with:
          api_key: ${{ secrets.KEYSTONE_API_KEY }}
          suite_id: 123  # Your suite ID
          base_url: https://staging.example.com
```

### Advanced Example with PR Comments

```yaml
name: E2E Tests with Keystone

on:
  push:
    branches: [main, staging]
  pull_request:
    branches: [main]

jobs:
  deploy-and-test:
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v3

      - name: Deploy to Staging
        id: deploy
        run: |
          # Your deployment logic here
          STAGING_URL=$(./deploy.sh staging)
          echo "url=$STAGING_URL" >> $GITHUB_OUTPUT

      - name: Run Keystone Test Suite
        id: keystone
        uses: keystone-dev/keystone-suite-runner@v1
        with:
          api_key: ${{ secrets.KEYSTONE_API_KEY }}
          suite_id: ${{ vars.KEYSTONE_SUITE_ID }}
          base_url: ${{ steps.deploy.outputs.url }}
          wait_timeout: 600  # 10 minutes

      - name: Comment PR with Results
        if: github.event_name == 'pull_request' && always()
        uses: actions/github-script@v6
        with:
          script: |
            const passed = '${{ steps.keystone.outputs.passed_tests }}';
            const failed = '${{ steps.keystone.outputs.failed_tests }}';
            const runUrl = '${{ steps.keystone.outputs.run_url }}';

            const icon = failed === '0' ? '✅' : '❌';

            github.rest.issues.createComment({
              issue_number: context.issue.number,
              owner: context.repo.owner,
              repo: context.repo.repo,
              body: `## ${icon} E2E Test Results\n\n` +
                    `✅ Passed: ${passed}\n` +
                    `❌ Failed: ${failed}\n\n` +
                    `[View detailed results](${runUrl})`
            });
```

### Action Inputs

| Input | Required | Default | Description |
|-------|----------|---------|-------------|
| `api_key` | ✅ | - | Your Keystone API key |
| `suite_id` | ✅ | - | Suite ID to run |
| `base_url` | ✅ | - | Base URL of your staging environment |
| `api_endpoint` | ❌ | https://api.keystone.dev | Keystone API endpoint |
| `wait_timeout` | ❌ | 600 | Maximum seconds to wait for completion |
| `environment_id` | ❌ | - | Environment ID to use (optional) |

### Action Outputs

| Output | Description |
|--------|-------------|
| `suite_run_id` | The ID of the suite run |
| `status` | Final status (completed/failed) |
| `passed_tests` | Number of passed tests |
| `failed_tests` | Number of failed tests |
| `run_url` | URL to view detailed results |

## CLI Tool Integration

### Installation

```bash
# Download the CLI tool
curl -O https://raw.githubusercontent.com/keystone-dev/platform/main/scripts/keystone-ci.py
chmod +x keystone-ci.py

# Install dependencies
pip install requests docopt
```

### Basic Usage

```bash
# Run a suite and wait for results
./keystone-ci.py run \
  --api-key=$KEYSTONE_API_KEY \
  --suite-id=123 \
  --base-url=https://staging.example.com

# Check status of an existing run
./keystone-ci.py status \
  --api-key=$KEYSTONE_API_KEY \
  --suite-run-id=abc123
```

### CI/CD Examples

#### Jenkins

```groovy
pipeline {
    agent any

    environment {
        KEYSTONE_API_KEY = credentials('keystone-api-key')
    }

    stages {
        stage('Deploy') {
            steps {
                script {
                    env.STAGING_URL = sh(
                        script: './deploy.sh staging',
                        returnStdout: true
                    ).trim()
                }
            }
        }

        stage('E2E Tests') {
            steps {
                sh '''
                    python keystone-ci.py run \
                        --suite-id=123 \
                        --base-url=${STAGING_URL} \
                        --output=text
                '''
            }
        }
    }
}
```

#### GitLab CI

```yaml
stages:
  - deploy
  - test

deploy:
  stage: deploy
  script:
    - ./deploy.sh staging
    - echo "STAGING_URL=$(cat staging-url.txt)" >> deploy.env
  artifacts:
    reports:
      dotenv: deploy.env

e2e-tests:
  stage: test
  dependencies:
    - deploy
  script:
    - |
      python keystone-ci.py run \
        --api-key=$KEYSTONE_API_KEY \
        --suite-id=$KEYSTONE_SUITE_ID \
        --base-url=$STAGING_URL \
        --ci-run-id=$CI_PIPELINE_ID \
        --branch=$CI_COMMIT_REF_NAME \
        --commit=$CI_COMMIT_SHA
```

#### CircleCI

```yaml
version: 2.1

jobs:
  deploy-and-test:
    docker:
      - image: cimg/python:3.9
    steps:
      - checkout

      - run:
          name: Deploy to Staging
          command: |
            ./deploy.sh staging
            echo "export STAGING_URL=$(cat staging-url.txt)" >> $BASH_ENV

      - run:
          name: Run Keystone Tests
          command: |
            pip install requests docopt
            python keystone-ci.py run \
              --api-key=$KEYSTONE_API_KEY \
              --suite-id=$KEYSTONE_SUITE_ID \
              --base-url=$STAGING_URL \
              --output=text
```

### CLI Options

```
Usage:
    keystone-ci.py run --api-key=<key> --suite-id=<id> --base-url=<url> [options]
    keystone-ci.py status --api-key=<key> --suite-run-id=<id> [options]

Options:
    --api-key=<key>         Keystone API key (or KEYSTONE_API_KEY env var)
    --suite-id=<id>         Suite ID to run
    --base-url=<url>        Base URL to run tests against
    --wait                  Wait for completion [default: true]
    --timeout=<seconds>     Max wait time [default: 600]
    --output=<format>       Output format: json, text, github [default: text]
    --ci-run-id=<id>       CI run ID for tracking
    --branch=<name>        Git branch name
    --commit=<sha>         Git commit SHA
```

## Direct API Integration

### Trigger a Suite Run

```bash
curl -X POST https://api.keystone.dev/api/v1/suites/{suite_id}/ci/trigger \
  -H "X-API-Key: YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "base_url": "https://staging.example.com",
    "ci_run_id": "github-actions-12345",
    "branch": "feature/new-ui",
    "commit": "abc123def"
  }'
```

Response:
```json
{
  "suite_run_id": "sr_abc123",
  "suite_name": "Critical User Flows",
  "status": "queued",
  "message": "Suite run queued successfully with 5 tests",
  "poll_url": "https://api.keystone.dev/api/v1/suites/ci/sr_abc123/status",
  "run_url": "https://app.keystone.dev/results/suite-runs/sr_abc123"
}
```

### Poll for Status

```bash
curl https://api.keystone.dev/api/v1/suites/ci/{suite_run_id}/status \
  -H "X-API-Key: YOUR_API_KEY"
```

Response:
```json
{
  "suite_run_id": "sr_abc123",
  "suite_name": "Critical User Flows",
  "status": "completed",
  "started_at": "2024-01-20T10:00:00Z",
  "ended_at": "2024-01-20T10:05:30Z",
  "duration_ms": 330000,
  "total_tests": 5,
  "passed_tests": 4,
  "failed_tests": 1,
  "running_tests": 0,
  "queued_tests": 0,
  "tests": [
    {
      "test_id": 1,
      "test_name": "User Login Flow",
      "test_slug": "user-login-flow",
      "status": "completed",
      "duration_ms": 45000,
      "steps_total": 8,
      "steps_passed": 8,
      "steps_failed": 0,
      "run_url": "https://app.keystone.dev/results/runs/r_xyz789"
    },
    {
      "test_id": 2,
      "test_name": "Checkout Process",
      "test_slug": "checkout-process",
      "status": "failed",
      "duration_ms": 62000,
      "error_message": "Element not found: button[data-testid='submit-order']",
      "steps_total": 12,
      "steps_passed": 10,
      "steps_failed": 1,
      "run_url": "https://app.keystone.dev/results/runs/r_def456"
    }
  ],
  "run_url": "https://app.keystone.dev/results/suite-runs/sr_abc123"
}
```

### Real-time Updates (SSE)

```javascript
const eventSource = new EventSource(
  'https://api.keystone.dev/api/v1/suites/ci/sr_abc123/stream',
  {
    headers: {
      'X-API-Key': 'YOUR_API_KEY'
    }
  }
);

eventSource.onmessage = (event) => {
  const data = JSON.parse(event.data);
  console.log('Test update:', data);
};
```

## Best Practices

### 1. Secure Your API Keys

- Never commit API keys to your repository
- Use your CI/CD platform's secrets management
- Rotate keys periodically
- Use separate keys for different environments

### 2. Set Appropriate Timeouts

- Default timeout is 600 seconds (10 minutes)
- Adjust based on your suite size:
  - Small suites (< 10 tests): 300 seconds
  - Medium suites (10-50 tests): 600 seconds
  - Large suites (> 50 tests): 1200 seconds

### 3. Handle Failures Gracefully

```yaml
- name: Run Tests
  id: tests
  continue-on-error: true
  uses: keystone-dev/keystone-suite-runner@v1
  with:
    api_key: ${{ secrets.KEYSTONE_API_KEY }}
    suite_id: 123
    base_url: ${{ steps.deploy.outputs.url }}

- name: Cleanup on Failure
  if: steps.tests.outcome == 'failure'
  run: |
    echo "Tests failed, running cleanup..."
    ./cleanup.sh
```

### 4. Use Environment Variables

Most CI/CD platforms support environment-specific variables:

```yaml
# GitHub Actions
suite_id: ${{ vars.KEYSTONE_SUITE_ID }}

# GitLab CI
suite_id: $KEYSTONE_SUITE_ID

# Jenkins
suite_id: ${env.KEYSTONE_SUITE_ID}
```

### 5. Parallel Test Execution

For faster feedback, split large suites:

```yaml
test-auth:
  runs-on: ubuntu-latest
  steps:
    - uses: keystone-dev/keystone-suite-runner@v1
      with:
        suite_id: ${{ vars.AUTH_SUITE_ID }}
        base_url: ${{ needs.deploy.outputs.url }}

test-checkout:
  runs-on: ubuntu-latest
  steps:
    - uses: keystone-dev/keystone-suite-runner@v1
      with:
        suite_id: ${{ vars.CHECKOUT_SUITE_ID }}
        base_url: ${{ needs.deploy.outputs.url }}
```

## Troubleshooting

### Common Issues

#### API Key Authentication Failed
```
Error: 401 Unauthorized
```
**Solution**: Verify your API key is correct and has not expired.

#### Suite Not Found
```
Error: 404 - Suite with ID 123 not found
```
**Solution**: Check the suite ID and ensure it belongs to your organization.

#### Timeout Errors
```
Error: Timeout waiting for suite completion after 600s
```
**Solution**: Increase the timeout or check if your staging environment is responding.

#### Base URL Issues
```
Error: Failed to navigate to https://staging.example.com
```
**Solution**: Ensure your staging URL is accessible from Keystone's runners.

### Debug Mode

Enable verbose logging for troubleshooting:

```bash
# CLI Tool
KEYSTONE_DEBUG=1 ./keystone-ci.py run ...

# GitHub Actions
- uses: keystone-dev/keystone-suite-runner@v1
  with:
    debug: true
    ...
```

## Support

- 📧 Email: support@keystone.dev
- 💬 Discord: https://discord.gg/keystone
- 📚 Docs: https://docs.keystone.dev
