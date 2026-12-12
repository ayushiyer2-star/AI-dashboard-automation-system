# Enterprise AI Dashboard Automation

Import data (CSV / Excel / JSON / XML or a database), let the platform clean it, generate dashboards, and query them in natural language. Version 2 turns the single-file prototype into a three-tier application:

| Layer | Stack | Responsibility |
|---|---|---|
| **Frontend** | HTML/CSS + vanilla JS modules, Chart.js, SheetJS, PptxGenJS (unchanged from the prototype) | UI, charts, file parsing, PPTX/HTML report export, offline fallback |
| **Backend** | FastAPI, SQLAlchemy 2, PostgreSQL (SQLite for zero-setup dev), JWT + RBAC | REST API, persistence of datasets & dashboards, server-side cleaning pipeline, auth, audit, rate limiting |
| **AI layer** | Claude API (Anthropic Python SDK), default model `claude-opus-5-5` | Grounded Q&A via data tools, dashboard design, insights, executive report narrative |

The Ollama / GPT-OSS engine is gone. All AI now goes through the backend to the Claude API; the API key lives only on the server.

```
browser ──► nginx (frontend, :8080) ──► FastAPI (/api/v1) ──► PostgreSQL
                                             │
                                             └──► Claude API  (tool calls run the analytics engine
                                                               over the stored dataset)
```

## Quick start (local, Windows)

Double-click **`start.bat`** in the project folder. The browser opens by itself; keep the black window open while you use the app and close it to stop. From a PowerShell window in the project folder:

```powershell
.\start.bat
```

This needs Python 3.11+. The first run creates `backend\.venv` and installs dependencies (and repairs it later if it breaks), copies `.env.example` to `.env`, and serves **app + API on http://localhost:8050** (API docs: http://localhost:8050/api/v1/docs). If another program holds port 8050 it moves to the next free port and prints the address; if the app is already running, it reuses that copy instead of starting a second one. (Calling `scripts\dev.ps1` directly needs `powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1`, because Windows blocks scripts by default.) With no database configured it uses SQLite at `backend\app.db`.

To turn on the AI layer, put your key in `.env`:

```
ANTHROPIC_API_KEY=sk-ant-...
```

Without a key the app still works: every AI surface falls back to the deterministic local engine and the UI shows "local engine" (Settings → AI Engine shows the status, and **Test connection** checks reachability).

## Single-file version (no server)

[`Dashboard_Automation.html`](Dashboard_Automation.html) is the whole app in one file: double-click it, open **Settings → AI Engine**, paste an Anthropic API key and click **Save key**. Claude is then called straight from the browser ([standalone/claude-browser.js](standalone/claude-browser.js) is a port of `backend/app/ai` and the analytics engine, with the same prompts, schemas and data tools). The key stays in that browser only and is never written into the file, so the file is safe to share; each person uses their own key. Datasets and dashboards are kept in browser storage. Rebuild it after frontend changes with `python scripts/build_standalone.py`.

## Production-style stack (Docker)

```powershell
Copy-Item .env.example .env   # then set POSTGRES_PASSWORD, ANTHROPIC_API_KEY, JWT_SECRET, ADMIN_PASSWORD, AUTH_ENABLED=true
docker compose up -d --build
```

Open http://localhost:8080. Services: `db` (PostgreSQL 16, persistent volume), `backend` (uvicorn, non-root, health-checked), `frontend` (nginx serving the SPA and proxying `/api`).

## The AI layer

Code: [backend/app/ai](backend/app/ai).

