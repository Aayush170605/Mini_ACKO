# Mini ACKO

A small insurance platform covering three customer journeys: **buy** a policy, **renew** it,
and **claim** on it. Claims can carry photos and bills, which are checked by a vision model
before a human reviewer makes the final decision.

It runs as **two services** behind one web app:

```
 Browser (web app, served by core)
   │                              │  uploads + file lists (CORS)
   ▼                              ▼
 Core service  :8000            Documents service  :8001
 app/ + frontend/               documents_service/
 customers, policies, claims    upload → type & size check → save → AI check
 acko_mini.db       ◄── HTTP ── documents.db + uploads/   ──►  Groq API (vision model)
                   "does claim 7 exist?"
```

| Service | Responsibility | Data |
|---------|----------------|------|
| **Core** | Customers, policies (pricing, renewal, expiry), claims and their decisions, dashboard, audit log, serves the frontend | `acko_mini.db` |
| **Documents** | Claim file uploads, file-type and size enforcement, storage, AI pre-check of each file, duplicate detection | `documents.db` + `uploads/` |

---

## Tech stack

| Layer | Choice |
|-------|--------|
| API | Python, FastAPI, Uvicorn |
| Database | SQLite (one file per service), raw SQL through `sqlite3` |
| Schemas | Pydantic |
| Frontend | Plain HTML, CSS and JavaScript (no framework, no build step) |
| File uploads | `python-multipart` |
| AI check | Groq API (`groq` SDK), model `qwen/qwen3.8-27b` (vision + JSON mode) |
| PDFs | `pypdfium2` (text extraction, rendering scanned pages) |
| Images | `Pillow` (resizing before the AI call) |
| Service-to-service HTTP | `httpx` |
| Containers | Docker, Docker Compose |

---

## Features

**Core**
- Customers: create, edit, delete (cascades to policies and claims in one transaction), search, pagination.
- Policies: live price quote, buy, renew, cancel (soft delete). Premium = sum insured × rate per type.
- Expiry and "renewal due" (30-day window) are computed on read, never stored, so they can't go stale.
- Claims: file → approve / reject with a note (a small state machine: `FILED → APPROVED | REJECTED`).
- Dashboard statistics (`GROUP BY`) and an append-only audit log written in the same transaction as each change.

**Documents**
- Accepts JPG, PNG, WebP and PDF, up to 25 MB (configurable). The type is decided by the file's
  first bytes (magic bytes), not by its name or the client's `Content-Type`.
- Files are streamed to disk in 1 MB chunks under a random UUID name; details go to SQLite.
- Each file gets a sha256 fingerprint; reuse of the same file on another claim is flagged.
- A background AI check classifies each file against its claim (see below).

**Web app**
- Step-by-step wizards (buy, claim, add customer) with a review screen before anything is saved.
- Claim wizard includes file upload with previews and a progress bar; AI results appear live.
- Reviewers see every file, the AI's verdict and reason, and duplicate warnings before deciding.
- Accessibility: text-size switch, light/dark theme, large labelled buttons, plain-language statuses.

---

## The claim document workflow

1. **Claim filed** in core (`POST /claims`), status `FILED`.
2. **File uploaded** to the documents service (`POST /claims/{id}/documents`). The service asks
   core whether the claim exists and what it is for (policy type, amount, reason), checks type
   and size, saves the file and answers `201` immediately with `ai_status = PENDING`.
3. **AI check** runs as a background task:
   - photos are resized to 1600 px and sent as an image;
   - text PDFs send their extracted text;
   - scanned PDFs (no text layer) send renders of their first two pages.
   The model answers in JSON (`VALID` / `INVALID` / `UNSURE` + document type + reason), which
   is mapped to `PASSED` / `REJECTED` / `NEEDS_HUMAN`.
4. **The UI polls** every 3 seconds and shows the verdict.
5. **A human reviewer decides the claim** (`POST /claims/{id}/decision`).

| `ai_status` | Meaning |
|-------------|---------|
| `PENDING` | Saved, check in progress |
| `PASSED` | Relevant, readable document for this claim |
| `REJECTED` | Clearly unrelated or unreadable (reason shown); the customer can upload another file |
| `NEEDS_HUMAN` | Model unsure, rate limit, API error or no API key configured |

### Design decisions

- **The AI judges files, never claims.** It can reject a document or pass it on; approving or
  rejecting a claim is always a human action. A wrong AI verdict therefore costs a re-upload,
  not a wrongly denied claim.
