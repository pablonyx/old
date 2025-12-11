# Keystone Platform - Cleanup Plan for Handoff

> **Purpose**: This document outlines the current state of the codebase and provides a prioritized plan for cleanup. It's designed to help someone new to the project understand what's broken, what's messy, and what can be learned from this AI-powered web test automation platform.

---

## Executive Summary

**What is this?** Keystone is an AI-powered web test automation platform with:
- **Backend**: FastAPI + PostgreSQL + Celery + Redis
- **Frontend**: Next.js 15 + React + TypeScript
- **Runners**: Two browser automation engines (v1=Puppeteer/JS, v2=Playwright/TS)
- **AI Integration**: Claude for smart element selection, assertions, and natural language test generation

**Current State**: Production-deployed but with significant technical debt and security issues that need immediate attention before any further development.

---

## CRITICAL ISSUES (Fix Before Anything Else)

### 1. Exposed Secrets - ROTATE IMMEDIATELY

The following credentials are **hardcoded in source control** and must be rotated:

| Secret | Location | Action |
|--------|----------|--------|
| Anthropic API Key | `backend/app/core/config.py:231-236` | Rotate in Anthropic console |
| Anthropic API Key | `runner-v2/Dockerfile:79` | Same key, duplicate exposure |
| OpenAI API Key | `podcasts/transcribe_podcasts.py:13` | Rotate in OpenAI console |
| OpenAI API Key | `podcasts/transcribe_remaining.py:9` | Same key |
| WorkOS API Key | `backend/app/core/config.py:131-136` | Rotate in WorkOS |
| RDS Password | `.rds-password` (root level) | Change AWS RDS password |
| Cloudflare JWT | `runner-v2/Dockerfile:84-88` | Regenerate CF tokens |
| AWS Subnet/SG IDs | `backend/app/core/config.py:242-257` | Not secret but exposed |

**After rotating**, remove all hardcoded values and use environment variables or AWS Secrets Manager.

### 2. Git History Contains Secrets

Even after removing secrets from files, they remain in git history. Options:
```bash
# Option A: If repo is private and will stay private
# Just remove from files and move on

# Option B: Clean git history (if repo will be public)
git filter-branch --force --index-filter \
  "git rm --cached --ignore-unmatch .rds-password backend/app/core/config.py" \
  --prune-empty --tag-name-filter cat -- --all

# Option C: Start fresh repo (cleanest)
# Copy files without .git, init new repo
```

### 3. SSH Security in CI/CD

**File**: `.github/workflows/deploy.yml` (and others)

Current (insecure):
```bash
ssh -o StrictHostKeyChecking=no ...
```

Fix:
```bash
# Add known hosts in workflow
mkdir -p ~/.ssh
ssh-keyscan -H $EC2_HOST >> ~/.ssh/known_hosts
ssh -i /tmp/deploy_key ec2-user@$EC2_HOST
```

---

## HIGH Priority Issues

### 4. Frontend: Studio.tsx is 4,247 Lines

**File**: `frontend/src/features/studio/components/Studio.tsx`

This single file has:
- 4,247 lines of code (limit should be ~500)
- 44 useEffect hooks
- `/* eslint-disable max-lines */` to bypass linting

**Cleanup approach**:
```
Studio.tsx (orchestrator only ~300 lines)
├── hooks/
│   ├── useStudioWebSocket.ts
│   ├── useRecording.ts
│   ├── useBrowserControl.ts
│   ├── useStepExecution.ts
│   └── useAIChat.ts
├── components/
│   ├── StudioHeader.tsx (exists)
│   ├── StudioSidebar.tsx
│   ├── BrowserView.tsx
│   ├── RecordingControls.tsx
│   └── ExecutionPanel.tsx
└── context/
    └── StudioContext.tsx (state management)
```

### 5. Runner v2 is Not Production Ready

**Critical Issues**:
1. **DOM settle disabled** (`runner-v2/core/domSettle.ts`) - entire function commented out, just sleeps 500ms
2. **LLM integration incomplete** (`runner-v2/handlers/STORE.ts:69`) - TODO left in
3. **26 failing tests**
4. **Missing handlers**: `FLEXIBLE_SELECT`, `STEP_MODULE`, and others

**Recommendation**: Continue using Runner v1 for production. Runner v2 needs significant work before migration.

### 6. Backend Type Safety

616 instances of `Any]` pattern in the backend. Key files to fix:

```python
# Bad (current)
async def get_tests() -> List[Dict[str, Any]]:
    ...

# Good (target)
async def get_tests() -> List[TestRead]:
    ...
```

