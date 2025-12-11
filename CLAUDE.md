# Keystone Platform - Claude Code Guidelines

## What Is This Project?

**Keystone** is an AI-powered web test automation platform. It lets users:
1. Record browser interactions → convert to test steps
2. Run tests with AI-powered element selection and assertions
3. Use natural language to describe tests, AI generates the steps

**Tech Stack:**
- **Backend**: FastAPI + SQLAlchemy + Celery + Redis + PostgreSQL
- **Frontend**: Next.js 15 + React 19 + TypeScript + Radix UI
- **Runner v1**: JavaScript + Puppeteer (production, stable)
- **Runner v2**: TypeScript + Playwright (incomplete, don't use for prod)
- **AI**: Claude (Anthropic) for element selection, assertions, test generation

## Directory Structure

```
/backend/app/
├── features/       # Feature modules (auth, tests, runs, studio, etc.)
├── core/           # Config, database, logging, security
├── tasks/          # Celery background jobs
├── agents/         # AI agent implementations
└── generated/      # Auto-generated code from specs

/frontend/src/
├── features/       # Feature modules matching backend
├── components/     # Shared UI components
├── generated/      # OpenAPI-generated API client
└── shared/         # Shared utilities

/runner/            # v1 - JavaScript/Puppeteer (USE THIS)
/runner-v2/         # v2 - TypeScript/Playwright (BROKEN - don't use)
/spec/              # Step type definitions (steps_spec.yaml)
```

## Key Patterns

### Backend: Feature Module Structure
```python
# Each feature in backend/app/features/{name}/ has:
models.py    # SQLAlchemy models
schemas.py   # Pydantic request/response schemas
crud.py      # Database operations
service.py   # Business logic
routes.py    # API endpoints
```

### Logging (New Pattern)
```python
# Use this (new):
from backend.app.core.category_logger import LogCategory, get_logger
logger = get_logger(__name__)
logger.info("Message", extra={"category": LogCategory.WORKER})

# NOT this (old):
import logging
logger = logging.getLogger(__name__)
```

### Type Safety
```bash
# Backend - run before commits
cd backend && mypy .

# Frontend - run before commits
cd frontend && npm run typecheck && npm run lint
```

---

## CLEANUP TASK CONTEXTS

> **Purpose**: Copy-paste these into separate Claude Code tabs to parallelize cleanup work. Each task is scoped to avoid conflicts.

---

### TASK 1: Remove Hardcoded Secrets (CRITICAL - DO FIRST)

**Context**: The codebase has hardcoded API keys and credentials that must be removed. These are security vulnerabilities.

**Scope**:
- `backend/app/core/config.py`
- `runner-v2/Dockerfile`
- `.rds-password` (delete this file)

**What to do**:
1. In `backend/app/core/config.py`, find all hardcoded default values for secrets (ANTHROPIC_API_KEY, CLAUDE_API_KEY, WORKOS_API_KEY, WORKOS_CLIENT_ID, WORKOS_COOKIE_PASSWORD) and replace with empty string defaults
2. In `runner-v2/Dockerfile`, remove the ENV lines with hardcoded ANTHROPIC_API_KEY, ENV_COOKIE_*, and set RUNNER_API_KEY to empty
3. Delete the `.rds-password` file at the repo root
4. Don't change any logic, just remove hardcoded values

**Verification**: `grep -r "sk-ant-api" . --include="*.py" --include="Dockerfile"` should return nothing

---

### TASK 2: Backend - Remove Print Statements

**Context**: Debug print() statements were left in production code. They should use the logger instead.

**Scope**: `backend/app/features/` directory only

**What to do**:
1. Find all `print(` statements in `backend/app/features/`
2. Replace with appropriate logger calls using the existing logger in each file
3. If no logger exists, add: `from backend.app.core.category_logger import get_logger; logger = get_logger(__name__)`
4. Use `logger.debug()` for debug output, `logger.info()` for important info
5. Don't change any business logic

**Key files with print statements**:
- `backend/app/features/organizations/endpoints.py` (lines 144-147)
- `backend/app/features/test_emails/service.py` (lines 144-145, 249-250)
- `backend/app/features/swarm/endpoints.py` (lines 39-41)
- `backend/app/features/swarm/tasks.py` (lines 317-318)

**Verification**: `grep -r "print(" backend/app/features/ --include="*.py" | grep -v "# print" | grep -v "test_"` should return nothing

---

### TASK 3: Frontend - Remove Console Logs

**Context**: 737 console.log statements are scattered through the frontend. Remove debug logs but keep legitimate error handling.

**Scope**: `frontend/src/` directory, excluding test files and generated files

**What to do**:
1. Remove `console.log()` statements that are clearly debug output
2. Keep `console.error()` that handles actual errors
3. Keep logs in files under `__tests__/` or `.test.` files
4. Don't touch files in `frontend/src/generated/`
5. For the typo at `runner-v2/start.ts:213` (`console.log('implmrenting the above...')`), remove that line entirely

**Priority files**:
- `frontend/src/app/cli-auth/page.tsx` (11 console.logs)
- `frontend/src/features/studio/types/aiEvents.ts` (4 console.logs)
- `frontend/src/app/debug-posthog/page.tsx` (delete entire file if it's just debug code)

**Verification**: Run `npm run build` in frontend/ to ensure no build errors

---

### TASK 4: Root Directory Cleanup

**Context**: 145+ miscellaneous files at the repo root need to be organized or deleted.

**Scope**: Root directory only (`/Users/pablo/old/`)

**What to do**:
1. Create directories: `archive/logs/`, `archive/scripts/`, `archive/docs/`
2. Move all `.txt` log files to `archive/logs/`
3. Move all `.sh` script files to `archive/scripts/`
4. Move all `.sql` files to `archive/scripts/`
5. Delete empty/junk files: `#`, `=`, `CACHED`, `backend_1txt`, `los2.txt`
6. Delete `runner-task.json.bak`
7. Move analysis/documentation markdown files to `archive/docs/`
8. Don't move: `CLAUDE.md`, `CLEANUP_PLAN.md`, `README.md`, `Makefile`, `package.json`, `requirements.txt`
9. Don't touch any actual code directories

**Verification**: `ls -la` at root should show only essential config files and main directories

---

### TASK 5: Remove Large Commented Code Blocks

**Context**: Large sections of commented-out code make the codebase hard to read. Remove them.

**Scope**: Specific files listed below only

**What to do**:
1. `runner-v2/core/domSettle.ts` - The entire DOM settle function (lines ~17-112) is commented out and replaced with a simple sleep. Either:
   - Delete the commented code and keep the simple implementation, OR
   - Restore the commented code (uncomment it) if it looks complete
   - Add a TODO comment explaining the situation

2. `backend/app/main.py` - Remove commented auth logic around lines 571-729 (old logout/callback code)

3. `frontend/src/features/runs/hooks/index.ts` - Remove commented query/mutation hooks (lines ~21-122)

4. `backend/app/features/worker/ws_registry.py` - Remove commented method stubs (lines ~833-950)

**Don't**: Remove small inline comments or TODO comments - only remove large blocks of dead code

**Verification**: Each file should still work after changes. For TypeScript, run `npm run typecheck`

---

### TASK 6: Fix Frontend Type Safety

**Context**: Despite TypeScript strict mode, many files use `any` types. Fix the most egregious ones.

**Scope**: Specific frontend files only

**What to do**:
1. In `frontend/src/features/qa/hooks/useQASuites.ts`:
   - Replace `type Suite = any;` with proper interface based on API response

2. In `frontend/src/features/qa/hooks/useQAFlows.ts`:
   - Replace `type QAFlowsResponse = any;` and `type QAFlowFilter = any;` with proper types

3. In `frontend/src/features/studio/utils/migrate.ts`:
   - Add proper parameter and return types to functions (look at how they're called to infer types)

4. Fix import paths - replace deep relative imports like `'../../../generated/src'` with `'@/generated'` alias

**Don't**: Try to fix all 600+ type issues - just these specific files

**Verification**: `cd frontend && npm run typecheck` should pass (may have warnings, but no errors in these files)

---

## Verification Commands

After all cleanup tasks are done, run:

```bash
# Backend
cd backend && mypy . && python -m pytest

# Frontend
cd frontend && npm run typecheck && npm run lint && npm run build

# Check no secrets remain
grep -r "sk-ant-api" . --include="*.py" --include="*.ts" --include="Dockerfile"
grep -r "sk-3GftRz" . --include="*.py"  # OpenAI key
```

---

## What NOT to Change

1. **Runner v1** (`/runner/`) - It works, don't touch it
2. **Generated files** - They get overwritten anyway
3. **Database migrations** - Changing these can break prod
4. **spec/steps_spec.yaml** - Source of truth for step types
5. **CI/CD workflows** - Need careful review, not bulk cleanup

---

## For Learning (Your Friend)

The most valuable patterns in this codebase for mobile AI testing:

1. **`backend/app/agents/test_generator.py`** - Claude tool calling for test generation
2. **`spec/steps_spec.yaml`** - Declarative step definitions
3. **`runner-v2/core/domSelector.ts`** - AI element selection (the concept, not the broken code)
4. **`backend/app/features/studio/recording_processor.py`** - Event to test step conversion

The AI integration approach (tool calling, vision assertions, natural language conditions) translates directly to mobile testing.

---

*See `CLEANUP_PLAN.md` for the full detailed analysis of all issues found.*
