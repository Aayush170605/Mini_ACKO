"""
schemas.py: the *API contract*. What a client sends in, and what it gets back.

Concepts shown:
- Separate "Create" models (request body) from "Out" models (response body).
  The client never sends `id`, `premium` or `status`; the server decides those.
- `response_model` in the routers uses the "Out" models, so the response shape is fixed and
  shows up in the auto-generated docs at /docs.
- Computed fields: `effective_status` and `days_left` are not columns in the database;
  the server works them out from the stored data on every read.

No validation rules yet (no min/max lengths, no positive-number checks). Adding them is a
later exercise; see README.md.
"""

from typing import Optional

from pydantic import BaseModel


# ---------- Customers ----------
class CustomerCreate(BaseModel):
    name: str
    email: str
    phone: Optional[str] = None


class CustomerOut(BaseModel):
    id: int
    name: str
    email: str
    phone: Optional[str]
    created_at: str


# ---------- Policies ----------
class PolicyCreate(BaseModel):
    """Body for 'buy a policy'. Premium and dates are calculated by the server."""
    customer_id: int
    policy_type: str        # 'car', 'bike' or 'health'
    sum_insured: float


class PolicyOut(BaseModel):
    id: int
    customer_id: int
    policy_type: str
    sum_insured: float
    premium: float
    start_date: str
    end_date: str
    status: str             # stored: ACTIVE or CANCELLED
    effective_status: str   # computed: ACTIVE, EXPIRED or CANCELLED
    days_left: int          # computed: days until end_date (negative once ended)
    renewal_due: bool       # computed: ends within the renewal window
    created_at: str


class QuoteOut(BaseModel):
    """A price quote: what a policy would cost, without buying it."""
    policy_type: str
    sum_insured: float
    premium: float


# ---------- Claims ----------
class ClaimCreate(BaseModel):
    policy_id: int
    amount: float
    reason: str


class ClaimDecision(BaseModel):
    """Body for approving or rejecting a claim."""
    approve: bool
    note: Optional[str] = None   # e.g. why it was rejected; shown to the customer


class ClaimOut(BaseModel):
    id: int
    policy_id: int
    amount: float
    reason: str
    status: str
    created_at: str
    decided_at: Optional[str]
    decision_note: Optional[str]


# ---------- Dashboard ----------
class EventOut(BaseModel):
    id: int
    kind: str
    message: str
    customer_id: Optional[int]
    policy_id: Optional[int]
    claim_id: Optional[int]
    created_at: str


class StatsOut(BaseModel):
    customers: int
    policies_total: int
    policies_active: int
    policies_expired: int
    policies_cancelled: int
    renewals_due: int
    premium_active: float           # yearly premium from active policies
    policy_mix: dict[str, int]      # {"car": 3, "health": 2, ...}
    claims_count: dict[str, int]    # {"FILED": 2, "APPROVED": 1, ...}
    claims_amount: dict[str, float]


# ---------- A combined view (built with a SQL JOIN) ----------
class CustomerSummary(BaseModel):
    customer: CustomerOut
    policies: list[PolicyOut]
    total_premium_paid: float
    total_claims: int
