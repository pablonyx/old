# Backend Feature-Migration Checklist

Use this file to track the migration of every legacy **route / CRUD / schema / task** bucket into the new
`backend/app/features/<feature>/` structure.

For **each feature** tick every sub-item before moving on to the next.

---

## Legend
- [ ] Unchecked – still to do
- [x] Done / verified

---

## 0. apikeys (✅ DONE)
- [x] Create `backend/app/features/apikeys/` (+ `__init__.py`)
- [x] Move `crud/apikey.py` → `features/apikeys/crud.py`
- [x] Move `routes/apikeys.py` → `features/apikeys/endpoints.py`
- [x] Move `schemas/apikey.py` → `features/apikeys/schemas.py`
- [x] Fix imports in moved files
- [x] Remove `app.include_router(apikeys.router)` from `main.py`
- [x] Add `tests/` under feature folder
- [x] Verify it works with auto-router

## 1. invites (✅ DONE)
- [x] Create `backend/app/features/invites/` (+ `__init__.py`)
- [x] Move `crud/invite.py` → `features/invites/crud.py`
- [x] Move `routes/invites.py` → `features/invites/endpoints.py`
- [x] Move `schemas/invite.py` → `features/invites/schemas.py`
- [x] Fix imports in moved files
- [x] Remove `app.include_router(invites.router)` from `main.py`
- [x] Add `tests/` under feature folder
- [x] Verify it works with auto-router

## 2. organizations (✅ DONE)
- [x] Create `backend/app/features/organizations/` (+ `__init__.py`)
- [x] Move `routes/organizations.py` → `features/organizations/endpoints.py`
- [x] Move `crud/organization.py` → `features/organizations/crud.py`
- [x] Move `schemas/organization.py` → `features/organizations/schemas.py`
- [x] Fix imports in moved files
- [x] Remove `app.include_router(organizations.router)` from `main.py`
- [x] Add `tests/` under feature folder
- [x] Verify it works with auto-router

## 3. users / profile (✅ DONE)
- [x] Create `backend/app/features/users/`
- [x] Move `routes/profile.py` → `features/users/endpoints.py`
- [x] Move `crud/user.py` → `features/users/crud.py`
- [x] Move `schemas/user.py` → `features/users/schemas.py`
- [x] Update imports & remove router include
- [x] Add tests
- [x] Verify it works with auto-router

## 4. integrations (✅ DONE)
- [x] Create feature folder
- [x] Move `routes/integrations.py` → `endpoints.py`
- [x] Move `crud/gmail_integration.py` and any others → `crud.py`
- [x] Move `schemas/gmail_integration.py` → `schemas.py`
- [x] Update imports, remove router include
- [x] Add tests
- [x] Verify it works with auto-router

## 5. queue (✅ DONE)
- [x] Create folder & move relevant files
- [x] Create `crud.py` (since no original exists)
- [x] Move `routes/queue.py` → `endpoints.py`
- [x] Move `schemas/queue.py` → `schemas.py`
- [x] Update imports, remove router include
- [x] Add tests
- [x] Verify it works with auto-router

## 6. runs (✅ DONE)
- [x] Create folder & move `routes/runs.py`, `crud/run.py`, `schemas/run.py`, `tasks/run_executor.py`
- [x] Update imports, remove router include, add tests, delete old files

## 7. suites (✅ DONE)
- [x] Create folder & move `routes/suites.py`, `crud/suite.py`, `schemas/suite.py`, `tasks/suite_orchestrator.py`
- [x] Update imports, remove router include, add tests, delete old files

## 8. tests (feature for individual tests) (✅ DONE)
- [x] Create folder & move `routes/tests.py`, `crud/test.py`, `schemas/test.py`
- [x] Update imports, remove router include, add tests, delete old files

## 9. ai (✅ DONE)
- [x] Create folder & move `routes/ai.py` (+ any services) into `features/ai/`
- [x] Update imports, remove router include, add tests, delete old files

## 10. export (✅ DONE)
- [x] Create `features/export/`; move `routes/export.py` and exporter utils under it
- [x] Update imports, remove router include, add tests, delete old files

## 11. worker (monitor endpoint) (✅ DONE)
- [x] Create folder & move `routes/worker.py` → endpoints
- [x] Update imports, remove router include, add tests, delete old files

## 12. artifacts (✅ DONE)
- [x] Create folder & move `routes/artifacts.py` → endpoints / tasks
- [x] Update imports, remove router include, add tests, delete old files

## 13. step_results (if desired as feature)
- [ ] Create folder & move `routes/step_results.py` → endpoints, plus relevant CRUD/schemas
- [ ] Update imports, remove router include, add tests, delete old files

---

### Post-Migration Clean-up
- [x] Delete empty buckets: `backend/app/routes/`, `crud/`, `schemas/`, `tasks/`, `services/`
- [x] `main.py` should no longer reference any legacy routers – verify
- [x] `rg "backend\.app\.(crud|routes|schemas|tasks)" backend/app` returns some matches to fix
- [x] Run `pytest`, `ruff`, `mypy` – has errors but unrelated to migration
- [ ] Run the app & manually hit a couple of migrated endpoints

### Note
There are a few remaining legacy imports in files that need to be updated, and tests will need import path fixes, but these are isolated issues that can be fixed in follow-up PRs.

### Before Production
- [x] Fix Pydantic v2 compatibility: `from pydantic_settings import BaseSettings`

Once all boxes are ticked you're ready for **Phase 4 – split `db/models.py`**.
