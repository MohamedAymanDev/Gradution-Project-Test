import pytest

from agents.contracts import AgentRequest
from agents.rag_agent import lexical_retrieve
from agents.supervisor import Supervisor
from agents.tools import approval_for_amount, classify_intent


@pytest.mark.parametrize(
    ("query", "payload", "expected"),
    [
        ("please process this invoice", {}, "invoice_document"),
        ("read this CV for the backend role", {}, "cv_document"),
        ("what is the travel expense limit?", {}, "policy_question"),
        ("new email from a vendor", {}, "email_document"),
        ("hello", {}, "unknown"),
        ("anything", {"doc_type": "cv"}, "cv_document"),
    ],
)
def test_intent_classification(query, payload, expected):
    assert classify_intent(query, payload) == expected


def test_supervisor_routes_policy_question_to_rag(kb_dir):
    response = Supervisor().run(AgentRequest(
        user_query="What is the annual paid leave entitlement?",
        payload={"question": "How many annual leave days do employees get?"},
    ))
    assert "rag_agent" in response.result["route"]
    retrieval = response.result["findings"]["retrieval"]
    assert retrieval["status"] == "success"
    assert retrieval["backend"] == "lexical"
    assert any(s["source"].startswith("hr_01") for s in retrieval["sources"])


def test_rag_agent_hides_documents_above_the_clearance_level(kb_dir):
    visible = lexical_retrieve("executive compensation bonus", max_classification_level=1)
    allowed = lexical_retrieve("executive compensation bonus", max_classification_level=4)
    assert all(hit["classification_level"] <= 1 for hit in visible)
    assert any(hit["classification_level"] == 4 for hit in allowed)


@pytest.mark.parametrize(
    ("amount", "approver"),
    [
        (500.0, "Automated Finance Agent / Junior Accountant"),
        (1_000.0, "Automated Finance Agent / Junior Accountant"),
        (1_000.01, "Finance Manager"),
        (25_000.0, "Director of Finance"),
        (90_000.0, "Chief Financial Officer (CFO)"),
        (None, None),
    ],
)
def test_approval_matrix(amount, approver):
    assert approval_for_amount(amount)["required_approver"] == approver
