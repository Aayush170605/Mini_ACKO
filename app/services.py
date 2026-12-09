"""
services.py: business rules, kept apart from HTTP and SQL.

Concepts shown:
- Separation of concerns: "how much does a car policy cost?" is a business question.
  It should not care whether it was called from an API, a script, or a test.
- Pure functions: same input -> same output, no database, no side effects.
  These are the easiest functions to unit test later.
- Single source of truth: the frontend never re-implements these rules; it asks the API.
"""

from datetime import date, timedelta

# Yearly premium as a fraction of the sum insured. Made-up numbers, for learning only.
PREMIUM_RATES = {
    "car": 0.03,      # 3%
    "bike": 0.02,     # 2%
    "health": 0.05,   # 5%
}
DEFAULT_RATE = 0.04   # used for any policy type not listed above

POLICY_LENGTH_DAYS = 365
RENEWAL_WINDOW_DAYS = 30   # a policy is "due for renewal" this many days before it ends


def calculate_premium(policy_type: str, sum_insured: float) -> float:
    """Yearly premium = sum insured x rate for that policy type, rounded to 2 decimals."""
    rate = PREMIUM_RATES.get(policy_type.lower(), DEFAULT_RATE)
    return round(sum_insured * rate, 2)


def new_policy_dates(today: date | None = None) -> tuple[str, str]:
    """A new policy starts today and lasts one year. Dates are ISO strings: 'YYYY-MM-DD'."""
    start = today or date.today()
    end = start + timedelta(days=POLICY_LENGTH_DAYS)
    return start.isoformat(), end.isoformat()


def renewed_end_date(current_end_date: str, today: date | None = None) -> str:
    """
    Renewing adds one more year.
    If the policy already lapsed, the new year starts from today instead of the old end date,
    so the customer does not pay for time that has already passed.
    """
    current_end = date.fromisoformat(current_end_date)
    base = max(current_end, today or date.today())
    return (base + timedelta(days=POLICY_LENGTH_DAYS)).isoformat()


def days_left(end_date: str, today: date | None = None) -> int:
    """Days until the policy ends. Negative once it has ended."""
    return (date.fromisoformat(end_date) - (today or date.today())).days


def effective_status(stored_status: str, end_date: str, today: date | None = None) -> str:
    """
    The database stores ACTIVE or CANCELLED. Whether a policy has *expired* depends on
    today's date, so it is worked out when we read it instead of being stored (a stored
    value would go stale overnight).
    """
    if stored_status == "ACTIVE" and days_left(end_date, today) < 0:
        return "EXPIRED"
    return stored_status


def is_renewal_due(stored_status: str, end_date: str, today: date | None = None) -> bool:
    """Not cancelled, and ending within the renewal window (or already ended)."""
    return stored_status != "CANCELLED" and days_left(end_date, today) <= RENEWAL_WINDOW_DAYS


def format_date(iso_date: str) -> str:
    """'2027-12-20' -> '20 December 2027', easier to read than the ISO form we store."""
    d = date.fromisoformat(iso_date)
    return f"{d.day} {d.strftime('%B %Y')}"


def format_inr(amount: float) -> str:
    """
    Indian number format for messages: 1234567 -> '₹12,34,567'.
    The last 3 digits are one group, then groups of 2 (lakh, crore).
    """
    digits = str(abs(int(round(amount))))
    if len(digits) > 3:
        head, tail = digits[:-3], digits[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        digits = ",".join(groups) + "," + tail
    return ("-" if amount < 0 else "") + "₹" + digits