- **Grounded answers, not guesses.** For questions about data, Claude gets the dataset *profile* (schema + statistics, never the raw table) and five tools backed by the analytics engine in [analytics.py](backend/app/services/analytics.py): `aggregate`, `time_series`, `correlations`, `segment_change`, `sample_rows`. It calls them (in parallel when independent), and the backend runs a tool-use loop (max `AI_MAX_TOOL_ITERATIONS`) before Claude writes the answer. The UI shows which queries ran.
- **Structured outputs** (JSON schema) for dashboard specs, insights and reports. Dashboard specs are re-validated against real columns and allowed chart types before use.
- **Model policy** is in one place ([client.py](backend/app/ai/client.py)): allow-listed models (`CLAUDE_ALLOWED_MODELS`), per-request effort (`low`…`max`), retries/timeouts, prompt caching of the stable system prompt and tools, and **server-side refusal fallback** (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`) on Opus/Sonnet, so a declined request is re-run on Anthropic's recommended fallback model. Haiku has no server-side fallback, so it is skipped there. Turn it off with `CLAUDE_REFUSAL_FALLBACK=false`.
- **Safety & governance:** per-user rate limit (`AI_RATE_LIMIT_PER_MINUTE`), every call audited in `ai_request_logs` (user, task, model, tokens, latency, outcome, request id), admin usage report at `GET /api/v1/ai/usage`. AI text is rendered through an escaping markdown renderer, so model output can't inject HTML.

| Endpoint | Purpose |
|---|---|
| `GET  /api/v1/ai/status?probe=true` | Configured / reachable / default model |
| `POST /api/v1/ai/ask` | NL question (optionally scoped to a dataset, page section and page facts) |
| `POST /api/v1/ai/dashboard-spec` | Prompt → chart types + column mapping |
| `POST /api/v1/ai/insights` | Headline, trend, correlation, root cause, recommendations |
| `POST /api/v1/ai/report` | Executive narrative for board/investor/quarterly/annual reports and PPTX |

Frontend integration: [frontend/assets/js/ai/ai-layer.js](frontend/assets/js/ai/ai-layer.js) routes the dashboard prompt bar, CFO / insights / predictive / comparison / what-if / Jira bars, the chart copilot, "Create with AI", the Home builder, AI Analysis and the report generators to these endpoints, each with a local fallback.

## Editable dashboards

Every dashboard is a list of editable widgets ([chart-engine.js](frontend/assets/js/dashboard/chart-engine.js), [editor.js](frontend/assets/js/dashboard/editor.js)):

- **27 chart types** in five groups: comparison (bar, horizontal, stacked, 100% stacked, radar, pareto), trend (line, area, stacked area, stepped, running total, bar + line on two axes, waterfall), composition (pie, doughnut, half doughnut, polar, treemap, funnel), distribution (histogram, scatter, bubble, heatmap) and single value (KPI with sparkline, gauge, table).
- **Per chart:** type, title (click to rename), dimension, metric, aggregation (sum/avg/count/min/max/median/distinct), split-by series, secondary metric, sort, top N, bins, target, palette, colour, width (⅓/⅔/full), height, number format, legend, data labels, grid, smoothing, query caption. Duplicate, delete, move, drag to reorder, download PNG or CSV.
- **Dashboard-wide:** add charts from a searchable gallery, a filter that applies to every chart and KPI, change dimension/metric/split on all charts at once, editable KPI cards (metric, aggregation, format, label), rename the dashboard by clicking its title, undo/redo (Ctrl+Z / Ctrl+Y).
- Layout is saved in the dashboard's `mapping` JSON (`widgets`, `kpis`, `filter`), so no schema change was needed. Claude's dashboard designer can pick from the same chart types.

## Other API

| Endpoint | Notes |
|---|---|
| `GET /api/v1/health`, `/health/ready` | Liveness / readiness (DB check) |
| `POST /api/v1/auth/login`, `GET /auth/me`, `GET /auth/config` | JWT auth |
| `GET/POST/PATCH /api/v1/users` | User admin (admin role) |
| `GET/PUT/DELETE /api/v1/datasets…`, `GET /datasets/{id}/profile` | Datasets (PUT is an upsert; client ids are kept) |
| `POST /api/v1/datasets/clean` | Server cleaning: trim, dedupe, type coercion, median imputation, IQR outlier flags |
| `GET/PUT/DELETE /api/v1/dashboards…`, `DELETE /api/v1/workspace` | Dashboards / clear workspace |

**Roles:** `viewer` (read) < `analyst` < `editor` (write data) < `admin` (users, usage, everything). Non-admins see only their own datasets and dashboards. With `AUTH_ENABLED=false` (default for local dev) every request runs as a local admin and no login is shown; with it on, the admin from `ADMIN_EMAIL`/`ADMIN_PASSWORD` is seeded on first start.

## Project layout

```
backend/
  app/
    ai/          client.py (Claude gateway) · prompts.py · tools.py · service.py
    api/         deps.py (auth, RBAC, rate limit) · v1/{health,auth,data,ai}.py
    core/        config.py (env settings) · security.py (JWT, PBKDF2) · logging.py (JSON logs + request ids)
    db/ models/ schemas/
    services/    analytics.py (analytics + cleaning engine)
  tests/         API, analytics, AI loop (with a fake Claude client), auth/RBAC
frontend/
  index.html  login.html  nginx.conf
  assets/css/app.css
  assets/js/lib/api.js           backend client, sync, safe markdown
  assets/js/core/ · features/    the prototype's modules (one file per feature)
  assets/js/integration/         server persistence + server cleaning
  assets/js/ai/ai-layer.js       Claude integration
docker-compose.yml  .env.example  scripts/{dev,test}.ps1
```

## Tests

```powershell
.\scripts\test.ps1
```

Runs pytest (21 tests; the Claude client is faked, so no API calls or cost), ruff, and a syntax check of every frontend module.

## Configuration

All settings are environment variables. See [.env.example](.env.example). The main ones: `ANTHROPIC_API_KEY`, `CLAUDE_MODEL`, `CLAUDE_EFFORT`, `DATABASE_URL`, `AUTH_ENABLED`, `JWT_SECRET`, `ADMIN_EMAIL` / `ADMIN_PASSWORD`, `POSTGRES_PASSWORD`, `CORS_ORIGINS`.

No secret has a built-in default. With `AUTH_ENABLED=true` the API refuses to start until `JWT_SECRET` (32+ characters) is set, and needs `ADMIN_PASSWORD` (8+) to create the first admin; `docker compose` needs `POSTGRES_PASSWORD`. `.env` is git-ignored, so keep real values there.

## Known limits / next steps

- Schema is created with `create_all` on startup; add Alembic migrations before the first schema change in production.
- The rate limiter is in-process; use Redis when running several backend replicas.
- Database "live" connectors (MySQL, BigQuery, Snowflake…), Grafana, the Jira MCP sprint data, the digital twin and autonomous mode are still the prototype's simulated UI. The AI layer already answers over whatever data those features supply.
