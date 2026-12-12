"""Document upload, listing, detail and re-indexing.

An upload runs the whole Phase-1 pipeline in one request:

    preprocess (DocAI) -> store the row in SQLite -> chunk -> embed -> index

so the document is retrievable the moment the response comes back. Before this,
the row was written and shown in the UI, but the vector index was only ever built
from the knowledge-base folder, so retrieval could not see an upload.
"""

from __future__ import annotations

import json
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, UploadFile

from backend.app.adapters import run_docai
from backend.app.config import settings
from backend.app.db import connect, now
from backend.app.errors import ApiError
from backend.app.models import (
    ChunkOut,
    DocumentDetail,
    DocumentOut,
    IndexStats,
    UploadResponse,
)
from backend.app.security import (
    DEPARTMENT_LEVEL,
    CurrentUser,
    get_current_user,
    require_staff,
)
from backend.app.services import ingestion

router = APIRouter(prefix="/documents", tags=["documents"])

ALLOWED_SUFFIXES = {".pdf", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".txt", ".docx"}


def _row_to_document(row) -> DocumentOut:
    keys = row.keys()
    return DocumentOut(
        id=row["id"], filename=row["filename"], doc_type=row["doc_type"],
        department=row["department"],
        classification_level=row["classification_level"],
        confidence_score=row["confidence_score"],
        structured_data=json.loads(row["structured_data"] or "{}"),
        created_at=row["created_at"],
        domain=(row["domain"] if "domain" in keys else "") or "",
        chunk_count=(row["chunk_count"] if "chunk_count" in keys else 0) or 0,
        indexed=bool(row["indexed"]) if "indexed" in keys else False,
    )


@router.post("/upload", response_model=UploadResponse, status_code=201)
async def upload(
    file: UploadFile = File(...),
    user: CurrentUser = Depends(require_staff),
) -> UploadResponse:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        raise ApiError(415, "ERR_UNSUPPORTED_FORMAT",
                       f"File type '{suffix or 'unknown'}' is not supported",
                       ", ".join(sorted(ALLOWED_SUFFIXES)))

    raw = await file.read()
    if len(raw) > settings.max_upload_mb * 1024 * 1024:
        raise ApiError(413, "ERR_FILE_TOO_LARGE",
                       f"File exceeds {settings.max_upload_mb} MB")

    settings.ensure_dirs()
    stored = Path(settings.upload_dir) / f"{uuid.uuid4().hex}{suffix}"
    stored.write_bytes(raw)

    document = run_docai(str(stored))
    department = user.department if user.role != "admin" else "company"
    level = DEPARTMENT_LEVEL.get(department, 1)
    document_id = str(uuid.uuid4())
    structured = document.get("structured_data") or {}
    confidence = float(document.get("confidence_score") or 0.0)
    reasons: list[str] = []
    if confidence < settings.review_threshold:
        reasons.append("low_confidence")

    # Chunk + embed + index before answering, so the next question can already
    # find this document. Never raises: a failure is reported, the upload stands.
    summary = ingestion.ingest_document(
        document_id=document_id,
        filename=file.filename or stored.name,
        text=str(document.get("extracted_text") or ""),
        doc_type=str(document.get("doc_type") or "generic"),
        department=department,
        classification_level=level,
        structured_data=structured,
    )

    with connect() as conn:
        conn.execute(
            "INSERT INTO documents (id, filename, doc_type, department, "
            " classification_level, confidence_score, structured_data, "
            " extracted_text, uploaded_by, created_at, domain, chunk_count, indexed) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (document_id, file.filename or stored.name,
             document.get("doc_type", "generic"), department, level, confidence,
             json.dumps(structured), str(document.get("extracted_text") or "")[:200_000],
             user.id, now(), summary.get("domain", ""),
             int(summary.get("chunk_count") or 0), 1 if summary.get("indexed") else 0),
        )
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()

    return UploadResponse(
        document=_row_to_document(row),
        needs_review=bool(reasons), review_reasons=reasons,
        chunk_count=int(summary.get("chunk_count") or 0),
        indexed=bool(summary.get("indexed")),
        index_backend=str(summary.get("index_backend") or ""),
        embedder=str(summary.get("embedder") or ""),
        index_error=str(summary.get("error") or ""),
    )


@router.get("", response_model=list[DocumentOut])
def list_documents(user: CurrentUser = Depends(get_current_user)) -> list[DocumentOut]:
    query = "SELECT * FROM documents"
    params: list[object] = []
    if not user.is_admin:
        query += " WHERE classification_level <= ?"
        params.append(user.clearance_level)
    query += " ORDER BY created_at DESC LIMIT 200"
    with connect() as conn:
        rows = conn.execute(query, params).fetchall()
    return [_row_to_document(row) for row in rows]


@router.get("/index/stats", response_model=IndexStats)
def index_stats(user: CurrentUser = Depends(get_current_user)) -> IndexStats:
    """What retrieval can see right now: backend, embedder and chunk counts."""
    return IndexStats(**ingestion.index_status())


@router.get("/{document_id}", response_model=DocumentDetail)
def get_document(document_id: str,
                 user: CurrentUser = Depends(get_current_user)) -> DocumentDetail:
    with connect() as conn:
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
    if row is None:
        raise ApiError(404, "ERR_DOCUMENT_NOT_FOUND", f"No document with id {document_id}")
    if not user.is_admin and int(row["classification_level"]) > user.clearance_level:
        raise ApiError(403, "ERR_FORBIDDEN",
                       "This document is above your clearance level")

    chunks = ingestion.document_chunks(document_id)
    base = _row_to_document(row)
    return DocumentDetail(
        **base.model_dump(),
        extracted_text=row["extracted_text"] or "",
        uploaded_by=row["uploaded_by"],
        chunks=[ChunkOut(**chunk) for chunk in chunks],
    )


@router.post("/{document_id}/reindex", response_model=UploadResponse)
def reindex(document_id: str,
            user: CurrentUser = Depends(require_staff)) -> UploadResponse:
    """Rebuild one document's chunks and vectors from what SQL already holds."""
    try:
        summary = ingestion.reindex_document(document_id)
    except KeyError as exc:
        raise ApiError(404, "ERR_DOCUMENT_NOT_FOUND",
                       f"No document with id {document_id}") from exc
    with connect() as conn:
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
    if row is None:
        raise ApiError(404, "ERR_DOCUMENT_NOT_FOUND", f"No document with id {document_id}")
    return UploadResponse(
        document=_row_to_document(row),
        chunk_count=int(summary.get("chunk_count") or 0),
        indexed=bool(summary.get("indexed")),
        index_backend=str(summary.get("index_backend") or ""),
        embedder=str(summary.get("embedder") or ""),
        index_error=str(summary.get("error") or ""),
    )
