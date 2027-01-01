# FundLedger (formerly CampusOps AI)

Single-instance demonstration web application for organizations to set budgets, track spending, optionally allocate funds to people, and plan and review events. Budgets range from ₹5,000 to ₹1 crore. The original CampusOps event planning workflow remains available.

> **Round 2 Start Log:** Repository initialized and product implementation started on **29 December 2026 at ~22:20 IST** (within the published CodePulse 48 Round 2 window: 29 December 2026 10:00 IST – 1 January 2027 10:00 IST).  
> **Important Notice:** Verify fit against your official CodePulse 48 problem statement and Round 1 qualification notice before submitting. All demo roles and example events are fictional and carry no real institutional authority.

## Spending workspace

Open an event and select **Spending** to record expenses and view category totals. Adding people is optional; the budget owner can assign each person a spending limit, and the workspace shows their recorded spending against it. The owner can edit allocations and expenses. Amounts are stored in integer paise, and the dashboard computes spent and remaining amounts from recorded expenses. This is a demonstration workflow with fictional data and demo roles, not an authenticated finance system.

## Architecture

One FastAPI process serves both `/api/*` JSON routes and the built React/Vite SPA static bundle in production. In development, Vite runs separately and proxies `/api` requests to FastAPI.

```mermaid
flowchart TD
  O[Student organizer - Demo Role] --> UI[React + Vite SPA]
  F[Faculty reviewer - Demo Role] --> UI
  UI --> API[FastAPI JSON API]
  API --> ES[Event routes & service]
  API --> PS[Planning & revision service]
  API --> RS[Review state machine service]
  PS --> B[Deterministic integer-paise budgeting]
  PS --> AI[Single AI provider adapter]
  AI --> LLM[Optional Gemini / OpenAI API]
  ES --> DB[(SQLite persistent disk)]
  PS --> DB
  RS --> DB
```

### Core Guarantees

- **Exact integer paise:** Every money field is stored as nonnegative integer paise (`₹1 = 100 paise`). INR formatting happens only at display time.
- **Immutable copy-on-write versions:** Submitting a draft freezes it (`pending`). Changing an approved or `changes_requested` plan spawns a new `draft` version (`version_number = max + 1`, `parent_id = source.id`) inside one transaction while preserving earlier versions untouched.
- **Deterministic budget revision:** Essential items are never automatically reduced. Optional items are reduced by lowest priority first (5 → 1), then largest reducible headroom, then original order, never below `min_amount_paise`. Limits below essential costs or minimum bounds return an explicit shortfall and never save a misleading feasible draft.
- **Exact version reviews:** `draft → pending` (`submitted`, feasible only), `pending → approved` (feasible only), and `pending → changes_requested` (comment required). Decisions against superseded versions return `409 Conflict`.
- **Honest AI integration:** Model calls live strictly in `backend/app/services/ai_provider.py`, use server-side environment variables, validate output with the same Pydantic schemas used by manual entry, and never silently substitute demo data on failure.

## Repository Structure

```text
campusops/
  backend/
    app/
      main.py              # FastAPI app, error handlers, /api/health, SPA static serving
      config.py            # Environment config (.env supported)
      database.py          # SQLite engine (foreign_keys=ON, WAL mode)
      models.py            # Event, PlanVersion, Expense, Task, Review
      schemas.py           # Pydantic v2 request/response + AI validation schemas
      demo_data.py         # Idempotent fictional Campus Innovation Day loader
      routes/
        events.py          # GET/POST/PUT/DELETE /api/events, /load-demo, /load-showcase, /insights
        plans.py           # POST /api/events/{id}/plans, GET/PUT /api/plans/{id}, POST /revisions, PATCH /tasks/{task_id}, GET /compare/{other_id}
        reviews.py         # GET/POST /api/plans/{id}/reviews
      services/
        budgeting.py       # Integer paise totals, warnings, deterministic revision
        planning.py        # Transactional versioning & draft orchestration
        reviews.py         # Review transition state machine & guards
        ai_provider.py     # Optional Gemini/OpenAI structured output adapter
    tests/
      conftest.py
      test_campusops.py    # 15 pytest tests covering backend acceptance criteria
  frontend/
    src/
      api/client.js        # fetch wrapper + exact rupee↔paise parsing/formatting + CSV export
      components/          # Layout (floating dock + theme + role), CommandPalette (Ctrl+K), ToastProvider, RadialBudgetRing, BudgetBar, EventQuickPeek, PlanInspector, ConfirmModal, StatusBadge, Notice
      pages/               # EventsPage, InsightsPage, EventEditorPage, PlanPage, RevisionPage, ReviewPage, ApprovedPage, ComparePage
      styles/app.css       # Cinema Dark & Studio Daylight color-graded Spatial UI + responsive + print memo styles
  Dockerfile               # Multi-stage single-service production build
  render.yaml              # Render deployment blueprint with persistent SQLite disk
  requirements.txt
  .env.example
```

