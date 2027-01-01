# FundLedger — architecture and build plan

Baseline: GitHub main at commit 537ce6d (1 January 2027). This plan is based on the checked source, 16 passing backend tests, and a successful frontend build. The app is local; no public deployment has been verified.

## 1. Product contract and diagram key

FundLedger helps clubs, teams, and organizations create a ₹5,000–₹1 crore budget, optionally allocate funds to people, record or request expenses, and understand spending. Event planning remains an optional module. “Spend” means recording an expense; FundLedger does not transfer money.

**Dotted border = already built in the repository, but possibly demo-only.** Solid border = still to build. In tables, [x] means built and [~] means a foundation exists but needs the named work. Completed work is ~~struck through~~.

### End-to-end journey

~~~mermaid
flowchart LR
  O[Create organization] --> A[Sign in]
  A --> B[Create budget]
  B --> C[Optionally invite people]
  C --> D[Set allocations]
  D --> E[Record or request expense]
  E --> F[Validate funds]
  F --> G[Owner approves]
  G --> H[Post expense]
  H --> I[Charts and history]
  I --> J[Export and audit]
  B --> P[Optional event plan]
  P --> R[Revise and review plan]
  classDef built fill:#fff8ed,stroke:#826e59,stroke-width:2px,stroke-dasharray:5 5;
  classDef todo fill:#fff8ed,stroke:#826e59,stroke-width:2px;
  class B,D,I,P,R built;
  class O,A,C,E,F,G,H,J todo;
~~~

Dotted blocks are the current **demo foundation**. Budget creation still requires an event date and sends hidden attendance=1; allocations and expenses currently have no user identity or server permissions. Expense approval, invitations, audit, and real organizations are planned.

## 2. What is built today

~~~mermaid
flowchart TB
  UI[React routes and cream/dark UI] --> Client[API client]
  Client --> API[FastAPI]
  API --> Events[Event/workspace routes]
  API --> Spending[Spending routes]
  API --> Plans[Plan/revision routes]
  API --> Reviews[Plan review routes]
  Plans --> AI[Optional AI adapter]
  Plans --> Rules[Deterministic budget rules]
  Events & Spending & Plans & Reviews --> DB[(SQLite)]
  classDef built fill:#fff8ed,stroke:#826e59,stroke-width:2px,stroke-dasharray:5 5;
  class UI,Client,API,Events,Spending,Plans,Reviews,AI,Rules,DB built;
~~~

| Feature | State | Source and remaining limit |
|---|---|---|
| ~~React/Vite app, routes, responsive cream UI~~ | [x] | frontend/src/App.jsx, pages, styles; build succeeds. |
| ~~Budget create/list/edit/delete~~ | [~] | backend/app/routes/events.py, EventEditorPage.jsx; data model is Event with required event_date and hidden attendance=1. |
| ~~₹5,000–₹1 crore validation~~ | [x] | EventBase in backend/app/schemas.py uses integer paise. |
| ~~Optional people and allocation limits~~ | [~] | BudgetMember and spending.py; no invitations or verified person identity. |
| ~~Expense entry/edit, category bars and totals~~ | [~] | SpendingEntry and SpendingPage.jsx; no approval, receipt, void, paging, or audit. |
| ~~Plan versions, deterministic revision and compare~~ | [x] | plans.py, planning.py, budgeting.py. Plan estimates are distinct from actual spending. |
| ~~Plan review decisions~~ | [~] | reviews.py persists decisions; browser role selector is not authorization. |
| ~~Optional AI suggestion~~ | [~] | ai_provider.py supports configured providers; live credentials/calls were not verified. |
| ~~SQLite and Docker/Render files~~ | [~] | database.py, Dockerfile, render.yaml; no migrations, hosted service, backup or restore drill. |
| ~~Automated checks~~ | [~] | 16 backend tests and frontend build pass. CI and full browser suite are missing. |

Current tables: events, budget_members, spending_entries, plan_versions, expenses (plan estimates), tasks, reviews. Current browser pages: budgets, editor, spending, insights, plan, revision, compare, review, approval. Existing API families: /api/events, /api/events/{id}/ledger, /members, /spending, /api/plans, /reviews, /api/health. Check FastAPI /docs for exact schemas before changing clients.

### Gaps that affect the design

