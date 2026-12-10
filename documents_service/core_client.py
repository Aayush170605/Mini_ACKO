"""
core_client.py: how the documents service talks to the core service. Over HTTP, never by
importing core's code or opening core's database.

Concepts shown:
- Service-to-service calls: core is "just another API" to us, found through CORE_API_URL.
- Timeouts: never wait forever for another service. A short timeout turns "core is stuck"
  into a quick 503 for our caller instead of a hung request.
- Two kinds of failure, handled differently:
    the claim does not exist  -> core answers 404 -> we answer 404 to our caller
    core cannot be reached    -> network error    -> we answer 503 Service Unavailable
- Don't trust the browser for facts another service owns: the browser says "claim 7", and
  we ask core what claim 7 actually is (its amount, its policy type) before the AI check.
"""

import httpx

from documents_service.config import CORE_API_URL

TIMEOUT_SECONDS = 5


class CoreUnavailable(Exception):
    """Core could not be reached or answered with an error (not a plain 404)."""


def get_claim_context(claim_id: int) -> dict | None:
    """
    The facts the AI check needs about a claim, fetched from core.
    Returns None if core says the claim does not exist. Raises CoreUnavailable otherwise.
    """
    try:
        with httpx.Client(base_url=CORE_API_URL, timeout=TIMEOUT_SECONDS) as client:
            claim_response = client.get(f"/claims/{claim_id}")
            if claim_response.status_code == 404:
                return None
            claim_response.raise_for_status()
            claim = claim_response.json()

            policy_response = client.get(f"/policies/{claim['policy_id']}")
            policy_response.raise_for_status()
            policy = policy_response.json()
    except httpx.HTTPError as error:  # connection refused, timeout, 5xx, ...
        raise CoreUnavailable(str(error)) from error

    return {
        "claim_id": claim["id"],
        "claim_status": claim["status"],
        "amount": claim["amount"],
        "reason": claim["reason"],
        "policy_id": policy["id"],
        "policy_type": policy["policy_type"],
        "sum_insured": policy["sum_insured"],
    }
