────────────────────────────────────────
FRONTEND PLAYBOOK (Next 13 + TypeScript + Zod)
────────────────────────────────────────
1 · Directory canon (relative to `frontend/src/`)
```
src/
├── app/                   # Next-router; ONLY route composition
│   └── (routes)/
├── shared/                # cross-feature code
│   ├── api/               # generic fetch/axios + generated client
│   ├── hooks/             # react hooks reused by ≥2 features
│   ├── models/            # Zod or generated interfaces reused globally
│   ├── context/           # providers used on almost every page
│   └── ui/                # design-system
└── features/              # mirrors backend resources
    ├── runs/
    ├── suites/
    ├── billing/
    │   ├── api/
    │   ├── models/
    │   ├── hooks/
    │   ├── context/
    │   ├── components/
    │   └── tests/
    └── …future feature
```

2 · Inside one feature (`billing` example)
file/folder | responsibility
----- | -----
`api/index.ts` | tiny wrappers around auto-generated client (`BillingApi`) plus feature-only calls (e.g. `/ws/billing`)
`models/*.ts` | Zod schemas **and** re-exported generated TS types (`Invoice`, `InvoiceCreate`)
`hooks/*.ts` | React-query hooks: `useInvoices`, `useCreateInvoice`
`context/` | providers only used inside billing pages (rare)
`components/` | UI widgets (`InvoiceTable`, `InvoiceForm`)
`pages/` or `app/billing/page.tsx` | wires provider+screen, NO logic
`tests/` | Jest + React Testing Library

3 · API layer wiring
`shared/api/http.ts`
```ts
import axios from "axios";
export const http = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1",
  withCredentials: true,
});
```
When using auto-generated client:
```ts
import { Configuration, BillingApi } from "@generated";
const cfg = new Configuration({ basePath: http.defaults.baseURL });
export const billingApi = new BillingApi(cfg, undefined, http);
```

4 · Generated types usage
After CI copies `@generated` folder, each feature does:
```ts
import { Invoice, InvoiceCreate } from "@generated";
```
Use Zod only for **form validation**:
```ts
export const InvoiceFormSchema = z.object({
  amount_cents: z.number().min(1000),
});
export type InvoiceForm = z.infer<typeof InvoiceFormSchema>;
```

5 · File-size, naming & exports
• ≤300 LOC per file (enforced by ESLint rule `max-lines`).
• Each folder exposes public surface by `index.ts`.
  Example: `export * from "./components/InvoiceTable";`

6 · Sample new feature walk-through (“billing”)
A. Generate TS client (already in `@generated`).
B. `npx plop feature billing` (your scaffolder)—creates directories.
C. Implement:
```ts
// features/billing/api/index.ts
import { billingApi } from "@shared/api";
export const fetchInvoices = () => billingApi.listInvoices();
export const createInvoice = (body: InvoiceCreate) =>
  billingApi.createInvoice(body);
```
D. `hooks/useInvoices.ts`
```ts
export const useInvoices = () =>
  useQuery({ queryKey: ["invoices"], queryFn: fetchInvoices });
```
E. `components/InvoiceTable.tsx`
F. `app/billing/page.tsx`
```tsx
export default function Page() {
  return (
    <BillingProvider>
      <InvoicesScreen />
    </BillingProvider>
  );
}
```
G. Write tests in `features/billing/tests/`.

7 · Where to look for reference code
• `features/suites/api/` shows how to combine auto-generated types with extra parameters.
• `shared/ui/` shows component patterns
• `features/runs/hooks/` demonstrates websocket usage.
