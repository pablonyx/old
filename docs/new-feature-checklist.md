────────────────────────────────────────
NEW-FEATURE CHECKLIST (Backend + Frontend)
────────────────────────────────────────
Before you commit, answer **YES** to every item:

1. Naming & location
   [ ] Folder created under `backend/app/features/<name>`
   [ ] Folder created under `frontend/src/features/<name>`

2. Backend code
   [ ] `models.py` declares tables & imports `Base`
   [ ] `schemas.py` has `*Create`, `*Out` with `orm_mode=True`
   [ ] `crud.py` only touches DB (no logging/validation)
   [ ] `service.py` has business logic or is empty if not needed
   [ ] `endpoints.py` exposes `router = APIRouter(prefix="/<name>")` and is auto-mounted
   [ ] Feature-specific tasks are in `tasks.py` and decorated with `@celery_app.task`
   [ ] Unit tests in `tests/` cover service & endpoints
   [ ] OpenAPI regenerated (`make openapi`)

3. Frontend code
   [ ] Auto-generated types appear in `src/generated/` and are imported, *not* re-typed by hand
   [ ] `features/<name>/api/index.ts` wraps generated client
   [ ] Zod schemas exist only for forms or local validation
   [ ] Hooks placed in `features/<name>/hooks` or `shared/hooks` (if reused)
   [ ] UI components live in `components/`,
   [ ] Route file in `app/<name>/page.tsx` contains no business logic

4. Cross-repo alignment
   [ ] Endpoint paths match folder names (`/api/v1/<name>`, `features/<name>/**`)
   [ ] New enums exported to `static/enums.json` and consumed in frontend
   [ ] WebSocket topics follow `/ws/<name>/…` and have matching `shared/api/socket.ts` helpers

5. Hygiene
   [ ] No file >300 logical LOC
   [ ] Added exports in `index.ts` / `__init__.py` barrels
   [ ] All code passes Ruff, MyPy, ESLint, Prettier, Jest, Pytest
   [ ] Changelog entry or PR description updated with migration notes

If any box is NO, fix it or justify in the PR description.
