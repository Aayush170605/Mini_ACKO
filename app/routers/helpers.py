"""
routers/helpers.py: small lookups shared by several routers.

Concepts shown:
- DRY (Don't Repeat Yourself): "fetch one row or answer 404" is written once and reused.
- Avoiding circular imports: customers.py and policies.py both need these, so they live in
  a third module that imports neither of them.
"""

import sqlite3

from fastapi import HTTPException

from app import services


def get_customer_or_404(db: sqlite3.Connection, customer_id: int) -> sqlite3.Row:
    row = db.execute("SELECT * FROM customers WHERE id = ?", (customer_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Customer {customer_id} not found")
    return row


def get_policy_or_404(db: sqlite3.Connection, policy_id: int) -> sqlite3.Row:
    row = db.execute("SELECT * FROM policies WHERE id = ?", (policy_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Policy {policy_id} not found")
    return row


def get_claim_or_404(db: sqlite3.Connection, claim_id: int) -> sqlite3.Row:
    row = db.execute("SELECT * FROM claims WHERE id = ?", (claim_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Claim {claim_id} not found")
    return row


def policy_out(row: sqlite3.Row) -> dict:
    """A policy row plus the fields the server computes on read (see services.py)."""
    policy = dict(row)
    policy["effective_status"] = services.effective_status(row["status"], row["end_date"])
    policy["days_left"] = services.days_left(row["end_date"])
    policy["renewal_due"] = services.is_renewal_due(row["status"], row["end_date"])
    return policy
