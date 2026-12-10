"""
database.py: the documents service's OWN database (documents.db).

Concepts shown:
- Database per service: this file is the only code that opens documents.db, and nothing in
  this service ever opens core's acko_mini.db. Services share data through APIs, not tables.
- No foreign key across services: `claim_id` points at a claim that lives in ANOTHER
  database, so SQLite cannot check it. We ask core over HTTP instead (see core_client.py).
- The same patterns as core: schema with IF NOT EXISTS, a migrations hook, one connection
  per request (dependency injection) and an append-only audit log.
"""

import sqlite3

from documents_service.config import DB_PATH

SCHEMA = """
CREATE TABLE IF NOT EXISTS documents (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    -- The claim lives in the CORE service's database: no FOREIGN KEY is possible here.
    claim_id         INTEGER NOT NULL,
    original_name    TEXT    NOT NULL,   -- the customer's file name: for display only, never a path
    stored_name      TEXT    NOT NULL,   -- <random uuid>.<ext>, chosen by us
    file_type        TEXT    NOT NULL,   -- jpg / png / webp / pdf, read from the file's bytes
    size_bytes       INTEGER NOT NULL,
    sha256           TEXT    NOT NULL,   -- fingerprint of the content: same file -> same hash
    ai_status        TEXT    NOT NULL DEFAULT 'PENDING',  -- PENDING, PASSED, REJECTED, NEEDS_HUMAN
    ai_document_type TEXT,               -- what the AI thinks it is, e.g. "Repair invoice"
    ai_reason        TEXT,               -- why, in plain words for the customer and reviewer
    ai_model         TEXT,               -- which model gave the verdict
    ai_checked_at    TEXT,
    created_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- This service's own audit log, just like core's `events` table.
CREATE TABLE IF NOT EXISTS events (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    kind          TEXT    NOT NULL,      -- e.g. DOCUMENT_UPLOADED, DOCUMENT_AI_REJECTED
    message       TEXT    NOT NULL,
    claim_id      INTEGER,
    document_id   INTEGER,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- "All files of claim X" is the most common lookup; "is this file used anywhere else?" next.
CREATE INDEX IF NOT EXISTS idx_documents_claim  ON documents (claim_id);
CREATE INDEX IF NOT EXISTS idx_documents_sha256 ON documents (sha256);
"""


def run_migrations(conn: sqlite3.Connection) -> None:
    """Schema changes for existing documents.db files go here (none yet; see core's
    database.py for the add_column_if_missing pattern)."""


def get_connection() -> sqlite3.Connection:
    # check_same_thread=False: FastAPI may open the connection in one thread and use it in
    # another. Each request (and each background task) still gets its own connection.
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Create missing tables and apply migrations. Called once at startup."""
    conn = get_connection()
    try:
        conn.executescript(SCHEMA)
        run_migrations(conn)
        conn.commit()
    finally:
        conn.close()


def get_db():
    """FastAPI dependency: a fresh connection per request, always closed afterwards."""
    conn = get_connection()
    try:
        yield conn
    finally:
        conn.close()


def log_event(
    db: sqlite3.Connection,
    kind: str,
    message: str,
    claim_id: int | None = None,
    document_id: int | None = None,
) -> None:
    """Append to the audit log. Does NOT commit: call it inside the same `with db:` block as
    the change it describes, so both are saved together or not at all."""
    db.execute(
        "INSERT INTO events (kind, message, claim_id, document_id) VALUES (?, ?, ?, ?)",
        (kind, message, claim_id, document_id),
    )