1. Every current API route is anonymous. The role switch is stored in browser local storage and has no server authority. A public multi-user finance app requires real access control.
2. A general budget needs title, limit, owner, and optional period. Attendance and mandatory event date belong only to the optional event module.
3. Expense is a planned line item, while SpendingEntry is actual spending. Never add both into a “spent” total.
4. SQLAlchemy create_all cannot safely transform existing data. Use versioned migrations and back up the current database.
5. Ledger checks calculate sums before commit; concurrent writes could overspend. Pending requests and void history are missing.
6. render.yaml is a deployment blueprint with a paid tier, not evidence of deployment. Never expose API keys in the browser or repository.

## 3. Target architecture

Keep React/Vite + FastAPI. Put identity, permissions, money calculations, state transitions, reporting, and audit on the server. SQLite is fine locally; use a migrated, backed-up production database, preferably managed PostgreSQL for multi-user traffic. Serve compiled frontend and API on one HTTPS origin.

~~~mermaid
flowchart TB
  subgraph Browser[React/Vite]
    Shell[Navigation, theme, errors]
    Workspace[Budget list and setup]
    People[People and allocations]
    Ledger[Expense ledger]
    Queue[Approval queue]
    Charts[Charts and exports]
    Planner[Optional plan module]
  end
  subgraph API[FastAPI /api/v1]
    Auth[Session and authorization]
    Org[Organization/workspace service]
    Funds[Allocation/balance service]
    Spend[Spending/reservation service]
    Decision[Expense approval service]
    Report[Reporting service]
    Plan[Plan service]
    AI[Optional AI adapter]
    Audit[Audit writer]
  end
  DB[(Migrated production database)]
  Files[(Private receipt storage)]
  Shell --> Workspace & People & Ledger & Queue & Charts & Planner
  Workspace & People & Ledger & Queue & Charts & Planner --> Auth
  Auth --> Org & Funds & Spend & Decision & Report & Plan
  Plan --> AI
  Spend & Decision --> Audit
  Org & Funds & Spend & Decision & Report & Plan & Audit --> DB
  Spend --> Files
  classDef built fill:#fff8ed,stroke:#826e59,stroke-width:2px,stroke-dasharray:5 5;
  classDef todo fill:#fff8ed,stroke:#826e59,stroke-width:2px;
  class Shell,Workspace,People,Ledger,Charts,Planner,Plan,AI built;
  class Auth,Org,Funds,Spend,Decision,Report,Audit,Queue,DB,Files todo;
~~~

Dotted target nodes represent foundations requiring production work; the database node is solid because migration and operations are still missing.

### Data model

| Entity | Main fields | Rule |
|---|---|---|
| users | id, email, display_name, auth_identity, timestamps | Resolve actor from verified session. |
| organizations | id, name, currency=INR, created_by | Top-level data boundary. |
| memberships | organization_id, user_id, role, status | Unique user per organization; owner/admin/member/viewer. |
| budget_workspaces | id, organization_id, title, description, budget_limit_paise, optional period, status, version | No required attendance or date. Archive rather than accidental deletion. |
| allocations | workspace_id, membership_id, limit_paise | Optional person limit. |
| expense_entries | workspace_id, actor_id, allocation_id nullable, category, description, amount_paise, incurred_on, status, version | Pending, posted, rejected or voided; integer paise. |
| expense_decisions | expense_id, reviewer_id, decision, comment, timestamp | Append-only. |
| receipt_objects | expense_id, private key, MIME type, size | Private binary storage in later release. |
| audit_events | org_id, actor_id, entity/id, action, before/after summary, timestamp | Append-only; no secrets. |
| plan_versions/items/tasks/reviews | optional event-plan records linked to workspace | Planned estimates, never actual spending. |

**Migration:** Back up existing SQLite data. Add versioned migrations. Preserve event IDs, spending and plan history. Keep /api/events temporarily while new /api/v1/workspaces is introduced. If renaming the physical events table is risky, keep its name temporarily and document the debt. Never reset existing user data to pass a migration.

### Server-side money equations

~~~text
budget_limit_paise: integer, 500_000..1_000_000_000 on creation
posted_spent = SUM(posted expenses)
pending_reserved = SUM(pending expenses)
workspace_remaining = budget_limit - posted_spent
workspace_available = budget_limit - posted_spent - pending_reserved
person_available = person allocation - person's posted - person's pending
owner_available = budget_limit - SUM(active allocations)
                  - owner's posted - owner's pending
~~~

Recheck limits inside one database transaction for every change. Use a workspace version check or row lock so two requests cannot spend the same balance. Return 409 for stale updates, 422 for invalid amounts. Rejection releases pending reservation; voided entries remain in history but stop affecting current totals. Use no floating point for money. Store timestamps in UTC; display INR and local dates in the browser.

