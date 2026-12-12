"""Deterministic helpers the agents share: intent routing, amount parsing,
department routing for email events and the finance policy constants.

The numbers in ``APPROVAL_MATRIX`` are transcribed from the team's own policy
document ``data/knowledge_bases/finance/finance_01_invoice_approval.txt``
(section 3, Approval Authority Matrix), so the validation agent enforces the
policy the knowledge base states instead of inventing thresholds.
"""

from __future__ import annotations

import re
from typing import Any

# --- finance policy (finance_01_invoice_approval.txt) --------------------
THREE_WAY_MATCH_THRESHOLD = 500.00
DUPLICATE_TAX_TOLERANCE = 5.00
REVIEW_CONFIDENCE_THRESHOLD = 0.85

APPROVAL_MATRIX: list[tuple[float, str, str]] = [
    (1_000.00, "Automated Finance Agent / Junior Accountant", "1 Business Day"),
    (10_000.00, "Finance Manager", "2 Business Days"),
    (50_000.00, "Director of Finance", "3 Business Days"),
    (float("inf"), "Chief Financial Officer (CFO)", "5 Business Days"),
]


INTENT_KEYWORDS: dict[str, tuple[str, ...]] = {
    "invoice_document": ("invoice", "receipt", "bill"),
    "cv_document": ("cv", "resume", "curriculum"),
    "policy_question": ("policy", "allow", "limit", "entitled", "reimburs",
                        "leave", "vacation"),
    "email_document": ("email", "mail", "message from"),
}

# A question about a document is answered by retrieval. Without this, "what is the
# total on invoice INV-2026-0912?" scored as ``invoice_document`` and was routed to
# the DocAI agent, which had no file to process and answered
# "needs human review: no_document_to_process".
QUESTION_STARTS: tuple[str, ...] = (
    "what", "how", "when", "where", "who", "why", "which", "whose",
    "does", "do", "did", "is", "are", "was", "were", "can", "could",
    "show", "list", "find", "summar", "tell",
    "كم", "ايه", "إيه", "امتى", "فين", "مين", "هل", "ليه", "ازاي",
)

AMOUNT_RE = re.compile(r"(?:(?:USD|EGP|EUR|\$|€|£)\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)")


def classify_intent(query: str, payload: dict[str, Any] | None = None) -> str:
    """Cheap deterministic intent classifier used by the supervisor.

    ``payload`` wins when the caller already knows what it is sending
    (``doc_type``, ``document_id``, ``email``); otherwise the query text is
    scored against ``INTENT_KEYWORDS``.
    """
    payload = payload or {}
    doc_type = str(payload.get("doc_type", "")).lower()
    if doc_type in {"invoice", "cv", "email"}:
        return f"{doc_type}_document"
    if payload.get("document_id") or payload.get("file_path"):
        return "invoice_document"

    text = (query or "").lower()
    if not payload.get("doc_type") and _looks_like_question(text):
        return "policy_question"
    scores = {
        intent: sum(1 for kw in kws if kw in text)
        for intent, kws in INTENT_KEYWORDS.items()
    }
    best = max(scores, key=lambda k: scores[k])
    return best if scores[best] > 0 else "unknown"


def _looks_like_question(text: str) -> bool:
    stripped = (text or "").strip()
    return stripped.endswith("?") or stripped.startswith(QUESTION_STARTS)


def parse_amount(value: Any) -> float | None:
    """Pull a money amount out of a number or a messy string."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    match = AMOUNT_RE.search(str(value))
    if not match:
        return None
    try:
        return float(match.group(1).replace(",", ""))
    except ValueError:
        return None


def approval_for_amount(amount: float | None) -> dict[str, Any]:
    """Return the approver the policy matrix requires for ``amount``."""
    if amount is None:
        return {"required_approver": None, "sla": None, "tier": "unknown"}
    for ceiling, approver, sla in APPROVAL_MATRIX:
        if amount <= ceiling:
            return {
                "required_approver": approver,
                "sla": sla,
                "tier": _tier_label(ceiling),
            }
    return {"required_approver": "Chief Financial Officer (CFO)",
            "sla": "5 Business Days", "tier": "above_50000"}


def _tier_label(ceiling: float) -> str:
    return {
        1_000.00: "up_to_1000",
        10_000.00: "1000_to_10000",
        50_000.00: "10000_to_50000",
    }.get(ceiling, "above_50000")







