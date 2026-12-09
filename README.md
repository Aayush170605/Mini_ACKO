# Mini ACKO API

A tiny insurance backend built to learn backend fundamentals before the ACKO hackathon.
It covers the three journeys in ACKO's job description: **buy** a policy, **renew** it,
and **claim** on it.

**Stack:** Python · FastAPI · SQLite (file on disk, `acko_mini.db`) · raw SQL via `sqlite3` ·
plain HTML/CSS/JavaScript frontend (no framework), served by FastAPI itself.

---

## Quick start: Version 1 on Docker Hub

Version 1 of Mini ACKO is published as a Docker image:
**[aayushdevelops/mini-acko:version_1](https://hub.docker.com/r/aayushdevelops/mini-acko)**.
You only need [Docker](https://www.docker.com/products/docker-desktop/). No Python, no cloning.

```bash
docker pull aayushdevelops/mini-acko:version_1
```
```bash
docker run -d --name mini-acko -p 8000:8000 -v mini-acko-data:/data aayushdevelops/mini-acko:version_1
```

Then open **http://127.0.0.1:8000** (web app) or **http://127.0.0.1:8000/docs** (API docs).
Your data is kept in the Docker volume `mini-acko-data`, so it survives restarts.
Stop it with `docker stop mini-acko`, start it again with `docker start mini-acko`.

> The `version_1` image was built on an Apple Silicon Mac (ARM64). On an Intel/AMD machine,
> build it yourself from this repository (see "Or build the Docker image yourself" below).

---

## 1. Run it

```bash
python3 -m venv .venv
```
```bash
source .venv/bin/activate
```
```bash
pip install -r requirements.txt
```
```bash
uvicorn app.main:app --reload
```

Open **http://127.0.0.1:8000** for the web app (home, customers, policies, claims, help).
Open **http://127.0.0.1:8000/docs** for the API docs. That page is generated from your code;
you can call every endpoint from the browser with "Try it out".

To try things without touching your real data, point the server at another file:
`ACKO_DB_PATH=demo.db uvicorn app.main:app --reload`

The first start creates `acko_mini.db` in the project root. Stop the server (Ctrl+C), start it
again, and your data is still there. To wipe everything, stop the server and delete that file
(`rm acko_mini.db`); a fresh empty one is created on the next start.

### Or build the Docker image yourself

```bash
docker build -t aayushdevelops/mini-acko:version_1 .
```
```bash
docker run -d --name mini-acko -p 8000:8000 -v mini-acko-data:/data aayushdevelops/mini-acko:version_1
```

Open http://127.0.0.1:8000 as before. The database lives in the Docker **volume**
`mini-acko-data` (inside the container: `/data/acko_mini.db`), so it survives
`docker stop`, `docker rm` and rebuilding the image. It is a separate database from the
`acko_mini.db` on your Mac.

- Stop / start: `docker stop mini-acko` / `docker start mini-acko`
- Logs: `docker logs -f mini-acko`
- Wipe the Docker data: `docker rm -f mini-acko` then `docker volume rm mini-acko-data`

Upgrading from an older version? Just start the server. A small **migration** in
`database.py` adds any new columns/tables to your existing file and keeps your data.

---

## What the web app does

Built to be easy for everyone, including older users:

- **Large, clear text and buttons.** Every button is at least 48px tall, with a word, not
  just an icon. The sidebar has a **Text size** switch (Normal / Large / Extra large) and a
  **Theme** switch (Light / Auto / Dark). Both are remembered in the browser.
- **Step-by-step wizards** for buying a policy, filing a claim and adding a customer:
  one question per screen, a progress bar, a Back button, and a review screen before anything
  is saved. Quick-pick buttons (e.g. ₹5 lakh, ₹10 lakh) mean less typing.
- **Plain language.** "Waiting for decision" instead of `FILED`, "Renewal due in 12 days"
  instead of a raw date.
- **Home screen** with the four main tasks, key numbers, a "Needs your attention" list
  (renewals due, claims waiting), a recent-activity timeline and simple charts.
- **Policy certificate** you can print (demo only), renewal reminders, expired-policy
  detection, search and filters, a customer drawer with their full history.
- **Original illustrations** in `frontend/img/` (SVG, drawn for this project).

> Mini ACKO is a learning project. It is not affiliated with or endorsed by ACKO, does not
> use ACKO's logos, ads or images, and sells no real insurance. The footer says so too.

---

## 2. Read the code in this order

| # | File | What you learn |
|---|------|----------------|
| 1 | `app/main.py` | App startup (lifespan), routers, health check |
| 2 | `app/database.py` | Tables, primary/foreign keys, indexes, connections, dependency injection |
| 3 | `app/schemas.py` | API contract: request models vs response models |
| 4 | `app/services.py` | Business rules kept apart from HTTP and SQL |
| 5 | `app/routers/helpers.py` | Shared "fetch or 404" helpers and computed fields |
| 6 | `app/routers/customers.py` | CRUD, status codes, pagination, search, 409 conflicts, transactions, JOIN |
| 7 | `app/routers/policies.py` | Buy / renew / cancel, filters, action endpoints, soft delete |
| 8 | `app/routers/claims.py` | State machine (FILED → APPROVED/REJECTED), JOIN filtering |
| 9 | `app/routers/dashboard.py` | `GROUP BY` statistics and the audit log (`events` table) |
| 10 | `frontend/app.js` | How a browser client calls your API: `fetch()`, JSON, error handling, status codes |
| 11 | `frontend/index.html`, `styles.css` | The page shell and the look (no build step, no framework) |

How a request flows:

```
Browser (frontend/app.js)  ── fetch("/policies", JSON) ──►
HTTP request
   │
   ▼
Router (routers/*.py)   ← path, query params, body, status codes, 404/409
   │        │
   │        ▼
   │   Service (services.py)   ← business rules: premium, dates, expiry, renewal window
   ▼
Database (database.py → acko_mini.db)   ← SQL
```

---

## 3. The endpoints

| Method | Path | What it does | Success code |
|--------|------|--------------|--------------|
| GET    | `/` | The web app (HTML page, not part of the API) | 200 |
| GET    | `/health` | Health check | 200 |
| POST   | `/customers` | Create customer | 201 |
| GET    | `/customers?limit=20&offset=0&search=riya` | List customers (paginated, optional search on name/email/phone) | 200 |
| GET    | `/customers/{id}` | Get one customer | 200 |
| PUT    | `/customers/{id}` | Replace customer details | 200 |
| DELETE | `/customers/{id}` | Delete customer + their policies + claims (one transaction) | 204 |
| GET    | `/customers/{id}/summary` | Customer, policies, total premium, claim count | 200 |
| POST   | `/policies` | **Buy** a policy (server calculates premium & dates) | 201 |
| GET    | `/policies/quote?policy_type=car&sum_insured=500000` | Price a policy without buying | 200 |
| GET    | `/policies?customer_id=1&policy_type=car&status=ACTIVE` | List policies, optional filters (`status` can be ACTIVE, EXPIRED, CANCELLED) | 200 |
| GET    | `/policies/{id}` | Get one policy | 200 |
| POST   | `/policies/{id}/renew` | **Renew**: +1 year from the current end date (or today if already expired), re-priced | 200 |
| POST   | `/policies/{id}/cancel` | Cancel (soft delete) | 200 |
| POST   | `/claims` | **File a claim** | 201 |
| GET    | `/claims?policy_id=&customer_id=&status=` | List claims, optional filters | 200 |
| GET    | `/claims/{id}` | Get one claim | 200 |
| POST   | `/claims/{id}/decision` | Approve or reject a claim, with an optional note | 200 |
| GET    | `/stats` | Dashboard numbers: counts, active premium, renewals due, policy mix, claims | 200 |
| GET    | `/activity?customer_id=&limit=20` | Audit log of everything that happened, newest first | 200 |

Every policy in a response also carries three **computed fields** that are not stored in the
database: `effective_status` (an ACTIVE policy past its end date shows as `EXPIRED`),
`days_left` and `renewal_due` (true within 30 days of the end date).

---

## 4. Try a full journey with curl

```bash
curl -X POST http://127.0.0.1:8000/customers -H "Content-Type: application/json" -d '{"name": "Riya Sharma", "email": "riya@example.com", "phone": "9876543210"}'
```
```bash
curl -X POST http://127.0.0.1:8000/policies -H "Content-Type: application/json" -d '{"customer_id": 1, "policy_type": "car", "sum_insured": 500000}'
```
```bash
curl -X POST http://127.0.0.1:8000/claims -H "Content-Type: application/json" -d '{"policy_id": 1, "amount": 25000, "reason": "Rear bumper damage"}'
```
```bash
curl -X POST http://127.0.0.1:8000/claims/1/decision -H "Content-Type: application/json" -d '{"approve": true, "note": "Garage bill checked"}'
```
```bash
curl -X POST http://127.0.0.1:8000/policies/1/renew
```
```bash
curl http://127.0.0.1:8000/customers/1/summary
```
```bash
curl http://127.0.0.1:8000/stats
```
```bash
curl "http://127.0.0.1:8000/activity?limit=5"
```

(URLs with `?` are in quotes because zsh, the macOS shell, treats a bare `?` as a wildcard.)

Things to notice:
- Send the first command twice: the second time you get **409 Conflict** (email is UNIQUE).
- `GET /customers/999` gives **404 Not Found**.
- You never send `premium`, `id` or `status`; the server owns those values.

Peek inside the database file directly (macOS ships with the `sqlite3` CLI):

```bash
sqlite3 acko_mini.db "SELECT * FROM policies;"
```

---

## 5. Concepts cheat sheet

| Concept | Where to look | One-line meaning |
|---------|---------------|------------------|
| REST resources | all routers | URLs are nouns (`/policies`), HTTP methods are verbs |
| Status codes | all routers | 200 OK, 201 Created, 204 No Content, 404 Not Found, 409 Conflict |
| Path vs query params | `get_customer`, `list_customers` | `/customers/5` identifies; `?limit=5` modifies |
| Request/response models | `schemas.py` | The API contract other teams rely on |
| Dependency injection | `get_db` in `database.py` | FastAPI hands each request a DB connection and closes it after |
| Persistence | `DB_PATH` in `database.py` | Data in a file survives restarts; `:memory:` would not |
| Primary key | `id INTEGER PRIMARY KEY` | Unique id per row, auto-assigned |
| Foreign key | `policies.customer_id` | A policy must point at a real customer |
| UNIQUE constraint | `customers.email` | DB refuses duplicates → we return 409 |
| Index | `idx_policies_customer` | Speeds up lookups by customer |
| Commit | every write | Nothing is saved until `commit()` |
| Transaction | `delete_customer` | Several writes: all succeed or none do |
| JOIN | `list_claims`, `customer_summary` | Combine rows from two tables |
| Aggregates | `customer_summary` | `SUM`, `COUNT` across rows |
| Pagination | `list_customers` | `LIMIT` / `OFFSET` so you never return a million rows |
| SQL injection safety | every query | Always `?` placeholders, never f-strings |
| Separation of concerns | `services.py` | Business rules don't know about HTTP or SQL |
| Soft delete | `cancel_policy` | Mark as cancelled, keep the history |
| State machine | `decide_claim` | A claim moves FILED → APPROVED / REJECTED |
| Route order | `get_quote` before `get_policy` | `/policies/quote` must be declared before `/policies/{id}` |
| Static files | `app.mount("/static", ...)` | The same server hands out HTML/CSS/JS |
| Same origin | `main.py` docstring | Page and API share host+port, so no CORS needed |
| Config by env var | `ACKO_DB_PATH` in `database.py` | Change behaviour without changing code |
| XSS safety | `esc()` in `app.js` | Escape user data before putting it in HTML |
| Migrations | `run_migrations` in `database.py` | Change the schema of an existing DB file without losing data |
| Audit log | `events` table, `log_event` | Record who did what, inside the same transaction as the change |
| GROUP BY | `get_stats` | One query returns a count/sum per group (e.g. per policy type) |
| Computed fields | `policy_out` in `helpers.py` | Derive values (expired? days left?) instead of storing stale copies |
| Query alias | `Query(None, alias="status")` | Keep a nice URL name while the Python name avoids clashing with `status` |
| Shared helpers | `routers/helpers.py` | One place for "get or 404" so every router behaves the same |
| Cache busting | `?v=1.2.0` in `index.html` | Force browsers to download the new CSS/JS after a change |
| Accessibility | `styles.css`, `index.html` | rem sizes scale with the text-size switch; labels for screen readers |

---

## 6. Exercises for later (validation & testing, on purpose left out)

These are the gaps a reviewer at ACKO would spot. Adding them yourself is the best practice:

1. **Input validation** in `schemas.py`: `sum_insured > 0`, `amount > 0`, email format,
   `policy_type` only `car`/`bike`/`health` (try `Field(gt=0)`, `EmailStr`, `Literal`).
2. **Business validation**:
   - a claim's `amount` must not exceed the policy's `sum_insured`;
   - no claims on a `CANCELLED` or expired policy;
   - a claim can only be decided once (FILED → APPROVED/REJECTED, never back);
   - a cancelled policy cannot be renewed.
   Return `400` or `409` with a clear message.
3. **Unit tests** for `services.py` with `pytest` (pure functions, easiest to start with):
   `calculate_premium`, `effective_status`, `is_renewal_due`, `format_inr` (try ₹12,34,567).
4. **API tests** with FastAPI's `TestClient`, pointing `DB_PATH` at a temporary file.
5. **Frontend validation**: add `required`/`min` to the wizard inputs and show friendly
   messages before the request is sent (the server must still validate too).
6. Stretch: add a `payments` table so buying/renewing records a payment, and do the
   policy update + payment insert inside one transaction.