- **Fail safe.** Any failure (timeout, 429, malformed answer, missing key) becomes
  `NEEDS_HUMAN`, never an automatic rejection.
- **Prompt injection.** Text inside an uploaded file is treated as untrusted data. The prompt
  says so, and the worst outcome of a successful injection is a file reaching a human reviewer.
- **Rate limits.** The free Groq tier allows ~8,000 tokens/minute (~2,000 per image). The SDK
  retries on 429 using `retry-after`; because the check runs in the background, waiting never
  blocks an HTTP response.
- **Original kept as evidence.** The model only receives a resized copy or extracted text.
- **Thread safety.** PDFium is not thread-safe and background tasks run in a thread pool, so
  all PDF work goes through a lock.

---

## Architecture decisions

- **Database per service.** Only core opens `acko_mini.db`; only the documents service opens
  `documents.db`. `documents.claim_id` has no foreign key because the claim lives in another
  service's database; existence is checked over HTTP at upload time instead.
- **One-way dependency.** The documents service calls core; core never calls the documents
  service. Core only hands the browser the documents service's URL (`GET /config`).
- **Graceful degradation.** If the documents service is down, the rest of the app keeps
  working and the UI says files can't be shown. If core is down, uploads return `503`, while
  reading existing files still works.
- **CORS.** The page is served from :8000 and calls :8001, so the documents service allows
  only the origins listed in `ALLOWED_ORIGINS`.
- **Layering inside each service:** router (HTTP) → business logic (`services.py`,
  `storage.py`, `ai_check.py`) → database.
- **Configuration through environment variables**; secrets live only in `.env`
  (git- and docker-ignored) and are passed to containers at run time.

### Security measures

| Risk | Mitigation |
|------|------------|
| Disguised files (e.g. `.exe` renamed `.jpg`) | Magic-byte detection, allow-list of four types |
| Script-capable formats | SVG and HTML are never accepted |
| Path traversal via file names | Stored under a server-generated UUID; the original name is display-only |
| Oversized uploads | `Content-Length` rejected early in middleware, then bytes counted while streaming (`413`) |
| Content sniffing on download | Served with the detected type and `X-Content-Type-Options: nosniff` |
| SQL injection | Parameterised queries (`?` placeholders) everywhere |
| XSS | All user and AI text escaped before rendering |
| Leaked API keys | `.env` only, never in code, git history or images |

---

## Running locally

