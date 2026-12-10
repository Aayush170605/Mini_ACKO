# CLAUDE.md

Guidance for Claude (and any other AI coding agent) working in this repository.

## What this project is

**Mini ACKO**: a small insurance backend built only to teach backend fundamentals before the
ACKO hackathon. It models the three customer journeys from ACKO's job description:
**buy** a policy, **renew** it, and **claim** on it.

The owner is a Python developer learning backend engineering. Clarity beats cleverness here.
Every file should be easy to read top to bottom by a beginner.

Mini ACKO is growing into a small **microservices** project (also a resume project):
two services, one UI.

| Service   | Folder                | Port | Owns                          | Job                                   |
|-----------|-----------------------|------|-------------------------------|---------------------------------------|
| Core      | `app/` + `frontend/`  | 8000 | `acko_mini.db`                | customers, policies, claims, the UI   |
| Documents | `documents_service/`  | 8001 | `documents.db` + `uploads/`   | claim file uploads + AI check (Groq)  |

## Tech stack (fixed; do not change without asking)

| Piece          | Choice                                   | Why                                          |
|----------------|------------------------------------------|----------------------------------------------|
| Language       | Python 3                                 | Owner's main language                        |
| API            | FastAPI + Uvicorn                        | Owner asked for FastAPI                      |
| Database       | SQLite, one file per service             | Persistent on disk, zero setup               |
| DB access      | Python's built-in `sqlite3` with raw SQL | Teaches SQL itself; no ORM to hide it        |
| Schemas        | Pydantic (comes with FastAPI)            | Request/response shapes only                 |
| Frontend       | Plain HTML + CSS + JavaScript in `frontend/` | No framework, no build step; served by core |
| File uploads   | `python-multipart`                       | FastAPI needs it to read uploaded files      |
| AI check       | Groq API (`groq` SDK), model from `GROQ_MODEL` (default `qwen/qwen3.8-27b`) | Free plan, reads images |
| PDFs           | `pypdfium2` (PDFium, Chrome's PDF engine) | Reads a PDF's text; draws scanned pages as pictures for the AI |
| Image resize   | `Pillow`                                 | The AI gets a small copy; the original is kept |
| Service HTTP   | `httpx` (also used by `groq`)            | Documents service asks core about a claim    |
| Run everything | Docker Compose                           | One command starts both services            |

Rules:
- **SQLite only.** Never switch to another database. Never use `:memory:`: the data must
  survive a server restart. Core's DB file is `acko_mini.db`, the documents service's is
  `documents.db` (both at the project root when run locally).
- **No extra frameworks.** If a framework is ever needed beyond FastAPI, it must be Django.
  Do not add SQLAlchemy, Tortoise, Alembic, Celery, etc. The frontend stays plain JS: no React,
  Vue, Tailwind, npm or bundlers.
- `ACKO_DB_PATH` (env var) points core at a different DB file; `DOCS_DB_PATH` and
  `DOCS_UPLOAD_DIR` do the same for the documents service. Use them for demos/checks so the
  owner's real data is never touched.
- **No tests and no input validation for now.** The owner will add these later as a learning
  exercise. Do not add `pytest`, `Field(...)` constraints, validators, or similar. This also
  applies to the frontend: no `required`/`min` attributes or JS form checks yet.
  Returning `404` when a row does not exist is fine: that is HTTP error handling, not validation.
  The one exception is file uploads (see "Documents service rules").

## Project layout

```
app/                       # CORE SERVICE (port 8000)
  main.py          # creates the FastAPI app, creates tables on startup, wires routers,
                   # serves frontend/ (/ -> index.html, /static/* -> files), /health, /config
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
  app.js           # fetch() wrapper, hash router, 5 screens, step-by-step wizards, actions,
                   # file uploads to the documents service (XMLHttpRequest for progress)
  img/             # original SVG illustrations (hero, journey steps, success, empty)
documents_service/         # DOCUMENTS SERVICE (port 8001)
  main.py          # app, startup, CORS, early 413 size check, /health, /upload-rules
  config.py        # every setting, read from env vars in one place
  database.py      # documents.db: schema, get_db, log_event (its own audit log)
  schemas.py       # DocumentOut, UploadRules
  storage.py       # magic-byte type check, chunked save with size limit + sha256, safe paths
  core_client.py   # HTTP calls to the core service (does the claim exist? what policy?)
  ai_check.py      # Groq prompt + call; turns the answer into PASSED/REJECTED/NEEDS_HUMAN
  routers/
    documents.py   # upload, list, get, download, recheck
  requirements.txt
  Dockerfile
requirements.txt           # core's dependencies
Dockerfile                 # core image: python:3.14-slim, non-root user, DB in /data
docker-compose.yml         # both services, their volumes, and the .env file
.env.example               # committed template; the real .env is git- and docker-ignored
.dockerignore              # keeps .venv, *.db, uploads, .env and caches out of images
README.md                  # public project description: features, architecture, design decisions, how to run, API
```

Layering inside each service (keep it this way): **router → service/helpers → database**.
Routers handle HTTP (paths, status codes, errors). Business rules live outside routers
(`services.py` in core; `storage.py` / `ai_check.py` in documents).
SQL lives in the routers for now, kept short and visible on purpose.

Database rules (both services):
- **Schema changes** go in `SCHEMA` (for new DBs) *and* in `run_migrations` (for existing
  files, e.g. `add_column_if_missing`). Never ask the owner to delete their DB to upgrade.
- **Audit log:** every write that changes data calls `log_event(...)` inside the same
  `with db:` block as the change, so both are saved together or not at all.
- Core status values stored are ACTIVE / CANCELLED (policies) and FILED / APPROVED / REJECTED
  (claims). "Expired" and "renewal due" are computed in `services.py`, never stored.

## Microservice rules

- **Each service owns its data.** Only core opens `acko_mini.db`; only the documents service
  opens `documents.db` and `uploads/`. No shared database, no shared folders.
- **No imports across services.** `app/` never imports `documents_service/` and vice versa.
  They talk over HTTP only, using URLs from env vars:
  - `CORE_API_URL`: how the documents service reaches core (`http://core:8000` in Compose).
  - `DOCUMENTS_SERVICE_URL`: how the *browser* reaches the documents service; core hands it
    to the UI via `GET /config`.
- **Dependency is one way: documents → core.** Core never calls the documents service.
- IDs from another service (e.g. `claim_id` in `documents`) are plain integers with
  **no FOREIGN KEY**: the other service's database is not ours to constrain.
- Each service has its own `requirements.txt`, `Dockerfile`, `/health` and `events` audit log.
- If the documents service is down, core and the UI must keep working (the UI says files
  can't be shown right now). If core is down, uploads return **503**.
- CORS: the documents service allows only the origins in `ALLOWED_ORIGINS`
  (default `http://127.0.0.1:8000,http://localhost:8000`).

## Documents service rules

- **Exception to "no validation":** the upload size limit (`MAX_UPLOAD_MB`, default 25) and
  the allowed types (JPG, PNG, WebP, PDF) are enforced, because they are the feature and a
  security boundary. 413 = too big, 415 = wrong type. Everything else still has no validation.
  The frontend may use `accept=` and check `file.size` first (so nobody waits for a doomed
  upload), but the server check is the real one.
- Detect the type from the file's first bytes (magic bytes), never from its name or the
  client's `Content-Type`. Serve files back with *our* detected type plus
  `X-Content-Type-Options: nosniff`. Never allow SVG/HTML (they can run scripts).
- Never use the uploaded file name in a path. Store files as
  `uploads/claims/<claim_id>/<uuid>.<ext>`; keep the original name for display only.
  Files on disk, details in SQLite (no BLOBs). Record a sha256 to spot the same file reused
  on another claim.
- **The AI can only reject a DOCUMENT or pass it to a person. It never approves or rejects a
  CLAIM.** Claim decisions stay human, in core's `POST /claims/{id}/decision`.
- Stored `ai_status` values: PENDING, PASSED, REJECTED, NEEDS_HUMAN. "Unsure" answers, API
  errors, 429 rate limits and a missing API key all mean NEEDS_HUMAN. A file nobody can open
  (damaged, password-protected PDF) is REJECTED with a reason, so the customer re-uploads.
- PDFs: send the text if there is any; otherwise render the first pages (max 2) as images
  (scanned PDFs). PDFium is not thread-safe: every pypdfium2 call goes through `PDFIUM_LOCK`.
- `ai_model` is only set when Groq actually answered. The UI offers "Check again" only when
  it is empty (the AI never answered), because only then can a re-run change the result.
- The AI check runs as a FastAPI background task that opens its own DB connection (the
  request's connection is closed by then). `POST /documents/{id}/recheck` re-runs it.
- Text inside uploaded files is untrusted (prompt injection). The prompt says so, and the
  worst a tricked AI can do is pass a file to a human, who decides anyway.
- Use made-up sample documents only: files are sent to Groq, a third party.

## Secrets

- `GROQ_API_KEY` lives only in `.env` at the project root (git- and docker-ignored).
  `.env.example` is committed with empty values. Never commit, print, log or paste the key,
  and never bake it into a Docker image (Compose passes it in at run time).

## Commands

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt -r documents_service/requirements.txt
uvicorn app.main:app --reload --port 8000                                   # core: http://127.0.0.1:8000  docs: /docs
uvicorn documents_service.main:app --reload --port 8001 --env-file .env     # documents: http://127.0.0.1:8001/docs
docker compose up --build                                                   # both, in Docker
```

Reset core data: stop the server and delete `acko_mini.db`. Reset documents: delete
`documents.db` and the `uploads/` folder. Both are recreated on next start.
Docker (core only, as in v1): `docker build -t mini-acko:v1 .` then
`docker run -d --name mini-acko -p 8000:8000 -v mini-acko-data:/data mini-acko:v1`.
Containers keep data in volumes; never bake a `.db` file, uploads or `.env` into an image.
Demo/check without touching real data: run core with `ACKO_DB_PATH=demo.db` and
`DOCUMENTS_SERVICE_URL=http://127.0.0.1:8011` on port 8010, and the documents service with
`DOCS_DB_PATH=demo_documents.db DOCS_UPLOAD_DIR=demo_uploads CORE_API_URL=http://127.0.0.1:8010
ALLOWED_ORIGINS=http://127.0.0.1:8010` on port 8011 (`.claude/launch.json` has both).

## Style

- Comments explain *why* and name the backend concept being shown (e.g. "Foreign key",
  "Dependency injection", "201 Created", "CORS", "Magic bytes"). That is the point of the project.
- Keep functions short. Prefer plain code over abstractions.
- Always use `?` placeholders in SQL, never f-strings (SQL injection).
- In the frontend, always pass user data through `esc()` before putting it in HTML (XSS).
  That includes file names and AI reasons from the documents service.
- Pricing lives only in `services.py`; the frontend asks `GET /policies/quote`.
  Upload limits live only in the documents service; the frontend asks `GET /upload-rules`.
- Frontend is built for older users too: buttons at least 3rem tall with text labels,
  sizes in `rem` (so the Text size switch works), plain-language statuses, one question per
  wizard step. Keep it that way; check new screens at "Extra large" text and in dark mode.
- After changing `styles.css` or `app.js`, bump the `?v=` number in `index.html`
  (cache busting) and the `version` in `app/main.py`.
- **README tone:** a concise, factual technical description of the project (what it does,
  how it is built, design decisions, how to run it). No tutorial/learning tone, no
  "exercises", and no mentions of hackathons, job descriptions, recruiters or impressing anyone.
- **No real ACKO branding:** no ACKO logos, ads, photos or copied text. Use original SVGs in
  `frontend/img/` and keep the footer disclaimer (not affiliated with or endorsed by ACKO).
- **Never run `git commit`, `git push` or anything that changes git history.** The owner
  handles all git and GitHub work. Leave changes uncommitted; at most suggest a commit
  message. Remind the owner to check that `.env` is not staged.
