# Keystone - AI-Powered Web Testing Platform

Keystone is an autonomous end-to-end testing platform that combines test recording, AI-powered locators, natural language assertions, and self-healing capabilities to create stable and maintainable browser tests.

## Key Features

- **Low-code test recorder** - Generate YAML tests in seconds without writing code
- **AI-powered locators** - Selectors survive DOM changes and refactoring
- **Natural language assertions** - Express assertions in plain English
- **Self-healing tests** - Automatically adapt to UI changes with JSON patches
- **Cloud & local parity** - Run tests locally, in CI, or in the Keystone cloud

## Project Structure

This is a monorepo containing:

- `backend/` - FastAPI application with SQLAlchemy ORM and PostgreSQL
- `frontend/` - Next.js 13 application (app router, TypeScript)
- `cli/` - TypeScript CLI for test recording/execution with Playwright

## Getting Started

### Prerequisites

- Node.js 16+
- Python 3.10+
- PostgreSQL 14+
- Docker (for running browser automation containers)

### Setup

1. Clone the repository
2. Install backend dependencies:

```bash
cd backend
pip install -r requirements.txt
```

3. Set up environment variables:

```bash
# In backend/.env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/keystone_dev
WORKOS_API_KEY=your_workos_api_key
WORKOS_CLIENT_ID=your_workos_client_id
WORKOS_REDIRECT_URI=http://localhost:8000/callback
FRONTEND_ORIGIN=http://localhost:3000
```

4. Run database migrations:

```bash
cd backend
# Install alembic if not already installed
pip install alembic
# Run existing migrations
alembic upgrade head
```

5. Install frontend dependencies:

```bash
cd frontend
npm install
```

6. Install CLI dependencies:

```bash
cd cli
npm install
```

### Running Locally

Start the backend server:

```bash
cd backend
uvicorn app.main:app --reload
```

Start the frontend development server:

```bash
cd frontend
npm run dev
```

Visit http://localhost:3000 to see the application.

Or use the Make commands:

```bash
make -C keystone dev-backend   # http://localhost:8000
make -C keystone dev-frontend  # http://localhost:3000
```



## Using the CLI

### Recording Tests

Use the recorder to create tests quickly:

```bash
npx keystone record --url https://example.com
```

This opens a browser with the Keystone recorder. Actions are tracked automatically.

### Adding Assertions

During recording:
- Click the blue "✓ Assert" button in the browser
- Use the Shift+A keyboard shortcut
- Click on any element and choose assertion types
- Write natural language assertions using the AI option

### Running Tests

Run tests locally:

```bash
npx keystone run
```

Queue tests in the Keystone cloud:

```bash
npx keystone queue
```

Apply self-healing patches:

```bash
npx keystone apply-patch
```

## Organizations and Users

Keystone supports multi-tenant organizations:

- Users can belong to multiple organizations
- Organizations have members with different roles (owner, admin, member)
- Users can be invited to join organizations

### API Endpoints

#### User Profile

- `GET /api/me` - Get current user profile and organizations
- `PATCH /api/me` - Update user profile

#### Organizations

- `GET /api/orgs` - List user's organizations
- `POST /api/orgs` - Create new organization
- `GET /api/orgs/{id}` - Get organization details
- `PATCH /api/orgs/{id}` - Update organization
- `DELETE /api/orgs/{id}` - Delete organization
- `GET /api/orgs/{id}/members` - List organization members
- `PATCH /api/orgs/{id}/members/{user_id}` - Update member role
- `DELETE /api/orgs/{id}/members/{user_id}` - Remove member
- `DELETE /api/orgs/{id}/leave` - Leave organization

#### Invites

- `POST /api/orgs/{id}/invites` - Create invitation
- `GET /api/orgs/{id}/invites` - List organization invites
- `DELETE /api/orgs/{id}/invites/{invite_id}` - Cancel invitation
- `POST /api/invites/accept` - Accept invitation
- `GET /api/invites/mine` - List current user's invitations

