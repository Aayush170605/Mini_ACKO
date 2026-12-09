"""
database.py: everything about talking to SQLite lives here.

Concepts shown:
- A *file-based* database: data is written to `acko_mini.db` on disk, so it survives restarts.
  (`sqlite3.connect(":memory:")` would keep it in RAM only. We do NOT do that.)
- Schema: tables, primary keys, foreign keys, default values, indexes.
- Migrations: changing the schema of a database that already holds data, without losing it.
- An audit log (the `events` table): an append-only record of everything that happened.
- One connection per request, opened and closed by a FastAPI dependency.
"""

import os
import sqlite3
from pathlib import Path

# The DB file sits in the project root, next to README.md.
# Path(__file__) is this file -> .parent is app/ -> .parent again is the project root.
DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "acko_mini.db"

# Configuration via environment variable: set ACKO_DB_PATH to use a different file
# (for a demo, or later for tests) without touching your real data. Unset = the default file.
DB_PATH = Path(os.environ.get("ACKO_DB_PATH", DEFAULT_DB_PATH))


# --- Schema ------------------------------------------------------------------------------
# "IF NOT EXISTS" makes this safe to run on every startup: existing tables and their data
# are left alone, missing tables get created.
SCHEMA = """
CREATE TABLE IF NOT EXISTS customers (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    email       TEXT    NOT NULL UNIQUE,
    phone       TEXT,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS policies (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id   INTEGER NOT NULL,
    policy_type   TEXT    NOT NULL,              -- 'car', 'bike' or 'health'
    sum_insured   REAL    NOT NULL,              -- max amount ACKO will pay out
    premium       REAL    NOT NULL,              -- what the customer pays per year
    start_date    TEXT    NOT NULL,
    end_date      TEXT    NOT NULL,
    status        TEXT    NOT NULL DEFAULT 'ACTIVE',   -- ACTIVE or CANCELLED
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    -- Foreign key: every policy must belong to a real customer.
    FOREIGN KEY (customer_id) REFERENCES customers (id)
);

CREATE TABLE IF NOT EXISTS claims (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    policy_id     INTEGER NOT NULL,
    amount        REAL    NOT NULL,
    reason        TEXT    NOT NULL,
    status        TEXT    NOT NULL DEFAULT 'FILED',    -- FILED, APPROVED or REJECTED
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    decided_at    TEXT,
    decision_note TEXT,                                -- why it was approved/rejected
    FOREIGN KEY (policy_id) REFERENCES policies (id)
);

-- Audit log. Deliberately NO foreign keys: when a customer is deleted, the record of what
-- happened must survive. Regulated businesses like insurance keep this history.
CREATE TABLE IF NOT EXISTS events (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    kind          TEXT    NOT NULL,      -- e.g. POLICY_BOUGHT, CLAIM_APPROVED
    message       TEXT    NOT NULL,      -- human readable, ready to show in the UI
    customer_id   INTEGER,
    policy_id     INTEGER,
    claim_id      INTEGER,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Indexes: make "all policies of customer X" (and similar lookups) fast without
-- scanning the whole table.
CREATE INDEX IF NOT EXISTS idx_policies_customer ON policies (customer_id);
CREATE INDEX IF NOT EXISTS idx_claims_policy     ON claims   (policy_id);
CREATE INDEX IF NOT EXISTS idx_events_customer   ON events   (customer_id);
"""


def add_column_if_missing(conn: sqlite3.Connection, table: str, column: str, definition: str) -> None:
    """
    A tiny *migration*. `CREATE TABLE IF NOT EXISTS` never changes a table that already
    exists, so a database created by an older version of this app would miss new columns.
    PRAGMA table_info lists the columns a table has; if ours is missing we ALTER the table.
    Existing rows are kept, and the new column is NULL for them.

    (table/column come from our own code below, never from a user, so building this SQL
    string is safe. User values must always go through `?` placeholders.)
    """
    existing = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})")}
    if column not in existing:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def run_migrations(conn: sqlite3.Connection) -> None:
    # v1.2: claims can carry a note explaining the decision.
    add_column_if_missing(conn, "claims", "decision_note", "TEXT")


def get_connection() -> sqlite3.Connection:
    """Open a connection to the on-disk database file."""
    # check_same_thread=False: FastAPI may open the connection in one thread and run the
    # endpoint in another. Each request still gets its own connection, so this is safe.
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)

    # Rows come back as sqlite3.Row, which can be read like a dict: row["name"].
    conn.row_factory = sqlite3.Row

    # SQLite does NOT enforce foreign keys unless you switch it on, per connection.
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db() -> None:
    """Create missing tables and apply migrations. Called once when the server starts."""
    conn = get_connection()
    try:
        conn.executescript(SCHEMA)
        run_migrations(conn)
        conn.commit()
    finally:
        conn.close()


def get_db():
    """
    FastAPI dependency (Dependency Injection).

    Any endpoint that declares `db: sqlite3.Connection = Depends(get_db)` gets a fresh
    connection. The code after `yield` runs once the response is sent, so the connection
    is always closed, even if the endpoint raised an error.
    """
    conn = get_connection()
    try:
        yield conn
    finally:
        conn.close()


def log_event(
    db: sqlite3.Connection,
    kind: str,
    message: str,
    customer_id: int | None = None,
    policy_id: int | None = None,
    claim_id: int | None = None,
) -> None:
    """
    Append one row to the audit log. It does NOT commit: call it inside the same
    `with db:` block as the change it describes, so the change and its log entry are saved
    together (or not at all). That is what a transaction is for.
    """
    db.execute(
        "INSERT INTO events (kind, message, customer_id, policy_id, claim_id) VALUES (?, ?, ?, ?, ?)",
        (kind, message, customer_id, policy_id, claim_id),
    )
