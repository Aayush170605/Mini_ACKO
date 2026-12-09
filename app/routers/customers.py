"""
routers/customers.py: the /customers endpoints.

Concepts shown:
- CRUD mapped to HTTP methods: POST create, GET read, PUT update, DELETE delete.
- Status codes: 201 Created, 204 No Content, 404 Not Found, 409 Conflict.
- Path parameters (/customers/{customer_id}) vs query parameters (?limit=10&offset=0).
- Pagination with LIMIT / OFFSET, and search with LIKE.
- A database constraint (UNIQUE email) turned into a clean HTTP error.
- Transactions: `with db:` saves a change and its audit-log entry together, or neither.
- A JOIN + aggregate query (/customers/{id}/summary).
"""

import sqlite3
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status

from app.database import get_db, log_event
from app.routers.helpers import get_customer_or_404, policy_out
from app.schemas import CustomerCreate, CustomerOut, CustomerSummary

# All routes in this file start with /customers and are grouped under "Customers" in /docs.
router = APIRouter(prefix="/customers", tags=["Customers"])

DUPLICATE_EMAIL = "A customer with this email already exists"


@router.post("", response_model=CustomerOut, status_code=status.HTTP_201_CREATED)
def create_customer(body: CustomerCreate, db: sqlite3.Connection = Depends(get_db)):
    try:
        # `with db:` opens a transaction: COMMIT if the block finishes, ROLLBACK if it raises.
        with db:
            # `?` placeholders: sqlite3 escapes the values for us. Never build SQL with
            # f-strings from user input; that is how SQL injection happens.
            cursor = db.execute(
                "INSERT INTO customers (name, email, phone) VALUES (?, ?, ?)",
                (body.name, body.email, body.phone),
            )
            log_event(db, "CUSTOMER_JOINED", f"{body.name} joined as a customer",
                      customer_id=cursor.lastrowid)
    except sqlite3.IntegrityError:
        # The UNIQUE constraint on email was violated.
        raise HTTPException(status_code=409, detail=DUPLICATE_EMAIL)

    return dict(get_customer_or_404(db, cursor.lastrowid))


@router.get("", response_model=list[CustomerOut])
def list_customers(
    limit: int = 20,
    offset: int = 0,
    search: Optional[str] = None,
    db: sqlite3.Connection = Depends(get_db),
):
    """
    `limit`, `offset` and `search` are *query parameters* because they are not in the path.
    GET /customers?limit=5&offset=10 -> rows 11 to 15. This is pagination.
    GET /customers?search=riya       -> name, email or phone contains "riya".
    """
    sql = "SELECT * FROM customers"
    params: list = []
    if search:
        # LIKE with % on both sides = "contains". The % signs are part of the VALUE,
        # which still goes in through a ? placeholder.
        sql += " WHERE name LIKE ? OR email LIKE ? OR phone LIKE ?"
        pattern = f"%{search}%"
        params += [pattern, pattern, pattern]
    sql += " ORDER BY id LIMIT ? OFFSET ?"
    params += [limit, offset]
    return [dict(r) for r in db.execute(sql, params).fetchall()]


@router.get("/{customer_id}", response_model=CustomerOut)
def get_customer(customer_id: int, db: sqlite3.Connection = Depends(get_db)):
    return dict(get_customer_or_404(db, customer_id))


@router.put("/{customer_id}", response_model=CustomerOut)
def update_customer(
    customer_id: int, body: CustomerCreate, db: sqlite3.Connection = Depends(get_db)
):
    """PUT replaces the whole resource: the client sends every field again."""
    get_customer_or_404(db, customer_id)
    try:
        with db:
            db.execute(
                "UPDATE customers SET name = ?, email = ?, phone = ? WHERE id = ?",
                (body.name, body.email, body.phone, customer_id),
            )
            log_event(db, "CUSTOMER_UPDATED", f"{body.name}'s details were updated",
                      customer_id=customer_id)
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=409, detail=DUPLICATE_EMAIL)
    return dict(get_customer_or_404(db, customer_id))


@router.delete("/{customer_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_customer(customer_id: int, db: sqlite3.Connection = Depends(get_db)):
    """
    Deletes the customer AND all their policies and claims, inside ONE transaction.

    Order matters because of foreign keys: claims point to policies, policies point to
    customers, so we delete children first. If any statement fails, ALL of them are
    rolled back. You never end up half-deleted.
    """
    customer = get_customer_or_404(db, customer_id)
    with db:
        db.execute(
            "DELETE FROM claims WHERE policy_id IN "
            "(SELECT id FROM policies WHERE customer_id = ?)",
            (customer_id,),
        )
        db.execute("DELETE FROM policies WHERE customer_id = ?", (customer_id,))
        db.execute("DELETE FROM customers WHERE id = ?", (customer_id,))
        # The audit log has no foreign keys, so this entry survives the deletion.
        log_event(db, "CUSTOMER_DELETED", f"{customer['name']} and their records were deleted",
                  customer_id=customer_id)
    # 204 means "it worked, and there is no body to send back".
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{customer_id}/summary", response_model=CustomerSummary)
def customer_summary(customer_id: int, db: sqlite3.Connection = Depends(get_db)):
    """
    One customer with all their policies, plus totals.
    Shows a JOIN (claims -> policies) and aggregate functions (SUM, COUNT).
    """
    customer = get_customer_or_404(db, customer_id)

    policies = db.execute(
        "SELECT * FROM policies WHERE customer_id = ? ORDER BY id", (customer_id,)
    ).fetchall()

    totals = db.execute(
        """
        SELECT
            (SELECT COALESCE(SUM(premium), 0) FROM policies WHERE customer_id = ?) AS total_premium,
            COUNT(c.id) AS total_claims
        FROM claims c
        JOIN policies p ON p.id = c.policy_id
        WHERE p.customer_id = ?
        """,
        (customer_id, customer_id),
    ).fetchone()

    return {
        "customer": dict(customer),
        "policies": [policy_out(p) for p in policies],
        "total_premium_paid": totals["total_premium"],
        "total_claims": totals["total_claims"],
    }
