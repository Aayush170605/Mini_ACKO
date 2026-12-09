"""
routers/claims.py: the /claims endpoints. Journey: CLAIM.

Concepts shown:
- A simple *state machine*: a claim starts as FILED and moves to APPROVED or REJECTED.
- Timestamps set by the database (`datetime('now')`) so every server agrees on the time.
- A JOIN that filters claims by a column on another table (customer_id lives on policies).
"""

import sqlite3
from typing import Optional

from fastapi import APIRouter, Depends, Query, status

from app import services
from app.database import get_db, log_event
from app.routers.helpers import get_claim_or_404, get_customer_or_404, get_policy_or_404
from app.schemas import ClaimCreate, ClaimDecision, ClaimOut

router = APIRouter(prefix="/claims", tags=["Claims"])


@router.post("", response_model=ClaimOut, status_code=status.HTTP_201_CREATED)
def file_claim(body: ClaimCreate, db: sqlite3.Connection = Depends(get_db)):
    """CLAIM journey, step 1: the customer files a claim against one of their policies."""
    policy = get_policy_or_404(db, body.policy_id)
    customer = get_customer_or_404(db, policy["customer_id"])

    with db:
        cursor = db.execute(
            "INSERT INTO claims (policy_id, amount, reason) VALUES (?, ?, ?)",
            (body.policy_id, body.amount, body.reason),
        )
        log_event(
            db, "CLAIM_FILED",
            f"{customer['name']} filed a claim for {services.format_inr(body.amount)}: {body.reason}",
            customer_id=customer["id"], policy_id=body.policy_id, claim_id=cursor.lastrowid,
        )
    return dict(get_claim_or_404(db, cursor.lastrowid))


@router.get("", response_model=list[ClaimOut])
def list_claims(
    policy_id: Optional[int] = None,
    customer_id: Optional[int] = None,
    status_filter: Optional[str] = Query(None, alias="status"),  # see policies.py for why
    db: sqlite3.Connection = Depends(get_db),
):
    """
    Claims don't store customer_id, but policies do. To answer "all claims of customer 3"
    we JOIN claims to policies and filter on p.customer_id.
    """
    sql = "SELECT c.* FROM claims c JOIN policies p ON p.id = c.policy_id"
    conditions, params = [], []

    if policy_id is not None:
        conditions.append("c.policy_id = ?")
        params.append(policy_id)
    if customer_id is not None:
        conditions.append("p.customer_id = ?")
        params.append(customer_id)
    if status_filter is not None:
        conditions.append("c.status = ?")
        params.append(status_filter.upper())

    if conditions:
        sql += " WHERE " + " AND ".join(conditions)
    sql += " ORDER BY c.id"

    return [dict(r) for r in db.execute(sql, params).fetchall()]


@router.get("/{claim_id}", response_model=ClaimOut)
def get_claim(claim_id: int, db: sqlite3.Connection = Depends(get_db)):
    return dict(get_claim_or_404(db, claim_id))


@router.post("/{claim_id}/decision", response_model=ClaimOut)
def decide_claim(claim_id: int, body: ClaimDecision, db: sqlite3.Connection = Depends(get_db)):
    """CLAIM journey, step 2: an ACKO agent approves or rejects the claim, with a note."""
    claim = get_claim_or_404(db, claim_id)
    policy = get_policy_or_404(db, claim["policy_id"])

    new_status = "APPROVED" if body.approve else "REJECTED"
    with db:
        db.execute(
            "UPDATE claims SET status = ?, decided_at = datetime('now'), decision_note = ? WHERE id = ?",
            (new_status, body.note, claim_id),
        )
        log_event(
            db, f"CLAIM_{new_status}",
            f"Claim #{claim_id} for {services.format_inr(claim['amount'])} was {new_status.lower()}",
            customer_id=policy["customer_id"], policy_id=policy["id"], claim_id=claim_id,
        )
    return dict(get_claim_or_404(db, claim_id))
