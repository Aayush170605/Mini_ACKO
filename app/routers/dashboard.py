"""
routers/dashboard.py: read-only endpoints that summarise the whole book.

Concepts shown:
- GROUP BY: let the database count and sum per group instead of shipping every row to
  the client and counting there.
- Read models: an endpoint shaped for one screen (the dashboard), built from several tables.
- Reading the audit log (the `events` table) newest first.
"""

import sqlite3
from collections import Counter
from typing import Optional

from fastapi import APIRouter, Depends

from app import services
from app.database import get_db
from app.schemas import EventOut, StatsOut

router = APIRouter(tags=["Dashboard"])


@router.get("/stats", response_model=StatsOut)
def get_stats(db: sqlite3.Connection = Depends(get_db)):
    customers = db.execute("SELECT COUNT(*) FROM customers").fetchone()[0]

    # Claims: one row per status, counted and summed by SQLite.
    claim_rows = db.execute(
        "SELECT status, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM claims GROUP BY status"
    ).fetchall()

    # Policy mix: one row per type.
    mix_rows = db.execute(
        "SELECT policy_type, COUNT(*) AS n FROM policies GROUP BY policy_type ORDER BY n DESC"
    ).fetchall()

    # Expiry depends on today's date (a rule in services.py), so statuses are worked out
    # in Python, reusing that one rule rather than copying it into SQL.
    policies = db.execute("SELECT status, end_date, premium FROM policies").fetchall()
    statuses = Counter(services.effective_status(p["status"], p["end_date"]) for p in policies)
    premium_active = sum(
        p["premium"] for p in policies
        if services.effective_status(p["status"], p["end_date"]) == "ACTIVE"
    )
    renewals_due = sum(1 for p in policies if services.is_renewal_due(p["status"], p["end_date"]))

    return {
        "customers": customers,
        "policies_total": len(policies),
        "policies_active": statuses["ACTIVE"],
        "policies_expired": statuses["EXPIRED"],
        "policies_cancelled": statuses["CANCELLED"],
        "renewals_due": renewals_due,
        "premium_active": round(premium_active, 2),
        "policy_mix": {r["policy_type"]: r["n"] for r in mix_rows},
        "claims_count": {r["status"]: r["n"] for r in claim_rows},
        "claims_amount": {r["status"]: r["total"] for r in claim_rows},
    }


@router.get("/activity", response_model=list[EventOut])
def get_activity(
    customer_id: Optional[int] = None,
    limit: int = 20,
    db: sqlite3.Connection = Depends(get_db),
):
    """The audit log, newest first. Optionally only one customer's history."""
    if customer_id is None:
        rows = db.execute("SELECT * FROM events ORDER BY id DESC LIMIT ?", (limit,))
    else:
        rows = db.execute(
            "SELECT * FROM events WHERE customer_id = ? ORDER BY id DESC LIMIT ?",
            (customer_id, limit),
        )
    return [dict(r) for r in rows.fetchall()]
