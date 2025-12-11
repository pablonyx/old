# CI Integration Guide

This guide shows how to integrate Runner v2 into your CI/CD pipeline.

## GitHub Actions

### Basic Setup

Create `.github/workflows/e2e-tests.yml`:

```yaml
name: E2E Tests

on:
  push:
    branches: [ main, develop ]
  pull_request:
    branches: [ main ]

jobs:
  test:
    runs-on: ubuntu-latest

    services:
      redis:
        image: redis:7-alpine
        options: >-
          --health-cmd "redis-cli ping"
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5
        ports:
          - 6379:6379

    steps:
    - uses: actions/checkout@v4

    - name: Setup Node.js
      uses: actions/setup-node@v4
      with:
        node-version: '20'

    - name: Install pnpm
      uses: pnpm/action-setup@v2
      with:
        version: 9

    - name: Install dependencies
      run: |
        cd runner-v2
        pnpm install

    - name: Build Runner
      run: |
        cd runner-v2
        pnpm build

    - name: Start Runner
      run: |
        cd runner-v2
        pnpm start &
        sleep 5  # Wait for server to start
      env:
        HEADLESS: true
        REDIS_URL: redis://localhost:6379
        RUNNER_VERSION: v2

    - name: Run E2E Tests
      run: |
        cd runner-v2
        ./test-runner.mjs ../tests/e2e/*.yaml
      env:
        BASE_URL: ${{ secrets.TEST_BASE_URL }}
        WS_URL: ws://localhost:9222/control

    - name: Upload Test Artifacts
      if: failure()
      uses: actions/upload-artifact@v3
      with:
        name: test-artifacts
        path: |
          runner-v2/screenshots/
          runner-v2/logs/
```

### With Docker

```yaml
name: E2E Tests (Docker)

on:
  push:
    branches: [ main ]

jobs:
  test:
    runs-on: ubuntu-latest

    steps:
    - uses: actions/checkout@v4

    - name: Build Docker Image
      run: |
        docker build -t runner-v2:latest -f runner-v2/Dockerfile .

    - name: Run Tests in Docker
      run: |
        docker run --rm \
          -e HEADLESS=true \
          -e BASE_URL=${{ secrets.TEST_BASE_URL }} \
          -e RUNNER_VERSION=v2 \
          -v $(pwd)/tests:/tests \
          runner-v2:latest \
          /tests/e2e/smoke-test.yaml
```

### Parallel Test Execution

```yaml
name: Parallel E2E Tests

on: [push]

jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        test-suite: [auth, checkout, search, admin]

    steps:
    - uses: actions/checkout@v4

    - name: Setup Runner
      # ... setup steps ...

    - name: Run Test Suite
      run: |
        cd runner-v2
        ./test-runner.mjs ../tests/e2e/${{ matrix.test-suite }}/*.yaml
      env:
        BASE_URL: ${{ secrets.TEST_BASE_URL }}
```

## GitLab CI

Create `.gitlab-ci.yml`:

```yaml
stages:
  - test

e2e-tests:
  stage: test
  image: mcr.microsoft.com/playwright:v1.40.0-focal
  services:
    - redis:7-alpine

  before_script:
    - cd runner-v2
    - npm install -g pnpm@9
    - pnpm install
    - pnpm build

  script:
    - pnpm start &
    - sleep 5
    - ./test-runner.mjs ../tests/e2e/*.yaml

  variables:
    HEADLESS: "true"
    REDIS_URL: "redis://redis:6379"
    RUNNER_VERSION: "v2"
    BASE_URL: "$TEST_BASE_URL"

  artifacts:
    when: on_failure
    paths:
      - runner-v2/screenshots/
      - runner-v2/logs/
    expire_in: 1 week
```

## Jenkins

Create `Jenkinsfile`:

```groovy
pipeline {
    agent any

    environment {
        HEADLESS = 'true'
        RUNNER_VERSION = 'v2'
        BASE_URL = credentials('test-base-url')
    }

    stages {
        stage('Setup') {
            steps {
                sh 'cd runner-v2 && pnpm install && pnpm build'
            }
        }

        stage('Start Services') {
            steps {
                sh 'docker run -d --name redis -p 6379:6379 redis:7-alpine'
                sh 'cd runner-v2 && pnpm start &'
                sh 'sleep 5'
            }
        }

        stage('Run Tests') {
            steps {
                sh 'cd runner-v2 && ./test-runner.mjs ../tests/e2e/*.yaml'
            }
        }
    }

    post {
        always {
            sh 'docker stop redis && docker rm redis'
            archiveArtifacts artifacts: 'runner-v2/screenshots/**', allowEmptyArchive: true
        }
    }
}
```

## CircleCI

Create `.circleci/config.yml`:

