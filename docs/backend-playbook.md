# BACKEND PLAYBOOK (FASTAPI + SQLALCHEMY + CELERY)

────────────────────────────────────────
BACKEND PLAYBOOK (FASTAPI + SQLALCHEMY + CELERY)
────────────────────────────────────────
1 · Directory canon (relative to `backend/app/`)
```
app/
├── core/              # cross-cutting "platform" code
│   ├── config.py      # Pydantic BaseSettings (env vars, Celery, DB_URL…)
│   ├── db.py          # engine, SessionLocal, Base = declarative_base()
│   ├── security.py    # JWT, password hashing
│   ├── logging.py     # structlog config
│   └── __init__.py
│
├── api/
│   └── v1/
│       ├── __init__.py    # creates api_router, auto-mounts each feature's router
│       └── middlewares.py # CORS, logging, rate-limit (rarely edited)
│
├── features/          # <<< ONE folder per business domain
│   ├── __init__.py    # auto-imports `<feature>.models` so metadata is complete
│   ├── users/
│   │   ├── models.py
│   │   ├── schemas.py
│   │   ├── crud.py
│   │   ├── service.py
│   │   ├── endpoints.py
│   │   ├── tasks.py
│   │   └── tests/
│   ├── runs/
│   ├── suites/
│   └── …future feature
│
├── workers/           # celery entry-points only
│   ├── worker.py      # `celery -A backend.app.workers.worker worker -l info`
│   └── beat.py
│
├── main.py            # FastAPI factory, minimal wiring
└── __init__.py
```

2 · Best-practice code contents
(Everything shown for `users/`; duplicate pattern for every feature.)

file | responsibility | advice
---- | ----- | ---
`models.py` | SQLAlchemy tables for *this* feature only | • import `Base` from `app.core.db`  • keep <200 LOC each file; split if needed
`schemas.py` | Pydantic DTOs | • suffix naming `*Create`, `*Update`, `*Out`  • add `orm_mode = True`
`crud.py` | **no business rules** – just DB CRUD helpers | Use `Session` injection; no logging, no validations
`service.py` | business logic, orchestrates crud + other features | idempotent, logs via `structlog`
`endpoints.py` | FastAPI router | `router = APIRouter(prefix="/users", tags=["Users"])`
`tasks.py` | Celery/RQ tasks local to this feature | decorate with `@celery_app.task`
`tests/` | Unit & router tests | 1-to-1 with public functions

3 · How routing is auto-wired
`app/api/v1/__init__.py`
```python
from fastapi import APIRouter
from importlib import import_module
from pathlib import Path

api_router = APIRouter()
FEATURES_DIR = Path(__file__).resolve().parents[1] / "features"

for pkg in FEATURES_DIR.iterdir():
    ep = pkg / "endpoints.py"
    if ep.exists():
        mod = import_module(f"backend.app.features.{pkg.name}.endpoints")
        api_router.include_router(mod.router)
```
`app/main.py`
```python
from fastapi import FastAPI
from .core import config
from .api.v1 import api_router

app = FastAPI(title="Platform API", version="v1")
app.include_router(api_router, prefix="/api/v1")
```

4 · SQLAlchemy metadata import magic
`features/__init__.py`
```python
"""Import <feature>.models so Base.metadata is populated."""
from importlib import import_module
from pathlib import Path
HERE = Path(__file__).parent
for pkg in (p for p in HERE.iterdir() if (p / "models.py").exists()):
    import_module(f"{__name__}.{pkg.name}.models")   # noqa: F401
```

5 · Background tasks
• Feature-specific tasks live in that feature's `tasks.py`.
• Truly cross-cutting tasks (db vacuum, S3 cleanup) live in `features/maintenance/tasks.py`.
`workers/worker.py`
```python
from celery import Celery
from backend.app.core.config import settings

celery_app = Celery("platform")
celery_app.config_from_object(settings, namespace="CELERY")
celery_app.autodiscover_tasks(["backend.app.features"])
```

6 · Generated OpenAPI & TypeScript types
Add a `poetry script` or `Makefile` target:
```bash
make openapi
# runs: uvicorn app.main:app --port 0 &
# curl http://127.0.0.1:<port>/openapi.json > docs/openapi.json
```
CI then:
```bash
openapi-generator-cli generate \
  -i docs/openapi.json -g typescript-fetch \
  -o ../frontend/src/generated
```

