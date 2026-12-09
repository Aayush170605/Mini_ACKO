"""
routers/policies.py: the /policies endpoints. Journeys: BUY, RENEW, CANCEL.

Concepts shown:
- The router asks services.py for business decisions (premium, dates, expiry) instead of
  computing them inline.
- Filtering with optional query parameters (?customer_id=1&status=ACTIVE&policy_type=car).
- Action endpoints (POST /policies/{id}/renew) for things that are not plain CRUD.
- Soft delete: cancelling sets status='CANCELLED' instead of removing the row,
  so history (and any claims) are kept.
- Route order: /policies/quote must be declared before /policies/{policy_id}.
"""

import sqlite3
from typing import Optional

from fastapi import APIRouter, Depends, Query, status

from app import services
from app.database import get_db, log_event
from app.routers.helpers import get_customer_or_404, get_policy_or_404, policy_out
from app.schemas import PolicyCreate, PolicyOut, QuoteOut

router = APIRouter(prefix="/policies", tags=["Policies"])


@router.post("", response_model=PolicyOut, status_code=status.HTTP_201_CREATED)
def buy_policy(body: PolicyCreate, db: sqlite3.Connection = Depends(get_db)):
    """BUY journey: the client says what it wants; the server prices it and sets the dates."""
    customer = get_customer_or_404(db, body.customer_id)

    policy_type = body.policy_type.lower()
    premium = services.calculate_premium(policy_type, body.sum_insured)
    start_date, end_date = services.new_policy_dates()

    with db:
        cursor = db.execute(
            """
            INSERT INTO policies (customer_id, policy_type, sum_insured, premium, start_date, end_date)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (body.customer_id, policy_type, body.sum_insured, premium, start_date, end_date),
        )
        log_event(
            db, "POLICY_BOUGHT",
            f"{customer['name']} bought a {policy_type} policy for {services.format_inr(premium)} a year",
            customer_id=body.customer_id, policy_id=cursor.lastrowid,
        )
    return policy_out(get_policy_or_404(db, cursor.lastrowid))


@router.get("/quote", response_model=QuoteOut)
def get_quote(policy_type: str, sum_insured: float):
    """
    Price a policy without buying it. The frontend calls this as you type, so the price
    you see comes from the same services.calculate_premium() the server uses when you buy:
    one source of truth, no duplicated pricing logic in JavaScript.

    Route order matters: this must be declared BEFORE /{policy_id}. Otherwise FastAPI would
    try to read "quote" as a policy id.
    """
    return {
        "policy_type": policy_type.lower(),
        "sum_insured": sum_insured,
        "premium": services.calculate_premium(policy_type, sum_insured),
    }


@router.get("", response_model=list[PolicyOut])
def list_policies(
    customer_id: Optional[int] = None,
    policy_type: Optional[str] = None,
    # The query parameter is called "status", but a Python variable called `status` would
    # hide the `status` module imported above (used for status codes). `alias` lets the
    # URL say ?status=ACTIVE while the code says status_filter.
    status_filter: Optional[str] = Query(None, alias="status"),
    db: sqlite3.Connection = Depends(get_db),
):
    """
    All filters are optional. We build the WHERE clause from the ones that were sent.
    Only fixed column names go into the SQL text; the values still go in as `?` params.
    """
    sql = "SELECT * FROM policies"
    conditions, params = [], []

    if customer_id is not None:
        conditions.append("customer_id = ?")
        params.append(customer_id)
    if policy_type is not None:
        conditions.append("policy_type = ?")
        params.append(policy_type.lower())

    if conditions:
        sql += " WHERE " + " AND ".join(conditions)
    sql += " ORDER BY id"

    policies = [policy_out(r) for r in db.execute(sql, params).fetchall()]

    # EXPIRED is computed (it depends on today's date), so this filter runs in Python
    # on the computed field instead of in SQL.
    if status_filter is not None:
        policies = [p for p in policies if p["effective_status"] == status_filter.upper()]
    return policies


@router.get("/{policy_id}", response_model=PolicyOut)
def get_policy(policy_id: int, db: sqlite3.Connection = Depends(get_db)):
    return policy_out(get_policy_or_404(db, policy_id))


@router.post("/{policy_id}/renew", response_model=PolicyOut)
def renew_policy(policy_id: int, db: sqlite3.Connection = Depends(get_db)):
    """RENEW journey: extend by one year and re-price (rates may have changed since)."""
    policy = get_policy_or_404(db, policy_id)

    new_end = services.renewed_end_date(policy["end_date"])
    new_premium = services.calculate_premium(policy["policy_type"], policy["sum_insured"])

    with db:
        db.execute(
            "UPDATE policies SET end_date = ?, premium = ?, status = 'ACTIVE' WHERE id = ?",
            (new_end, new_premium, policy_id),
        )
        log_event(
            db, "POLICY_RENEWED",
            f"{policy['policy_type'].capitalize()} policy #{policy_id} renewed until {services.format_date(new_end)}",
            customer_id=policy["customer_id"], policy_id=policy_id,
        )
    return policy_out(get_policy_or_404(db, policy_id))


@router.post("/{policy_id}/cancel", response_model=PolicyOut)
def cancel_policy(policy_id: int, db: sqlite3.Connection = Depends(get_db)):
    """Soft delete: the row stays, only its status changes."""
    policy = get_policy_or_404(db, policy_id)
    with db:
        db.execute("UPDATE policies SET status = 'CANCELLED' WHERE id = ?", (policy_id,))
        log_event(
            db, "POLICY_CANCELLED",
            f"{policy['policy_type'].capitalize()} policy #{policy_id} was cancelled",
            customer_id=policy["customer_id"], policy_id=policy_id,
        )
    return policy_out(get_policy_or_404(db, policy_id))