## Local Setup & Run Guide

### Prerequisites

- Python 3.12+ (tested locally on Python 3.15.0)
- Node.js 20+ and npm (tested locally on Node v22.23.5, npm 10.9.9)

### 1. Backend Environment

```powershell
# Windows PowerShell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

*(Optional: configure `AI_PROVIDER` as `gemini` or `openai`, plus `AI_MODEL` and `AI_API_KEY` in `.env`. Never commit `.env` or paste keys into chat. The entire workflow works without AI credentials using Manual or clearly labeled Demo plans.)*

### 2. Frontend Dependencies & Build

```powershell
cd frontend
npm install
npm run build
cd ..
```

### 3. Run Single-Process Server (Production-like)

```powershell
$env:PYTHONPATH = "backend"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000`. Health check: `http://127.0.0.1:8000/api/health`.

### 4. Local Development Mode (Hot Reload)

Terminal 1 (FastAPI):
```powershell
$env:PYTHONPATH = "backend"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

Terminal 2 (Vite dev server with `/api` proxy):
```powershell
cd frontend
npm run dev
```

Open `http://localhost:5173`.

## Running Tests

```powershell
.\.venv\Scripts\python.exe -m pytest backend\tests -v
```

Latest verified run: **16 passed, 1 Starlette deprecation warning** covering:
- Health readiness check
- Event creation, deletion (`DELETE /api/events/{id}`), & rejection of zero attendance, negative money, empty title, malformed date
- Manual plan persistence with exact integer paise across simulated app restart
- Task due date validation (`due_date <= event_date`) & execution progress toggle on approved/frozen plans (`PATCH /api/plans/{id}/tasks/{task_id}`)
- Idempotent demo seed & exact ₹20,000 → ₹12,000 revision preserving essentials
- Rejection of revisions below essential costs and below optional minimums
- Deterministic priority/headroom tie-breaking
- Arbitrary version history comparison (`GET /api/plans/{base}/compare/{target}`) & cross-event guard
- Review state machine, frozen versions, required comment for `changes_requested`, superseded version rejection
- Blocking submission of infeasible drafts
- Spawning a new draft on event detail updates
- Recoverable AI adapter handling for missing credentials, timeout, malformed JSON, and valid mocked response
- Idempotent 3-event showcase seed (`POST /api/events/load-showcase`) & portfolio analytics (`GET /api/events/insights`)

## Deployment Blueprint

`Dockerfile` and `render.yaml` package both the compiled React frontend and FastAPI server into a single container using a mounted persistent disk at `/data/campusops.db` (`numInstances: 1`).

1. Confirm your hosting account and tier before provisioning paid resources.
2. Connect the repository to a Docker-capable host (e.g., Render with the included `render.yaml`).
3. Mount a persistent disk at `/data` and set `DATABASE_PATH=/data/campusops.db`.
4. Optionally add `AI_PROVIDER`, `AI_MODEL`, and `AI_API_KEY` as host environment secrets.
5. Set the health check path to `/api/health`.
6. After deploy, open the public URL in a private/incognito browser and run the full demo (`Load example` → revise to `₹7,000` shortfall → revise to `₹12,000` → accept → submit → switch to Faculty reviewer → approve → refresh).

*Note: No public live URL has been provisioned yet pending hosting account selection.*

## Three Planned Improvements for Round 3

1. **Side-by-side arbitrary version history diff:** Compare any two versions (`v1` vs `v3`, not just the immediate revision result), highlighting added, removed, and modified expenses and tasks.
2. **Task dependency & milestone timeline:** Add optional `depends_on` relationships and pre-event readiness alerts when a blocking task is due after a dependent task.
3. **Richer revision explanations & exportable approval memo:** Generate print/PDF-ready budget approval memos with exact item-by-item cut rationales, scope trade-off checklists, and full audit timestamps.

## Disclosures

- **AI coding & planning assistant:** Google Antigravity (Gemini) was used to draft the pre-event architecture specification and implement backend/frontend code and tests during the Round 2 window.
- **Open-source frameworks & libraries:** FastAPI, Uvicorn, SQLAlchemy, Pydantic, httpx, python-dotenv, pytest, React, React Router, Vite, and Google Fonts (`Instrument Sans`).
- **Pre-existing inputs:** Pre-event planning documents (`CampusOps-Antigravity-handoff.md`, `CampusOps-blueprint.md`, and `campusops-architecture-spec.md`) were prepared strictly as planning material before Round 2. No product code existed prior to Round 2.
- **Demo data & roles:** All example event records (`Campus Innovation Day`) and role views (`Student organizer` / `Faculty reviewer`) are fictional demonstration data.