Requires Python 3.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt -r documents_service/requirements.txt
cp .env.example .env        # then add GROQ_API_KEY (free at console.groq.com)
```

Start each service in its own terminal:

```bash
uvicorn app.main:app --reload --port 8000
uvicorn documents_service.main:app --reload --port 8001 --env-file .env
```

- Web app: http://127.0.0.1:8000
- API docs: http://127.0.0.1:8000/docs and http://127.0.0.1:8001/docs

Without a Groq key everything still runs; every file is routed to `NEEDS_HUMAN`.

Databases and the uploads folder are created on first start. `ACKO_DB_PATH`, `DOCS_DB_PATH`
and `DOCS_UPLOAD_DIR` point the services at other locations (e.g. a demo dataset).

### Docker Compose

```bash
docker compose up --build
```

Builds `mini-acko-core` and `mini-acko-documents`, starts the documents service once core is
healthy, and keeps each service's data in its own volume. `docker compose down -v` removes the data.

### Docker Hub (version 1, core only)

```bash
docker run -d --name mini-acko -p 8000:8000 -v mini-acko-data:/data aayushdevelops/mini-acko:version_1
```

The `version_1` image is ARM64 (Apple Silicon); on Intel/AMD, build it with `docker build -t mini-acko .`.

---

## API

### Core (port 8000)

| Method | Path | Description | Success |
|--------|------|-------------|---------|
| GET    | `/health` | Health check | 200 |
| GET    | `/config` | Frontend configuration (documents service URL) | 200 |
| POST   | `/customers` | Create customer (`409` on duplicate email) | 201 |
| GET    | `/customers?limit=&offset=&search=` | List / search customers | 200 |
| GET    | `/customers/{id}` | Get customer | 200 |
| PUT    | `/customers/{id}` | Replace customer details | 200 |
| DELETE | `/customers/{id}` | Delete customer, policies and claims (one transaction) | 204 |
| GET    | `/customers/{id}/summary` | Customer, policies, total premium, claim count | 200 |
| GET    | `/policies/quote?policy_type=&sum_insured=` | Price a policy without buying | 200 |
| POST   | `/policies` | Buy a policy (server sets premium and dates) | 201 |
| GET    | `/policies?customer_id=&policy_type=&status=` | List policies | 200 |
| GET    | `/policies/{id}` | Get policy | 200 |
| POST   | `/policies/{id}/renew` | Extend by one year from the later of end date / today, re-priced | 200 |
| POST   | `/policies/{id}/cancel` | Cancel (soft delete) | 200 |
| POST   | `/claims` | File a claim | 201 |
| GET    | `/claims?policy_id=&customer_id=&status=` | List claims | 200 |
| GET    | `/claims/{id}` | Get claim | 200 |
| POST   | `/claims/{id}/decision` | Approve or reject, with a note | 200 |
| GET    | `/stats` | Dashboard statistics | 200 |
| GET    | `/activity?customer_id=&limit=` | Audit log, newest first | 200 |

Policies also return computed fields: `effective_status` (`ACTIVE` / `EXPIRED` / `CANCELLED`),
`days_left` and `renewal_due`.

### Documents (port 8001)

| Method | Path | Description | Success |
|--------|------|-------------|---------|
| GET    | `/health` | Health check, AI check on/off | 200 |
| GET    | `/upload-rules` | Max size and allowed types | 200 |
| POST   | `/claims/{id}/documents` | Upload one file (multipart field `file`) | 201 |
| GET    | `/claims/{id}/documents` | Files of a claim | 200 |
| GET    | `/documents?ai_status=` | All files, newest first | 200 |
| GET    | `/documents/{id}` | File details and AI verdict | 200 |
| GET    | `/documents/{id}/file` | Download / view the file | 200 |
| POST   | `/documents/{id}/recheck` | Re-run the AI check | 202 |

Upload errors: `413` too large, `415` unsupported type, `404` unknown claim, `503` core unreachable.

### Example

```bash
curl -X POST http://127.0.0.1:8000/customers -H "Content-Type: application/json" -d '{"name": "Riya Sharma", "email": "riya@example.com"}'
curl -X POST http://127.0.0.1:8000/policies  -H "Content-Type: application/json" -d '{"customer_id": 1, "policy_type": "car", "sum_insured": 500000}'
curl -X POST http://127.0.0.1:8000/claims    -H "Content-Type: application/json" -d '{"policy_id": 1, "amount": 25000, "reason": "Rear bumper damage"}'
curl -X POST http://127.0.0.1:8001/claims/1/documents -F "file=@garage_bill.jpg"
curl http://127.0.0.1:8001/claims/1/documents
curl -X POST http://127.0.0.1:8000/claims/1/decision -H "Content-Type: application/json" -d '{"approve": true, "note": "Garage bill checked"}'
```

`documents_service/try_groq.py` is a standalone script that makes the same Groq call
(text, then image + JSON) outside the service.

---

## Project structure

```
app/                     core service
  main.py                app setup, routers, static frontend, /health, /config
  database.py            schema, migrations, connection per request, audit log
  schemas.py             request / response models
  services.py            pricing, dates, expiry and renewal rules
  routers/               customers, policies, claims, dashboard, shared helpers
frontend/                index.html, styles.css, app.js, SVG illustrations
documents_service/       documents service
  main.py                app setup, CORS, early size check, /health, /upload-rules
  config.py              settings from environment variables
  database.py            documents.db schema and audit log
  storage.py             type detection, streaming save, hashing, safe paths
  core_client.py         HTTP client for the core service
  ai_check.py            Groq prompt, PDF/image preparation, verdict mapping
  routers/documents.py   upload, list, download, recheck
  try_groq.py            standalone Groq example
docker-compose.yml       both services with separate volumes
```

---

## Known limitations

- Request validation (e.g. positive amounts, email format, allowed policy types) and
  business rules such as "no claims on cancelled policies" are not enforced yet.
- No automated test suite yet.
- Deleting a customer in core does not remove their files in the documents service
  (needs an event or a cleanup job, since core does not call the documents service).
- Background checks are lost on a server restart; affected files stay `PENDING` until rechecked.
- Files are stored on local disk; object storage (S3-compatible) would be the production choice.

---

*Mini ACKO is an independent project. It is not affiliated with or endorsed by ACKO, uses no
ACKO branding, and sells no real insurance.*
