"""Runtime configuration, read from the environment with sane defaults."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

try:  # python-dotenv is in requirements.txt; stay importable without it
    from dotenv import load_dotenv
except ImportError:  # pragma: no cover
    load_dotenv = None  # type: ignore[assignment]

if load_dotenv is not None:
    # One .env at the project root, read before any setting is evaluated, so the
    # backend and the RAG pipeline see exactly the same values. Real environment
    # variables win over the file.
    load_dotenv(REPO_ROOT / ".env", override=False)


def _float(name: str, default: float) -> float:
    try:
        value = float(os.getenv(name, default))
    except ValueError:
        return default
    return value if value > 0 else default


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return default


@dataclass
class Settings:
    """Everything the app needs to boot. Override with env vars in tests."""

    db_path: str = field(default_factory=lambda: os.getenv(
        "AGENTICA_DB_PATH", str(REPO_ROOT / "data" / "agentica.db")))
    upload_dir: str = field(default_factory=lambda: os.getenv(
        "AGENTICA_UPLOAD_DIR", str(REPO_ROOT / "data" / "uploads")))
    secret_key: str = field(default_factory=lambda: os.getenv(
        "AGENTICA_SECRET_KEY", "dev-only-change-me"))
    token_ttl_minutes: int = field(
        default_factory=lambda: _int("AGENTICA_TOKEN_TTL_MINUTES", 480))
    max_upload_mb: int = field(
        default_factory=lambda: _int("AGENTICA_MAX_UPLOAD_MB", 10))
    # "auto" uses P1 when importable and falls back to the built-in stub.
    supervisor_backend: str = field(default_factory=lambda: os.getenv(
        "AGENTICA_SUPERVISOR_BACKEND", "auto"))
    # The ordered provider list, e.g. "gemini,groq". Read by rag/llm.py, which
    # owns the fallback behaviour; kept here so the whole config is visible.
    llm_providers: str = field(default_factory=lambda: (
        os.getenv("LLM_PROVIDERS") or "").strip())
    llm_provider: str = field(default_factory=lambda: (
        os.getenv("LLM_PROVIDER") or "").strip().lower())
    llm_model: str = field(default_factory=lambda: (
        os.getenv("LLM_MODEL") or "").strip())
    llm_timeout_seconds: float = field(default_factory=lambda: _float(
        "LLM_TIMEOUT_SECONDS", 60.0))
    retrieval_backend: str = field(default_factory=lambda: (
        os.getenv("RETRIEVAL_BACKEND") or "auto").strip().lower())
    # Confidence under which a document is flagged for a human review.
    review_threshold: float = field(default_factory=lambda: _float(
        "AGENTICA_REVIEW_THRESHOLD", 0.85))
    # Retrieval index (see rag/index.py). "auto" picks Qdrant when qdrant-client
    # imports and falls back to the numpy index otherwise.
    vector_backend: str = field(default_factory=lambda: (
        os.getenv("VECTOR_BACKEND") or "auto").strip().lower())
    embedding_backend: str = field(default_factory=lambda: (
        os.getenv("EMBEDDING_BACKEND") or "auto").strip().lower())
    index_path: str = field(default_factory=lambda: os.getenv(
        "AGENTICA_INDEX_PATH", str(REPO_ROOT / "data" / "vector_store_local")))
    qdrant_path: str = field(default_factory=lambda: os.getenv(
        "AGENTICA_QDRANT_PATH", str(REPO_ROOT / "data" / "vector_store")))
    documents_index_dir: str = field(default_factory=lambda: os.getenv(
        "AGENTICA_DOCS_INDEX_DIR", str(REPO_ROOT / "data" / "documents_index")))
    chunk_size: int = field(default_factory=lambda: _int("AGENTICA_CHUNK_SIZE", 400))
    chunk_overlap: int = field(default_factory=lambda: _int("AGENTICA_CHUNK_OVERLAP", 100))
    cors_origins: list[str] = field(default_factory=lambda: [
        o.strip() for o in os.getenv(
            "AGENTICA_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",") if o.strip()
    ])

    def ensure_dirs(self) -> None:
        Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        Path(self.upload_dir).mkdir(parents=True, exist_ok=True)
        Path(self.documents_index_dir).mkdir(parents=True, exist_ok=True)


settings = Settings()
