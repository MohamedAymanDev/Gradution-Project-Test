import pytest

from schemas import (
    validate_agent_response,
    validate_document_result,
    validate_error_response,
    validate_retrieval_query,
)
from schemas.contracts import ContractViolation

VALID_DOCUMENT = {
    "document_id": "d-1",
    "filename": "invoice_001.pdf",
    "doc_type": "invoice",
    "extracted_text": "text",
    "structured_data": {"total_amount": 10.0},
    "confidence_score": 0.9,
    "processed_at": "2026-02-01T10:00:00Z",
}


def test_valid_document_result_passes():
    assert validate_document_result(VALID_DOCUMENT).filename == "invoice_001.pdf"


def test_bad_doc_type_is_rejected_with_a_readable_error():
    with pytest.raises(ContractViolation) as error:
        validate_document_result({**VALID_DOCUMENT, "doc_type": "receipt"})
    assert "doc_type" in str(error.value)


def test_confidence_must_be_a_probability():
    with pytest.raises(ContractViolation):
        validate_document_result({**VALID_DOCUMENT, "confidence_score": 98})


def test_agent_response_status_is_constrained():
    with pytest.raises(ContractViolation):
        validate_agent_response({"task_id": "t", "status": "done", "agent_name": "x"})
    assert validate_agent_response(
        {"task_id": "t", "status": "success", "agent_name": "x"}
    ).status == "success"


def test_error_response_shape():
    body = {"error_code": "ERR_X", "message": "boom", "details": "", "timestamp": "now"}
    assert validate_error_response(body).error_code == "ERR_X"


def test_retrieval_query_top_k_bounds():
    with pytest.raises(ContractViolation):
        validate_retrieval_query({"query_text": "hi", "top_k": 500})