Priority files:
- `backend/app/features/suites/service.py`
- `backend/app/features/tests/crud.py`
- `backend/app/tasks/types.py`

### 7. Logging Migration Incomplete

The codebase is migrating from `import logging` to a structured category logger, but it's incomplete:

**Old style** (still in many files):
```python
import logging
logger = logging.getLogger(__name__)
logger.info(f"Processing {item}")
```

**New style** (target):
```python
from backend.app.core.category_logger import LogCategory, get_logger
logger = get_logger(__name__)
logger.info("Processing item", extra={"category": LogCategory.WORKER, "item_id": item.id})
```

Files still using old style:
- `backend/app/generated/compiler.py`
- `backend/app/tasks/ecs_cleanup.py`
- `backend/app/tasks/ecs_launcher.py`
- `backend/app/tasks/scheduler.py`
- `backend/app/core/s3_service.py`
- And 10+ more

### 8. Debug Print Statements

Remove print statements from production code:

| File | Line | Content |
|------|------|---------|
| `backend/app/features/organizations/endpoints.py` | 144-147 | `print("UPDATING PREFERENCES")` |
| `backend/app/features/test_emails/service.py` | 144-145 | `print("CREATING INBOX")` |
| `backend/app/features/swarm/endpoints.py` | 39-41 | `print("current_user")` |
| `runner-v2/start.ts` | 213 | Typo: `console.log('implmrenting the above apporhc...')` |

---

## MEDIUM Priority Issues

### 9. Root Level File Clutter

145+ files at the root level that should be organized:

```
/Users/pablo/old/
├── *.txt (50+ log dump files) → DELETE or move to /logs/
├── *.sh (30+ scripts) → move to /scripts/
├── *.sql (10+ database scripts) → move to /scripts/sql/
├── *_analysis.md (80+ notes) → move to /docs/archive/
└── Empty files (#, =, CACHED) → DELETE
```

**Quick cleanup script**:
```bash
cd /Users/pablo/old

# Create directories
mkdir -p archive/logs archive/scripts archive/docs

# Move log files
mv *.txt archive/logs/ 2>/dev/null

# Move scripts
mv *.sh archive/scripts/ 2>/dev/null

# Move SQL
mv *.sql archive/scripts/ 2>/dev/null

# Remove empty files
rm -f "#" "=" CACHED backend_1txt los2.txt
```

### 10. Large Commented Code Blocks

Major blocks to remove:

| File | Lines | Description |
|------|-------|-------------|
| `runner-v2/core/domSettle.ts` | 17-112 | DOM settlement logic (restore or delete) |
| `backend/app/main.py` | 571-729 | Old auth logic (159 lines) |
| `backend/app/features/worker/ws_registry.py` | 833-950 | Method stubs |
| `frontend/src/features/runs/hooks/index.ts` | 21-122 | Old query hooks |

### 11. Frontend Console.log Statements

737 console statements found. Priority removals:

```typescript
// Remove debug logs from:
frontend/src/app/cli-auth/page.tsx (11 console.logs)
frontend/src/features/studio/types/aiEvents.ts (4 console.logs)
frontend/src/app/debug-posthog/page.tsx (4 console.logs)
```

### 12. Type Safety Improvements (Frontend)

Files with `type X = any`:
- `frontend/src/features/qa/hooks/useQASuites.ts:5`
- `frontend/src/features/qa/hooks/useQAFlows.ts:5-6`
- `frontend/src/features/studio/utils/migrate.ts`

Replace `as any` casts:
- `frontend/src/features/studio/components/StepsSidebar.tsx:338,841`
- `frontend/src/features/studio/components/Studio.tsx:208,1526,3350`

### 13. Security: innerHTML Usage

Potential XSS vulnerabilities:

```typescript
// frontend/src/features/ai/components/AIRecordingPlayer.tsx:76-87
container.innerHTML = '...'  // Unsafe

// Fix: Use DOMPurify or React's dangerouslySetInnerHTML with sanitization
import DOMPurify from 'dompurify';
container.innerHTML = DOMPurify.sanitize(html);
```

### 14. Docker Security

All Dockerfiles run as root. Add:

```dockerfile
# Add to each Dockerfile
RUN useradd -m -u 1000 appuser
USER appuser
```

---

## LOW Priority (Nice to Have)

### 15. Incomplete TODO Items

41 TODO comments across the codebase. Key ones:

