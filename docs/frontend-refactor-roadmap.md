# Frontend Compliance & Refactor Roadmap

*Last updated: 2025-05-14*

> Goal: bring everything under `frontend/` in line with the **Frontend Playbook** and repo hygiene rules (≤ 300 LOC/file, generated OpenAPI client, canonical directory layout, etc.).

---

## 0 · Preparation

1. Ensure `pnpm install` passes and all tests/lint/type-checks are green on branch cut.
2. Make sure spec file is current: `make openapi`.
3. Generate TS client to establish baseline diff:
   ```bash
   pnpm --filter frontend run openapi:generate
   git add frontend/src/generated && git commit -m "chore: baseline generated client"
   ```

---

## 1 · Directory Hygiene & Dead Code Removal

| Task | Description | Owner |
| ---- | ----------- | ----- |
| 1.1 | **Delete duplicate component tree** `src/components/**` after verifying nothing unique remains (all equivalents exist in `src/shared/ui/`). | |
| 1.2 | **Remove empty / stray dirs**: `src/context/`, any `*.DS_Store`. Add a CI check if needed. | |
| 1.3 | **Move contents of `src/lib/**`**
  - `utils.ts` → `src/shared/utils`
  - `hooks.tsx` → `src/shared/hooks`
  - keep `api/http.ts` & `client.ts` in `src/shared/api/` until migration completes.
| 1.4 | **Relocate `src/types/**`** to `src/shared/models` (or split into per-feature files).
| 1.5 | Delete unused root file `components.json` (confirm no code gen relies on it). | |

PR 1 should touch only FS moves/deletions, **no logic changes**. Run `pnpm lint --fix` to update import paths automatically (`eslint-plugin-import` can auto-fix with path aliases once added in Phase 3).

- [ ] **Delete duplicate component tree** `src/components/**` after verifying nothing unique remains (all equivalents exist in `src/shared/ui/`).
- [ ] **Remove empty / stray dirs** such as `src/context/` and any `*.DS_Store` files (add a CI check if needed).
- [ ] **Move contents of `src/lib/**`**:
  - `utils.ts`  → `src/shared/utils`
  - `hooks.tsx` → `src/shared/hooks`
  - keep `api/http.ts` & `client.ts` in `src/shared/api/` until migration completes.
- [ ] **Relocate `src/types/**`** to `src/shared/models` (or split into per-feature files).
- [ ] **Delete unused root file** `components.json` (confirm no code-gen relies on it).

---

## 2 · Oversized File Refactors (< 300 LOC)

| File | LOC | Action |
| ---- | --- | ------ |
| `features/studio/components/Studio.tsx` | 2518 | Split into page skeleton + ~8 sub-components (sidebar, timeline, code editor, etc.). |
| `features/studio/components/ActionItem.tsx` | 1158 | Extract primitive components + hook for logic. |
| `lib/api.ts` | 937 | **Delete** (replaced by generated client). |
| `app/tests/[slug]/page.tsx` | 825 | Move fetch/state logic to `features/tests/hooks/useTestDetail.ts`. UI parts to `components/`. |
| _… see audit for full list_ | | |

**Target: every file ≤ 300 LOC. Primary offenders:**

- [ ] `features/studio/components/Studio.tsx` – 2 518 LOC → split into page skeleton + sub-components (sidebar, timeline, code-editor, etc.).
- [ ] `features/studio/components/ActionItem.tsx` – 1 158 LOC → extract primitive components + custom hook.
- [ ] `lib/api.ts` – 937 LOC → **delete** (fully replaced by generated OpenAPI client).
- [ ] `app/tests/[slug]/page.tsx` – 825 LOC → move data logic to `features/tests/hooks/useTestDetail.ts`; keep UI in feature components.
- [ ] Remaining large files (`app/suites/**`, `shared/ui/sidebar.tsx`, etc.) – refactor until compliant.

Ensure ESLint `max-lines` rule (added in Phase 3) passes before closing this phase.

---

## 3 · Tooling Guards (ESLint + TSConfig)

1. **ESLint rules**
   ```js
   // eslint.config.mjs
   {
     rules: {
       "max-lines": ["error", 300, { ignoreComments: true }],
       "no-restricted-imports": [
         "error",
         {
           "patterns": ["../generated/*", "../../generated/*"],
         },
       ],
     },
   }
   ```
2. **Path aliases** in `tsconfig.json`:
   ```json
   "paths": {
     "@shared/*": ["./src/shared/*"],
     "@features/*": ["./src/features/*"],
     "@generated": ["./src/generated"],
     "@app/*": ["./src/app/*"]
   }
   ```
3. Update import statements (use `eslint --fix` + IDE rename).

---

## 4 · OpenAPI Client Migration

1. Run generator (`openapi-typescript-codegen --client react-query`) to emit hooks **or** keep fetch client + manual hooks.
2. For each feature:
   - Create `features/<domain>/api/index.ts` that wraps generated client (example already in audit).
   - Replace calls to legacy `api.ts`/`http` with new wrapper.
3. Delete `src/lib/api.ts` once _all_ references removed (grep check).
4. Remove deprecated exports from `shared/api/client.ts`, then delete file.

CI: add job to run generator + `git diff --exit-code` to block stale commits.

---

## 5 · Route Files Simplification

Replace logic-heavy `app/**/page.tsx` with:
```tsx
export { Page as default } from "@features/tests/page";
```
The `Page` component lives next to its hooks/components and stays < 100 LOC.

---

## 6 · Final Cleanup & Enforcement

1. Add `.eslintignore` / `.prettierignore` entries for `src/generated/**`.
2. Verify Tailwind `content` paths include `src/shared/ui` & moved feature paths.
3. Delete `.next/` from repo if accidentally committed; ensure `.gitignore` covers it.
4. Run full pipeline:
   ```bash
   pnpm lint && pnpm typecheck && pnpm test
   ```
5. Merge `feat/frontend-compliance` into `main` after review.

---

## 7 · Follow-up Nice-to-Haves

* Switch to **openapi-typegen** once stable (produces smaller bundle).
* Add Lighthouse CI for page-weight regression tests.
* Adopt component-level Storybook for `shared/ui`.

---

### Progress Checklist

- [ ] Phase 0 completed
- [ ] Phase 1 merged
- [ ] Phase 2 merged
- [ ] Phase 3 merged
- [ ] Phase 4 merged
- [ ] Phase 5 merged
- [ ] Phase 6 merged

---

*Feel free to append notes or checkboxes as work progresses.*