7 · Sample new feature walk-through ("billing")
Run: `./scripts/create_feature.sh billing` → scaffolds:
```
features/billing/{models,schemas,crud,service,endpoints}.py
```
Edit only these:
A. `models.py`
```python
from ..core.db import Base
from sqlalchemy import Column, Integer, String, DateTime, ForeignKey
from datetime import datetime

class Invoice(Base):
    __tablename__ = "invoices"
    id = Column(Integer, primary_key=True)
    organization_id = Column(Integer, ForeignKey("organizations.id"))
    amount_cents = Column(Integer, nullable=False)
    status = Column(String, default="pending")
    created_at = Column(DateTime, default=datetime.utcnow)
```
B. `schemas.py`
```python
from pydantic import BaseModel
class InvoiceCreate(BaseModel):
    amount_cents: int
class InvoiceOut(InvoiceCreate):
    id: int
    status: str
    class Config: orm_mode = True
```
C. `crud.py`
```python
def create(db: Session, org_id: int, data: InvoiceCreate):
    obj = models.Invoice(**data.dict(), organization_id=org_id)
    db.add(obj); db.commit(); db.refresh(obj); return obj
```
D. `service.py`
```python
def issue_invoice(db: Session, org_id: int, payload: InvoiceCreate):
    return crud.create(db, org_id, payload)
```
E. `endpoints.py`
```python
router = APIRouter(prefix="/billing", tags=["Billing"])
@router.post("/", response_model=schemas.InvoiceOut)
def create_invoice(...):
    return service.issue_invoice(...)
```
Run `pytest features/billing/tests`.

8 · Where to look for reference code
• See `features/runs/` for tasks that trigger containers.
• See `features/suites/endpoints.py` for advanced router patterns (pagination, filters).
• See `core/security.py` for auth helpers to re-use in new endpoints.

9 · Local Warm Pool Testing
────────────────────────────────────────
The platform supports running a local Docker-based warm pool for development, allowing you to test the exact same runner pooling logic used in production without AWS.

**Setup:**
1. Ensure Docker is running and `runner-v2:latest` image is built
2. Copy `backend/.env.example` to `backend/.env`
3. Set the following in your `.env`:
   ```
   CONTAINER_MODE=docker
   LOCAL_DEV=false
   API_PUBLIC_HOST=localhost:8000  # or host.docker.internal:8000 on Mac
   ```

**Usage:**
```bash
# Start backend and workers
make dev-backend
make dev-workers

# Spin up 4 local runners in the warm pool
make local-pool-start

# Check pool status
redis-cli llen warm_pool:idle
redis-cli scard warm_pool:in_use

# Run tests/Studio - runners will be leased from pool automatically

# Clear all local runners when done
make local-pool-clear
```

**Benefits:**
- Tests exact production warm pool logic locally
- No AWS costs or quota limits
- Instant container startup (pre-warmed)
- Debug production issues without deployment
- Test pool exhaustion, health checks, cleanup

**How it works:**
- Uses same Redis keys as production (`warm_pool:idle`, `warm_pool:in_use`)
- FlowExecutor automatically detects and uses local pool
- Containers run with proper WebSocket connections

16 · NATURAL LANGUAGE EXECUTION FOR SWARM TESTS
────────────────────────────────────────
Execute test flows using natural language descriptions instead of predefined steps.

**How it works:**
1. UserFlow with `description` field and empty `steps_json` triggers NL mode
2. FlowExecutor detects NL mode and routes to `_execute_nl_flow`
3. Gets warm pool runner and WebSocket connection (ws://container_ip:9222)
4. Uses TestGeneratorAgent in NL_EXECUTION mode with persona context
5. Reports bugs automatically when errors occur

**Example UserFlow:**
```json
{
  "title": "User Registration Flow",
  "description": "Navigate to the signup page, fill out the registration form with test data, submit it, and verify the welcome message appears",
  "steps_json": [],  // Empty to trigger NL execution
  "base_url": "https://example.com"
}
```

**Persona Integration:**
- SPEED_DEMON: Adds "Execute actions as quickly as possible"
- CAREFUL_READER: Adds "Read all content carefully before proceeding"
- CHAOS_USER: Adds "Be unpredictable, try unexpected actions"
- MOBILE_THUMB: Adds "Simulate mobile user behavior"

**Architecture:**
```
UserFlow → FlowExecutor → Warm Pool Runner → TestGeneratorAgent → Bug Reports
```

**Files:**
- `backend/app/features/user_qa_swarm/nl_swarm_executor.py` - Minimal NL executor
- `backend/app/features/user_qa_swarm/executor.py` - Updated with `_execute_nl_flow`

No UI streaming needed for headless swarm execution - just final results and bug reports.
- Full Studio integration works seamlessly
