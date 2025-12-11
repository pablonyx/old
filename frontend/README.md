# Keystone - AI-Powered Web Testing Platform

Keystone replaces brittle Playwright/Selenium suites with **AI-powered,
self-healing end-to-end tests**.

## Project Overview

Keystone is designed for frontend and QA engineers at SaaS companies who want to plug tests
into GitHub Actions and get a cloud portal for history, flakiness, and visual diffs.

### Core Differentiators

- **Low-code recorder** → generate YAML tests in seconds.
- **AI locators & AI assertions** (LLM-backed) → selectors survive DOM changes; assertions can be expressed in natural language.
- **Auto-healing patches** → users accept a JSON Patch instead of rewriting tests.
- **Cloud & local parity** → same YAML runs locally, in CI, or in the Keystone cloud with one flag.

## Project Structure

The project is organized as a monorepo with the following structure:

```
keystone/
├─ backend/             # Poetry + FastAPI app
│   ├─ app/main.py      # uvicorn entrypoint
│   ├─ app/routes/      # queue.py, runs.py, heal.py, assert.py
│   ├─ app/models/      # SQLModel: User, Project, Run, Artifact
│   └─ Dockerfile
├─ frontend/            # Next.js 13 (app router, TypeScript)
│   ├─ app/             # Routes and page components
│   ├─ components/      # Shared UI components
│   ├─ types/           # TypeScript interfaces
│   └─ lib/             # Utilities and shared logic
├─ cli/                 # Commander.js + esbuild
│   ├─ src/commands/    # record.ts, run.ts, queue.ts, applyPatch.ts
│   └─ tsconfig.json
└─ docker-compose.yml   # api, portal, db, minio
```

## Frontend Structure

The frontend is built using Next.js with the App Router for routing and React components for the UI.

### Core Components

- **Dashboard Layout** (`/components/dashboard-layout.tsx`) - Main layout component that includes the sidebar, header, and content area
- **Sidebar** (`/components/sidebar.tsx`) - Navigation sidebar with organization switcher
- **User Menu** (`/components/user-menu.tsx`) - User profile menu in the top right

### Reusable UI Components

Located in `/components/ui/`:

- **Button** - Reusable button with variants
- **Card** - Card container with header, body, and footer sections
- **Tag** - Small tag component for displaying labels
- **StatusBadge** - Status indicator for test states
- **SearchInput** - Search input field with icon
- **FilterDropdown** - Dropdown for filtering content
- **ViewToggle** - Toggle between list and grid views

### Pages

- **Tests** (`/app/tests/page.tsx`) - Browse and manage tests
- **Suites** (`/app/suites/page.tsx`) - Organize tests into suites
- **Results** (`/app/results/page.tsx`) - View test run results with screenshots, logs, and network data
- **Analytics** (`/app/analytics/page.tsx`) - Test performance metrics and trends
- **API Keys** (`/app/api-keys/page.tsx`) - Manage API keys for integrations
- **Settings** (`/app/settings/**`) - User and organization settings

## Data Model

The main data types are defined in `/types/index.ts`:

- **Test** - A single test definition
- **Suite** - A collection of tests that can be run together
- **TestResult** - Results from running a test, including screenshots, logs, and network requests
- **ApiKey** - API key for programmatic access

## Development

### Getting Started

1. Clone the repository
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the development server:
   ```bash
   npm run dev
   ```

### Building for Production

```bash
npm run build
```

### Running Tests

```bash
npm test
```

## API Integration

Keystone offers a REST API for integration with CI systems and other tools:

```
POST  /queue            { yaml, projectId }          → { runId }
GET   /runs/{id}        → { status, startedAt, … }
POST  /heal             { html, failingSelector }    → { cssSelector, score }
POST  /assert           { html, naturalAssertion }   → { pass: bool, note }
POST  /artifacts        presigned S3 URL (portal pulls images)
```

## License

Copyright © 2023 Keystone

# Frontend Architecture

The frontend is structured according to the Frontend Playbook documented in `docs/frontend-playbook.md`.

## Directory Structure

```
src/
├── app/                   # Next.js router; ONLY route composition
├── shared/                # cross-feature code
│   ├── api/               # generic fetch/axios + generated client
│   ├── hooks/             # react hooks reused by ≥2 features
│   ├── models/            # Zod or generated interfaces reused globally
│   ├── context/           # providers used on almost every page
│   └── ui/                # design-system
└── features/              # mirrors backend resources
    ├── studio/           # Example feature
    │   ├── api/
    │   ├── models/
    │   ├── hooks/
    │   ├── context/
    │   ├── components/
    │   └── lib/
```

## Features

Each feature follows a similar structure:

- `api/`: API client for backend resources
- `models/`: Data models and Zod schemas specific to the feature
- `hooks/`: React hooks for data fetching and state management
- `context/`: React contexts for feature-specific state
- `components/`: UI components specific to the feature
- `lib/`: Utility functions and libraries specific to the feature

Features are self-contained and export their public interface through barrel files.

## Shared Code

The `shared/` directory contains code that is used across multiple features:

- `api/`: HTTP client and API utilities
- `hooks/`: Common React hooks
- `models/`: Shared data models and types
- `context/`: Global application contexts
- `ui/`: Design system components

## New Feature Checklist

When creating a new feature, follow the checklist in `docs/new-feature-checklist.md` to ensure consistency.
