"""P7 - shared contract models and validators (docs/CONTRACTS.md)."""

from schemas.contracts import (
    AgentRequest,
    AgentResponse,
    ChunkResult,
    DocumentResult,
    ErrorResponse,
    RetrievalQuery,
    validate_agent_request,
    validate_agent_response,
    validate_document_result,
    validate_error_response,
    validate_retrieval_query,
)

__all__ = [
    "AgentRequest",
    "AgentResponse",
    "ChunkResult",
    "DocumentResult",
    "ErrorResponse",
    "RetrievalQuery",
    "validate_agent_request",
    "validate_agent_response",
    "validate_document_result",
    "validate_error_response",
    "validate_retrieval_query",
]