**Security TODOs** (fix these):
- `backend/app/features/test_emails/endpoints.py:202,256` - "TODO: In production, should enforce org_id parameter"
- `backend/app/features/integrations/service.py:278,340,642,688,755` - "TODO: Decrypt access_token in production" (5 instances)

**Feature TODOs** (document for future):
- `backend/app/tasks/types.py:37-38` - Create TypedDict for StepData/IterationData
- `frontend/src/features/results/components/CreateLinearIssueModal.tsx:49,71` - Linear integration incomplete

### 16. Dependency Updates

Run `npm audit` and `pip-audit` to identify vulnerable dependencies. Key areas:
- Next.js 15.3.1 + React 19 (very new, check for issues)
- Playwright version in runner-v2
- Python dependencies in requirements.txt

### 17. Missing Tests

Areas with low/no test coverage:
- `runner-v2/handlers/` - Many handlers have no tests
- `frontend/src/features/studio/` - Complex logic without tests
- `backend/app/features/ai/` - AI integration tests

---

## What's Actually Good (For Learning)

Despite the issues, there are solid patterns worth studying:

### 1. Feature-Based Architecture
```
backend/app/features/
├── auth/
│   ├── models.py      # SQLAlchemy models
│   ├── schemas.py     # Pydantic schemas
│   ├── crud.py        # Database operations
│   ├── service.py     # Business logic
│   └── routes.py      # API endpoints
```

### 2. Declarative Step Specification
`spec/steps_spec.yaml` - Single source of truth for 40+ step types, used to generate:
- TypeScript types
- Python validators
- Handler stubs
- UI components

### 3. AI Integration Patterns
- `backend/app/agents/test_generator.py` - Claude tool calling for test generation
- `runner-v2/handlers/AI_ASSERTION.ts` - Multimodal assertions with screenshots
- `runner-v2/core/domSelector.ts` - AI-powered element selection

### 4. Real-Time WebSocket Architecture
- Three-channel system (control, steps, runs)
- Redis pub/sub for message distribution
- Warm pool for instant container availability

### 5. Recording System
- Browser event capture with smart debouncing
- Click+type merging for cleaner tests
- Real-time step generation from user actions

---

## Recommended Cleanup Order

### Phase 1: Security (Do First)
1. Rotate all exposed credentials
2. Remove hardcoded secrets from code
3. Fix SSH configuration in CI/CD
4. Add container user restrictions

### Phase 2: Stability
1. Keep using Runner v1 (don't touch v2 yet)
2. Fix critical print statements
3. Clean root directory clutter
4. Remove large commented code blocks

### Phase 3: Code Quality
1. Split Studio.tsx into components
2. Fix TypeScript `any` types in frontend
3. Complete logging migration in backend
4. Add missing type annotations

### Phase 4: Documentation
1. Update README with accurate setup instructions
2. Document the architecture for new developers
3. Add inline comments to complex logic
4. Create runbook for common operations

---

## Files You Can Safely Delete

```bash
# Empty/junk files
rm /Users/pablo/old/#
rm /Users/pablo/old/=
rm /Users/pablo/old/CACHED
rm /Users/pablo/old/backend_1txt
rm /Users/pablo/old/los2.txt

# Backup files (after verifying)
rm /Users/pablo/old/runner-task.json.bak

# Podcasts directory (unrelated to main project)
rm -rf /Users/pablo/old/podcasts/

# Large log dumps (after archiving if needed)
rm /Users/pablo/old/*.txt  # Be careful, verify first
```

---

## Questions for Your Friend

Before they dive in, they should consider:

1. **What's the deployment situation?** Is this still running in prod? Need to be careful with breaking changes.

2. **Which runner to use?** v1 is stable but JS, v2 is TS but incomplete. Recommend v1 for now.

3. **AI API costs?** The Anthropic integration is powerful but expensive. Consider usage limits.

4. **Mobile adaptation?** The patterns are good but the actual code is web-specific. The AI integration patterns (tool calling, element selection) would translate well to mobile.

---

## Key Learnings for Mobile AI Testing

Even though this is web-focused, these patterns transfer to mobile:

1. **Declarative step definitions** - Define test steps in YAML, generate code
2. **AI element selection** - Use vision models to find UI elements by description
3. **Smart waiting** - AI-powered conditional waits instead of fixed timeouts
4. **Recording + playback** - Capture user actions, convert to test steps
5. **Self-healing tests** - When selectors break, AI finds alternatives

The core `test_generator.py` agent pattern and the step specification system could be adapted for mobile with different handlers.

---

*Generated: December 2024*
*Total issues found: 800+ across security, code quality, and organization*
