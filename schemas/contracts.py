"""The four contracts of ``docs/CONTRACTS.md`` as executable Pydantic models.

P7 owns contract validation: every message that crosses a module boundary can be
checked here before it is trusted. The models are intentionally permissive where
the document is silent (optional fields stay optional) so that a missing field
produces a readable validation error instead of a crash deep inside a module.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

DocType = Literal["invoice", "cv", "email", "generic"]
TaskStatus = Literal["success", "failed", "requires_review"]


class DocumentResult(BaseModel):
    """CONTRACTS.md section 1 - DocAI output, consumed by P1 and P3."""

    document_id: str
    filename: str
    doc_type: DocType = "generic"
    extracted_text: str = ""
    structured_data: dict[str, Any] = Field(default_factory=dict)
    confidence_score: float = Field(default=0.0, ge=0.0, le=1.0)
    processed_at: str


class AgentRequest(BaseModel):
    """CONTRACTS.md section 2 - what the backend sends the supervisor."""

    task_id: str
    session_id: str
    user_query: str
    target_agent: str = "supervisor"
    payload: dict[str, Any] = Field(default_factory=dict)


class AgentResponse(BaseModel):
    """CONTRACTS.md section 2 - what the supervisor returns."""

    task_id: str
    status: TaskStatus
    agent_name: str
    result: dict[str, Any] = Field(default_factory=dict)
    error: dict[str, Any] | None = None
    execution_time_ms: int = 0


class RetrievalQuery(BaseModel):
    """CONTRACTS.md section 3 - RAG query."""

    query_text: str = Field(min_length=1)
    top_k: int = Field(default=5, ge=1, le=50)
    filters: dict[str, Any] = Field(default_factory=dict)


class ChunkResult(BaseModel):
    """CONTRACTS.md section 3 - one retrieved chunk."""

    chunk_id: str
    source_document: str
    page_number: int | None = None
    content: str
    score: float = Field(ge=0.0, le=1.0)


class ErrorResponse(BaseModel):
    """CONTRACTS.md section 4 - the one error shape."""

    error_code: str
    message: str
    details: str = ""
    timestamp: str


class ContractViolation(ValueError):
    """Raised by the validators with a readable list of what went wrong."""

    def __init__(self, contract: str, errors: list[str]) -> None:
        self.contract = contract
        self.errors = errors
        super().__init__(f"{contract} violates the contract: " + "; ".join(errors))


def _check(model: type[BaseModel], payload: dict[str, Any]) -> BaseModel:
    try:
        return model.model_validate(payload)
    except ValidationError as exc:
        raise ContractViolation(model.__name__, [
            f"{'.'.join(str(p) for p in err['loc'])}: {err['msg']}" for err in exc.errors()
        ]) from exc


def validate_document_result(payload: dict[str, Any]) -> DocumentResult:
    return _check(DocumentResult, payload)  # type: ignore[return-value]


def validate_agent_request(payload: dict[str, Any]) -> AgentRequest:
    return _check(AgentRequest, payload)  # type: ignore[return-value]


def validate_agent_response(payload: dict[str, Any]) -> AgentResponse:
    return _check(AgentResponse, payload)  # type: ignore[return-value]


def validate_retrieval_query(payload: dict[str, Any]) -> RetrievalQuery:
    return _check(RetrievalQuery, payload)  # type: ignore[return-value]


def validate_error_response(payload: dict[str, Any]) -> ErrorResponse:
    return _check(ErrorResponse, payload)  # type: ignore[return-value]