### Authorization

| Action | Owner | Admin | Member | Viewer |
|---|---:|---:|---:|---:|
| Create/edit/archive budget | Yes | Configurable | No | No |
| Invite/set allocations | Yes | Yes | No | No |
| View organization budgets | Yes | Yes | Assigned only | Assigned read-only |
| Submit own expense | Yes | Yes | Within allocation | No |
| Approve/reject expense | Yes | Configurable | No | No |
| Directly post owner expense | Yes | Configurable | No | No |
| Use plan editor | Yes | Yes | Configurable | No |

Enforce permissions in API dependencies and scoped database queries. Hiding a button is not security. Disable demo-role switching in production.

### New API contract

| Endpoint | Purpose |
|---|---|
| GET/POST /api/v1/organizations | Authorized list/create. |
| GET/POST /api/v1/organizations/{org_id}/members | List/invite; owner/admin writes. |
| GET/POST /api/v1/organizations/{org_id}/workspaces | Budget list/create. |
| GET/PATCH /api/v1/workspaces/{id} | Detail/edit/archive with version check. |
| GET/POST/PATCH /api/v1/workspaces/{id}/allocations | Optional people limits. |
| GET/POST/PATCH /api/v1/workspaces/{id}/expenses | Paginated ledger, create, correction/void. |
| POST /api/v1/expenses/{id}/decision | Approve/reject pending request. |
| GET /api/v1/workspaces/{id}/summary | Cards and category/person/month series. |
| GET /api/v1/workspaces/{id}/export.csv | Authorized filtered ledger export. |
| GET /api/v1/workspaces/{id}/audit | Paginated owner/admin history. |
| GET/POST /api/v1/workspaces/{id}/plans | Optional plan module. |

Use one error shape: code, message, details[{field, issue}]. Publish OpenAPI examples; paginate and stably sort lists. Never trust client-supplied actor IDs. Expense creation and decisions need idempotency keys so retries do not duplicate money.

### Screens

1. Organization onboarding: create/join, sign in/out, access denied.
2. Budget list: search, status, limit, spent, remaining, create.
3. Budget form: title, amount, optional period/notes; no attendance.
4. Overview: budget, spent, available, pending, category/person/month charts.
5. People: invite, allocate, edit limit, per-person balance.
6. Expenses: add/request, filters, status, edit/void with reason, later receipt.
7. Approvals: pending queue, approve/reject and decision history.
8. Reports: filters, CSV, planned versus actual when plan exists.
9. Optional plan/review: existing planner with clear estimate labels and real permissions.
10. Settings: organization, roles, archive/export, later notifications.

Each screen needs loading, empty, validation, error and success states. Use current cream mode as default, restrained accents, accessible contrast and visible focus rings. Keep dark mode optional. Test mobile and keyboard use. Never claim real payment capability.

## 4. Stages and gates

**Release 1:** secure, deployable organization budgets, optional people, allocation limits, expense requests/approval, charts and persistence. **Release 2:** receipts, deeper audit/export, planned-versus-actual and AI/planner improvements.

### Stage 0 — protect baseline
- [x] 16 backend tests and frontend build pass.
- [ ] Inventory existing API and UI fields into docs/API_CONTRACT.md.
- [ ] Add CI for tests and build.
- [ ] Test delete-with-spending, budget/allocation reduction, moving an expense, money bounds and repeated requests; fix failures.
- [ ] Back up current SQLite demo data before migrations.
- **Gate:** clean CI, no secrets/database committed, data backup exists.

### Stage 1 — general workspace domain
- [ ] Add versioned migrations; remove attendance from general budget contract and make dates optional.
- [ ] Rename visible Event labels to Workspace/Budget, retaining compatibility routes until client migration.
- [ ] Distinguish planned estimates and actual expenses. Add optimistic version field.
- [ ] Add generic organization seed data and migration-preservation tests.
- **Gate:** old budgets/plans/spending survive; new budget needs no attendance or date.

### Stage 2 — identity and organization isolation
- [ ] Choose a maintained auth system with verified sessions, secure cookies, CSRF controls where needed, and proper password hashing or managed identity. Do not handwrite cryptography.
- [ ] Add organizations, memberships, invitations and server-side permissions to every route.
- [ ] Add sign-in/onboarding/member screens; make demo role local-only.
- [ ] Test cross-organization URL guessing and role restrictions.
- **Gate:** two users cannot access or alter each other's organization by changing a URL/body.