```yaml
version: 2.1

jobs:
  e2e-tests:
    docker:
      - image: mcr.microsoft.com/playwright:v1.40.0-focal
      - image: redis:7-alpine

    working_directory: ~/repo

    steps:
      - checkout

      - run:
          name: Install pnpm
          command: npm install -g pnpm@9

      - run:
          name: Install dependencies
          command: cd runner-v2 && pnpm install

      - run:
          name: Build Runner
          command: cd runner-v2 && pnpm build

      - run:
          name: Start Runner
          command: cd runner-v2 && pnpm start
          background: true

      - run:
          name: Wait for Runner
          command: sleep 5

      - run:
          name: Run E2E Tests
          command: |
            cd runner-v2
            ./test-runner.mjs ../tests/e2e/*.yaml
          environment:
            HEADLESS: true
            REDIS_URL: redis://localhost:6379
            RUNNER_VERSION: v2

      - store_artifacts:
          path: runner-v2/screenshots
          destination: test-screenshots

workflows:
  version: 2
  test:
    jobs:
      - e2e-tests
```

## Environment Variables

### Required Variables

- `HEADLESS=true` - Run browser in headless mode
- `RUNNER_VERSION=v2` - Use Runner v2

### Recommended Variables

- `REDIS_URL` - Redis connection for caching and state
- `FRAME_FPS=2` - Lower frame rate for CI performance
- `ELEMENT_CACHE_MAX_KEYS=1000` - Smaller cache for CI
- `ALLOWED_HOSTNAMES` - Restrict navigation domains

### Test-Specific Variables

- `BASE_URL` - Base URL for your application
- `TEST_USER` - Test account credentials
- `TEST_PASSWORD` - Test account password

## Best Practices

### 1. Use Redis for State Management

Redis enables:
- Shared element cache across test runs
- Step history for debugging
- Faster test execution

### 2. Implement Retry Logic

```yaml
# .github/workflows/e2e-tests.yml
- name: Run E2E Tests
  uses: nick-invision/retry@v2
  with:
    timeout_minutes: 10
    max_attempts: 3
    command: |
      cd runner-v2
      ./test-runner.mjs ../tests/e2e/*.yaml
```

### 3. Capture Artifacts on Failure

Always capture:
- Screenshots
- Browser logs
- Runner logs
- Step history

### 4. Use Test Tagging

```bash
# Run only smoke tests
./test-runner.mjs ../tests/e2e/*smoke*.yaml

# Run specific feature tests
./test-runner.mjs ../tests/e2e/*checkout*.yaml
```

### 5. Monitor Performance

Track metrics:
- Test execution time
- Step success rate
- Browser crashes
- Cache hit rate

## Debugging CI Failures

### Enable Debug Logging

```yaml
env:
  DEBUG: true
  LOG_LEVEL: debug
```

### Increase Timeouts

```yaml
env:
  DEFAULT_TIMEOUT: 60000  # 60 seconds
  NAVIGATION_TIMEOUT: 60000
```

### Run Single Test

```bash
# Debug specific test
./test-runner.mjs ../tests/e2e/failing-test.yaml
```

### Use RETRY_STEP

Add retry capability for flaky steps:

```yaml
- verb: CLICK
  args:
    targetDescription: "Submit button"

- verb: RETRY_STEP
  args:
    stepId: "previous"  # Retry if fails
```

## Example Test Suite

Create `tests/e2e/smoke-test.yaml`:

```yaml
# Smoke test - basic functionality
- verb: GOTO
  args:
    url: "{{BASE_URL}}"

- verb: PAGE_CHECK
  args:
    checks:
      title:
        contains: "Welcome"
      status: 200

- verb: ELEMENT_CHECK
  args:
    targetDescription: "Main navigation"
    checks:
      visible: true

- verb: AI_ASSERTION
  args:
    assertion: "The homepage loads correctly with navigation visible"
```

## Security Considerations

### 1. Secrets Management

Never commit secrets. Use CI secret management:

```yaml
env:
  TEST_PASSWORD: ${{ secrets.TEST_PASSWORD }}
  API_KEY: ${{ secrets.API_KEY }}
```

### 2. Network Isolation

```yaml
env:
  ALLOWED_HOSTNAMES: "*.myapp.com,api.myapp.com"
```

### 3. Resource Limits

```yaml
resources:
  limits:
    memory: "2Gi"
    cpu: "1000m"
```

## Troubleshooting

### Runner Won't Start

Check:
1. Port 9222 is available
2. Node.js version >= 18
3. Dependencies installed

### Tests Timeout

Solutions:
1. Increase timeouts
2. Check network connectivity
3. Verify selectors are correct

### Browser Crashes

Solutions:
1. Increase memory limits
2. Use `--disable-dev-shm-usage`
3. Enable browser logs

### Flaky Tests

Solutions:
1. Add explicit waits
2. Use RETRY_STEP
3. Improve selectors
