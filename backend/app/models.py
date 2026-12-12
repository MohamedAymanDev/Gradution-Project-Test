"""Request and response models. Field names follow docs/CONTRACTS.md."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1)

    @field_validator("email")
    @classmethod
    def _normalise_email(cls, value: str) -> str:
        # Deliberately a light check: `EmailStr` would add the email-validator
        # dependency, which is not in requirements.txt.
        if "@" not in value or "." not in value.split("@")[-1]:
            raise ValueError("not a valid email address")
        return value.strip().lower()


class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    # The frontend contract (T16/T21) names the display field `name`; the backend
    # has always called it `full_name`. Both are returned so neither side has to
    # guess or adapt.
    name: str = ""
    role: str
    department: str
    clearance_level: int


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in_minutes: int
    user: UserOut


class DocumentOut(BaseModel):
    id: str
    filename: str
    doc_type: str
    department: str
    classification_level: int
    confidence_score: float
    structured_data: dict[str, Any] = Field(default_factory=dict)
    created_at: str
    domain: str = ""
    chunk_count: int = 0
    indexed: bool = False


class ChunkOut(BaseModel):
    """One indexed chunk of a document, as the results screen shows it."""

    chunk_id: int
    text: str
    domain: str | None = None
    classification_level: int | None = None
    origin: str | None = None


class DocumentDetail(DocumentOut):
    """A document with its full detail: the extraction, the text and the chunks
    that retrieval can see."""

    extracted_text: str = ""
    uploaded_by: str = ""
    chunks: list[ChunkOut] = Field(default_factory=list)


class UploadResponse(BaseModel):
    document: DocumentOut
    needs_review: bool = False
    review_reasons: list[str] = Field(default_factory=list)
    # What the ingestion step did with the upload (empty when it failed).
    chunk_count: int = 0
    indexed: bool = False
    index_backend: str = ""
    embedder: str = ""
    index_error: str = ""


class QueryRequest(BaseModel):
    question: str = Field(min_length=2)
    domain: str | None = None
    top_k: int = Field(default=5, ge=1, le=20)


class QueryResponse(BaseModel):
    task_id: str
    status: Literal["success", "failed", "requires_review"]
    answer: str
    sources: list[dict[str, Any]] = Field(default_factory=list)
    confidence: float = 0.0
    agent: str = "supervisor"
    execution_time_ms: int = 0


class DashboardSummary(BaseModel):
    documents: int
    pending_reviews: int
    events: int
    queries: int
    by_doc_type: dict[str, int] = Field(default_factory=dict)
    by_department: dict[str, int] = Field(default_factory=dict)


class EventOut(BaseModel):
    id: str
    kind: str
    department: str
    subject: str
    amount: float | None = None
    status: str
    created_at: str


class HealthOut(BaseModel):
    status: str
    version: str
    integrations: dict[str, str]


class EmailIngestRequest(BaseModel):
    sender: str = Field(min_length=3, max_length=254)
    subject: str = ""
    body: str = ""
    # Files already inside the app's upload folder (a CV uploaded first).
    attachment_paths: list[str] = Field(default_factory=list)


class EmailEventOut(BaseModel):
    id: str
    kind: str
    department: str
    subject: str
    sender: str = ""
    summary: str = ""
    routed_to: str = ""
    status: str
    confidence: float = 0.0
    classification_level: int = 1
    amount: float | None = None
    contract_id: str | None = None
    candidate_id: str | None = None
    created_at: str
    payload: dict[str, Any] = Field(default_factory=dict)
    candidate: dict[str, Any] | None = None
    contract: dict[str, Any] | None = None


class EmailIngestResponse(BaseModel):
    event: EmailEventOut
    classification: dict[str, Any]
    facts: dict[str, Any] = Field(default_factory=dict)
    screening: dict[str, Any] | None = None


class CandidateOut(BaseModel):
    id: str
    name: str | None = None
    email: str | None = None
    phone: str | None = None
    skills: list[str] = Field(default_factory=list)
    requisition_id: str | None = None
    match_score: float = 0.0
    qualified: bool = False
    missing_skills: list[str] = Field(default_factory=list)
    source_file: str = ""
    created_at: str


class ContractOut(BaseModel):
    id: str
    reference: str
    client: str
    department: str
    owner_name: str
    owner_email: str
    value: float | None = None
    currency: str = "USD"
    starts_on: str | None = None
    ends_on: str | None = None
    status: str = "active"
    summary: str = ""


class RequisitionOut(BaseModel):
    id: str
    title: str
    department: str
    required_skills: list[str] = Field(default_factory=list)
    min_years: float = 0.0
    status: str = "open"


class RecordSearchOut(BaseModel):
    query: str
    count: int
    results: list[dict[str, Any]] = Field(default_factory=list)


class IndexStats(BaseModel):
    backend: str
    location: str = ""
    chunks: int = 0
    by_domain: dict[str, int] = Field(default_factory=dict)
    embedder: str = ""
    error: str = ""