## Runner Functionality

The Keystone platform includes a browser automation system that allows real-time interaction with a Chrome browser. This is used for recording and playing back test steps in a live environment.

### Setup and Testing

1. Start the backend:
   ```bash
   cd backend && uvicorn app.main:app --reload
   ```

2. Start the frontend:
   ```bash
   cd frontend && npm run dev
   ```

3. Navigate to http://localhost:3000/studio in your browser to access the Keystone Studio.

### How It Works

- When you open the Studio page, a new container is created with Chrome and noVNC.
- The Chrome browser is displayed in an iframe using VNC.
- Commands can be sent to the browser from the UI.
- User interactions and browser events are streamed back to the Studio in real-time.
- When you leave the page, the container is automatically terminated.

### Architecture

The runner system consists of:

1. **Backend (FastAPI)**:
   - `/api/worker/start` - Starts a new container and returns connection details
   - `/api/worker/cmd/{session_id}` - Sends commands to the runner
   - `/api/worker/{session_id}` - Terminates a session
   - WebSocket endpoints for real-time communication

2. **Runner Container**:
   - Ubuntu-based image with Chrome, Xvfb, and noVNC
   - Node.js agent that controls Chrome via Puppeteer
   - WebSocket communication with the backend

3. **Frontend**:
   - Studio component that embeds the VNC iframe
   - Command interface for interacting with the browser
   - Real-time step display using WebSockets

## Environment Variables

- `RUNNER_VIDEO=cdp` - Uses Chrome DevTools Protocol for screencast instead of VNC. This provides better performance, lower latency, and higher quality video. This is the default in newer versions.

## Running Tests

### Running Runners

### Switching between local & AWS

| Mode | How to set |
|------|------------|
| Local Docker (default) | `export CONTAINER_MODE=docker` or through docker‑compose |
| AWS Fargate            | `CONTAINER_MODE=ecs` **plus** `CLUSTER`, `RUNNER_TASK_DEF`, `FARGATE_SUBNET`, `FARGATE_SG` env‑vars (already set in the ECS task definition) |

## CI/CD Integration

Keystone supports running test suites as part of your CI/CD pipeline, allowing you to test against staging environments with dynamic base URLs.

### Quick Start

1. Get an API key from Settings → API Keys in your dashboard
2. Find your suite ID from the Suites page
3. Use one of these integration methods:

#### GitHub Actions

```yaml
- name: Run Keystone Tests
  uses: keystone-dev/keystone-suite-runner@v1
  with:
    api_key: ${{ secrets.KEYSTONE_API_KEY }}
    suite_id: 123
    base_url: https://staging.example.com
```

#### CLI Tool

```bash
# Install
curl -O https://raw.githubusercontent.com/keystone-dev/platform/main/scripts/keystone-ci.py
chmod +x keystone-ci.py

# Run
./keystone-ci.py run \
  --api-key=$KEYSTONE_API_KEY \
  --suite-id=123 \
  --base-url=https://staging.example.com
```

#### Direct API

```bash
curl -X POST https://api.keystone.dev/api/v1/suites/123/ci/trigger \
  -H "X-API-Key: YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"base_url": "https://staging.example.com"}'
```

### Features

- ✅ Dynamic base URL configuration
- ✅ Real-time test progress updates
- ✅ Pass/fail exit codes for CI/CD pipelines
- ✅ Integration with GitHub, GitLab, Jenkins, CircleCI, etc.

See [CI/CD Integration Guide](docs/CI_CD_INTEGRATION.md) for detailed documentation.

## Architecture
## Scheduled Test Suites
The platform supports scheduling test suites at hourly, daily, weekly or monthly intervals. The first run occurs about one hour after creation and subsequent runs follow the configured schedule. A calendar page under `/schedules` lets you view upcoming runs.
