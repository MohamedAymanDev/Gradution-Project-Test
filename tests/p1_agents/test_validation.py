from agents.contracts import AgentRequest
from agents.supervisor import Supervisor

INVOICE = {
    "filename": "invoice_900.pdf",
    "doc_type": "invoice",
    "extracted_text": "Invoice 900",
    "structured_data": {"invoice_number": "900", "vendor": "Acme",
                        "total_amount": 1200.0, "currency": "USD"},
    "confidence_score": 0.97,
}


def _run(document, query="process this invoice"):
    return Supervisor().run(AgentRequest(
        user_query=query,
        payload={"doc_type": "invoice", "document": document},
    ))


def test_invoice_over_1000_needs_human_approval():
    response = _run(INVOICE)
    assert response.status == "requires_review"
    reasons = " ".join(response.result["review_reasons"])
    assert "Finance Manager" in reasons


def test_invoice_over_500_without_po_flags_three_way_match():
    response = _run(INVOICE)
    checks = {c["rule"]: c for c in response.result["findings"]["validation"]["checks"]}
    assert checks["three_way_match"]["passed"] is False


def test_invoice_with_po_and_small_amount_passes():
    small = {**INVOICE, "structured_data": {**INVOICE["structured_data"],
                                            "total_amount": 240.0, "po_number": "PO-1"}}
    response = _run(small)
    assert response.status == "success"
    assert response.result["findings"]["validation"]["passed"] is True


def test_low_confidence_needs_review():
    low = {**INVOICE, "structured_data": {**INVOICE["structured_data"], "total_amount": 100.0},
           "confidence_score": 0.4}
    response = _run(low)
    assert response.status == "requires_review"
    assert any("low_confidence" in r for r in response.result["review_reasons"])


def test_missing_document_is_flagged():
    response = Supervisor().run(AgentRequest(
        user_query="process this invoice",
        payload={"doc_type": "invoice"},
    ))
    assert "no_document_to_process" in response.result["review_reasons"]
