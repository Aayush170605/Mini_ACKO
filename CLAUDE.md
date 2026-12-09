# CLAUDE.md

Guidance for Claude (and any other AI coding agent) working in this repository.

## What this project is

**Mini ACKO**: a small insurance backend built only to teach backend fundamentals before the
ACKO hackathon. It models the three customer journeys from ACKO's job description:
**buy** a policy, **renew** it, and **claim** on it.

The owner is a Python developer learning backend engineering. Clarity beats cleverness here.
Every file should be easy to read top to bottom by a beginner.

## Tech stack (fixed; do not change without asking)

| Piece      | Choice                                   | Why                                          |
|------------|------------------------------------------|----------------------------------------------|
| Language   | Python 3                                 | Owner's main language                        |
| API        | FastAPI + Uvicorn                        | Owner asked for FastAPI                      |
| Database   | SQLite, stored in the file `acko_mini.db`| Persistent on disk, zero setup               |
| DB access  | Python's built-in `sqlite3` with raw SQL | Teaches SQL itself; no ORM to hide it        |
| Schemas    | Pydantic (comes with FastAPI)            | Request/response shapes only                 |
| Frontend   | Plain HTML + CSS + JavaScript in `frontend/` | No framework, no build step; served by FastAPI |

Rules:
- **SQLite only.** Never switch to another database. Never use `:memory:`: the data must
  survive a server restart. The DB file lives at the project root (`acko_mini.db`).
- **No extra frameworks.** If a framework is ever needed beyond FastAPI, it must be Django.
  Do not add SQLAlchemy, Tortoise, Alembic, etc. The frontend stays plain JS: no React, Vue,
  Tailwind, npm or bundlers.
- `ACKO_DB_PATH` (env var) points the server at a different DB file. Use it for demos/checks
  so the owner's real `acko_mini.db` is never touched.
- **No tests and no input validation for now.** The owner will add these later as a learning
  exercise. Do not add `pytest`, `Field(...)` constraints, validators, or similar. This also
  applies to the frontend: no `required`/`min` attributes or JS form checks yet.
  Returning `404` when a row does not exist is fine: that is HTTP error handling, not validation.

## Project layout

```
app/
  main.py          # creates the FastAPI app, creates tables on startup, wires routers,
                   # serves frontend/ (/ -> index.html, /static/* -> files), /health
  database.py      # SQLite connection, schema, run_migrations, get_db dependency, log_event
  schemas.py       # Pydantic models: what requests send in and responses send out
  services.py      # business rules (premium, dates, expiry, renewal window, ₹ formatting);
                   # no HTTP, no SQL
  routers/
    helpers.py     # get_*_or_404 and policy_out (adds computed fields); shared by routers
    customers.py   # /customers endpoints (CRUD, search, summary)
    policies.py    # /policies endpoints (quote, buy, list, get, renew, cancel)
    claims.py      # /claims endpoints (file, list, get, decide with note)
    dashboard.py   # /stats (GROUP BY numbers) and /activity (audit log)
frontend/
  index.html       # page shell: sidebar (nav + text size + theme), top bar, modal, drawer
  styles.css       # design tokens (CSS variables), light + dark mode, rem sizes, print
  app.js           # fetch() wrapper, hash router, 5 screens, step-by-step wizards, actions
  img/             # original SVG illustrations (hero, journey steps, success, empty)
requirements.txt
Dockerfile         # python:3.14-slim, non-root user, DB in the /data volume (ACKO_DB_PATH)
.dockerignore      # keeps .venv, *.db, caches and local tooling out of the image
README.md          # the learning guide: concepts, how to run, curl examples, exercises
```

Layering (keep it this way): **router → service → database**.
Routers handle HTTP (paths, status codes, errors). Services hold business rules.
SQL lives in the routers for now, kept short and visible on purpose.

Database rules:
- **Schema changes** go in `SCHEMA` (for new DBs) *and* in `run_migrations` (for existing
  files, e.g. `add_column_if_missing`). Never ask the owner to delete their DB to upgrade.
- **Audit log:** every write that changes data calls `log_event(...)` inside the same
  `with db:` block as the change, so both are saved together or not at all.
- Status values stored are ACTIVE / CANCELLED (policies) and FILED / APPROVED / REJECTED
  (claims). "Expired" and "renewal due" are computed in `services.py`, never stored.

## Commands

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload          # app: http://127.0.0.1:8000  docs: /docs
```

Reset all data: stop the server and delete `acko_mini.db`; it is recreated on next start.
Docker: `docker build -t mini-acko:v1 .` then
`docker run -d --name mini-acko -p 8000:8000 -v mini-acko-data:/data mini-acko:v1`.
The container's DB is in the `mini-acko-data` volume; never bake a `.db` file into the image.
Demo/check without touching real data: `ACKO_DB_PATH=demo.db uvicorn app.main:app --port 8010`
(`.claude/launch.json` has this as "mini-acko-demo").

## Style

- Comments explain *why* and name the backend concept being shown (e.g. "Foreign key",
  "Dependency injection", "201 Created"). That is the point of the project.
- Keep functions short. Prefer plain code over abstractions.
- Always use `?` placeholders in SQL, never f-strings (SQL injection).
- In the frontend, always pass user data through `esc()` before putting it in HTML (XSS).
- Pricing lives only in `services.py`; the frontend asks `GET /policies/quote`.
- Frontend is built for older users too: buttons at least 3rem tall with text labels,
  sizes in `rem` (so the Text size switch works), plain-language statuses, one question per
  wizard step. Keep it that way; check new screens at "Extra large" text and in dark mode.
- After changing `styles.css` or `app.js`, bump the `?v=` number in `index.html`
  (cache busting) and the `version` in `main.py`.
- **No real ACKO branding:** no ACKO logos, ads, photos or copied text. Use original SVGs in
  `frontend/img/` and keep the footer disclaimer (not affiliated with or endorsed by ACKO).
- Commit after each meaningful change once git is initialised.
