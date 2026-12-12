"""Checks extracted data against the company policy before it is trusted."""

from __future__ import annotations

from typing import Any

from agents.base import BaseAgent
from agents.state import AgentState
from agents.tools import (
    APPROVAL_MATRIX,
    DUPLICATE_TAX_TOLERANCE,
    REVIEW_CONFIDENCE_THRESHOLD,
    THREE_WAY_MATCH_THRESHOLD,
    approval_for_amount,
    parse_amount,
)


class ValidationAgent(BaseAgent):
    """Applies the invoice approval policy and the CV completeness rules.

    Every rule below is traceable to the team's knowledge base
    (``finance_01_invoice_approval.txt``) or to ``docs/CONTRACTS.md``; nothing
    here is a new business rule.
    """

    name = "validation_agent"

    def handle(self, state: AgentState) -> None:
        checks: list[dict[str, Any]] = []
        for document in state.documents or state.request.payload.get("documents", []):
            doc_type = str(document.get("doc_type", "generic"))
            if doc_type == "invoice":
                checks.extend(self._check_invoice(document, state))
            elif doc_type == "cv":
                checks.extend(self._check_cv(document, state))
            confidence = float(document.get("confidence_score", 1.0) or 0.0)
            if confidence and confidence < REVIEW_CONFIDENCE_THRESHOLD:
                state.need_review(f"low_confidence:{document.get('filename')}")
                checks.append({"rule": "confidence", "passed": False,
                               "detail": f"confidence {confidence:.2f} < "
                                         f"{REVIEW_CONFIDENCE_THRESHOLD}"})
        state.findings["validation"] = {
            "checks": checks,
            "passed": all(c["passed"] for c in checks) if checks else True,
        }
        state.note(self.name, f"{len(checks)} rule(s) checked")

    # -- invoice ---------------------------------------------------------
    def _check_invoice(self, document: dict[str, Any],
                       state: AgentState) -> list[dict[str, Any]]:
        data = document.get("structured_data") or {}
        amount = parse_amount(data.get("total_amount") or data.get("amount"))
        approval = approval_for_amount(amount)
        checks = [{
            "rule": "approval_authority",
            "passed": True,
            "detail": f"{approval['required_approver']} (SLA {approval['sla']})",
        }]

        if amount is not None and amount > THREE_WAY_MATCH_THRESHOLD:
            has_po = bool(data.get("po_number"))
            checks.append({
                "rule": "three_way_match",
                "passed": has_po,
                "detail": f"amount {amount:.2f} > {THREE_WAY_MATCH_THRESHOLD:.2f}; "
                          f"PO {'present' if has_po else 'missing'}",
            })
            if not has_po:
                state.need_review(f"missing_po:{document.get('filename')}")

        if amount is not None and amount > APPROVAL_MATRIX[0][0]:
            state.need_review(
                f"human_approval_required:{document.get('filename')}:{approval['required_approver']}"
            )

        declared = parse_amount(data.get("tax_amount"))
        computed = parse_amount(data.get("tax_amount_computed"))
        if declared is not None and computed is not None:
            gap = abs(declared - computed)
            checks.append({
                "rule": "tax_consistency",
                "passed": gap <= DUPLICATE_TAX_TOLERANCE,
                "detail": f"gap {gap:.2f}",
            })
            if gap > DUPLICATE_TAX_TOLERANCE:
                state.need_review(f"tax_discrepancy:{document.get('filename')}")

        if not data.get("vendor") and not data.get("vendor_name"):
            checks.append({"rule": "vendor_present", "passed": False,
                           "detail": "no vendor name extracted"})
            state.need_review(f"missing_vendor:{document.get('filename')}")
        return checks

    # -- cv --------------------------------------------------------------
    def _check_cv(self, document: dict[str, Any],
                  state: AgentState) -> list[dict[str, Any]]:
        data = document.get("structured_data") or {}
        contact = data.get("contact") or {}
        checks = [
            {"rule": "cv_name", "passed": bool(data.get("name")),
             "detail": data.get("name") or "missing"},
            {"rule": "cv_contact", "passed": bool(contact.get("email") or contact.get("phone")),
             "detail": contact.get("email") or contact.get("phone") or "missing"},
        ]
        for check in checks:
            if not check["passed"]:
                state.need_review(f"{check['rule']}:{document.get('filename')}")
        return checks