### Stage 3 — spending and approvals
- [ ] Refactor spending.py into a transaction-safe service with shared balance calculations.
- [ ] Add member pending requests, owner direct posting, approve/reject, correction/void, actor identity and history.
- [ ] Add approval queue, paging, pending/posted/available display and clear insufficient-fund errors.
- [ ] Test idempotency and simultaneous requests.
- **Gate:** no accepted operation exceeds total budget or a person's limit; rejection frees reservation.

### Stage 4 — reporting, UX, first deployment
- [ ] Add category/person/month summary. Make filters, exports and chart totals reconcile.
- [ ] Protect CSV from spreadsheet formulas; finish mobile, keyboard, empty and error states.
- [ ] Deploy frontend/API to one HTTPS origin with migrated persistent DB, secrets, health check, backups and restore guide. Paid host tier requires owner's choice.
- [ ] Verify member request → owner approval → chart/balance after refresh in a private browser.
- **Gate:** public URL works, data survives redeploy and no anonymous mutation is possible.

### Stage 5 — receipts, audit, planned versus actual
- [ ] Add private receipts with type/size limits and authorized retrieval.
- [ ] Add append-only audit of limit changes, decisions, corrections and voids.
- [ ] Link optional plan items to actual expenses; show estimate, committed, actual and variance separately.
- **Gate:** unauthorized users cannot fetch receipts/audit; reports reconcile to ledger.

### Stage 6 — optional planning and AI
- [ ] Make existing deterministic revisions and plan reviews organization-aware; plan approval is separate from expense approval.
- [ ] Keep AI optional, server-side, schema-validated and cost/time limited. AI must never approve or post spending.
- [ ] Improve comparisons and manual fallback; test malformed or slow AI output.
- **Gate:** spending works without an AI key; plans do not alter posted spending.

### Stage 7 — release operations
- [ ] Add structured logs without sensitive data, monitoring, rate limits, dependency policy, backup schedule, restore drill and retention notes.
- [ ] Run backend/frontend/browser/accessibility/recovery checks.
- [ ] Tag release; add verified live URL, screenshots and limitations to README.
- **Gate:** fresh visitor understands the product and authorized user can complete the workflow; recovery is tested.

## 5. Split for Codex and Antigravity

Work one stage at a time. Use separate branches and PRs. Freeze OpenAPI examples before frontend integration. Do not edit the same files simultaneously. Merge backend contract first, then UI.

| Stage | Codex owns | Antigravity owns | Shared handoff |
|---|---|---|---|
| 0 | API inventory, money tests, CI | UX audit and owner/member sketches; no API edits | Endpoint list and failure log |
| 1 | Migrations, schemas, compatibility, preservation tests | Generic budget UI and wording | OpenAPI examples and migration notes |
| 2 | Auth, organization queries, permission tests | Onboarding, member UI, route guards | Role/session/error contract |
| 3 | Transactional ledger and decisions | Ledger and approval UI | Status/error definitions |
| 4 | Summary/export API and deployment | Charts, accessibility, browser QA | Fictional end-to-end script |
| 5 | Receipt security, audit, variance API | Upload, activity and variance UI | Storage/retention policy |
| 6 | AI/plan service security | Planning UI and explanations | AI-off test and vocabulary |
| 7 | Backup/restore and release checks | Walkthrough/screenshots/usability | Release checklist |

### Instructions for either coding agent

Read this file, README and the current source. State the stage and exact files to change. Branch from latest main as stage-N-short-name. Work only on your assigned side; report any proposed API-contract change before implementing it. Preserve old data and routes through migrations. Do not force-push or commit .env, database files, credentials, receipts, node_modules or build output. For each feature: implement validation and permissions, connect UI with loading/error/empty states, add focused tests, run backend tests and frontend build, then try the stage's browser journey. In the handoff report list changed files, API/migration changes, actual test results, UI screenshots, known limits and next dependency. Never claim deployment, real auth or live AI use unless verified.

### Owner review at each gate

- Can you try the new step in the browser and explain it in one sentence?
- Are paise totals correct after refresh and edited expenses?
- Does the server block unauthorized calls, beyond hiding buttons?
- Do the old sample budgets and plan versions still open?
- Are CI and the GitHub branch/PR visible?
- If a hosted URL is claimed, does it open in a private browser?

**Immediate next action:** Start Stage 0. Codex inventories the API and adds money-path regression tests. Antigravity sketches owner/member screens without altering backend contracts. Review the API contract and test findings before Stage 1.
