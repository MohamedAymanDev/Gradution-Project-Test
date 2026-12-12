"""Upload -> preprocess -> SQL -> chunks -> vectors.

This closes the gap the week-1 build had: ``rag/ingest.py`` builds the index from
``data/knowledge_bases`` only, so a document uploaded through the API was stored
in SQLite and displayed in the UI but never chunked or embedded. Asking about it
returned nothing, which is exactly the behaviour a reviewer notices first.

``ingest_document`` runs the rest of the pipeline for one upload:

1. preprocess      - text + structured fields + confidence (DocAI, called by the
                     router before this module; passed in here)
2. store           - the router writes the row into ``documents`` (SQL)
3. chunk           - ``_split_text`` (LangChain splitter when installed)
4. embed           - ``rag.embeddings.get_embedder()``
5. upsert          - ``rag.index`` so retrieval finds it immediately
6. mirror          - a front-matter text copy under ``data/documents_index``, which
                     is what the offline lexical reader in ``agents/rag_agent.py``
                     reads, so the document is also visible without a vector store

The structured fields are also rendered into a short "record card" that is
prepended to the body before chunking: that is the SQL -> vector direction of the
SQL/vector bridge, so a question about an invoice's amount can match a table
value, not only a sentence someone typed.

Every failure here is reported, never raised: an upload must still succeed (and
be visible in the UI) when the index is unavailable.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.app.config import settings
from rag.index import chunk_point_id, get_index

logger = logging.getLogger(__name__)

DOMAIN_BY_DEPARTMENT = {
    "company": "company",
    "general": "company",
    "support": "company",
    "legal": "company",
    "executive": "company",
    "finance": "finance",
    "hr": "hr",
}

MIRROR_TAG = "uploaded document"


def domain_for(department: str | None) -> str:
    """Which collection a document belongs to. Anything not finance/HR is
    company-wide, which is also the lowest classification level."""
    return DOMAIN_BY_DEPARTMENT.get((department or "").strip().lower(), "company")


def structured_card(
    doc_type: str,
    structured_data: dict[str, Any] | None,
    filename: str,
) -> str:
    """Render extracted fields as text so they are searchable, not just stored."""
    fields = structured_data or {}
    if not fields:
        return ""
    lines = [f"Record: {filename} ({doc_type})"]
    for key, value in fields.items():
        if value in (None, "", [], {}):
            continue
        if isinstance(value, (dict, list)):
            value = json.dumps(value, ensure_ascii=False)
        lines.append(f"{str(key).replace('_', ' ').capitalize()}: {value}")
    return "\n".join(lines)


def document_body(
    text: str,
    doc_type: str,
    structured_data: dict[str, Any] | None,
    filename: str,
) -> str:
    card = structured_card(doc_type, structured_data, filename)
    body = (text or "").strip()
    if card and body:
        return f"{card}\n\n{body}"
    return card or body


def _split_text(text: str, chunk_size: int, chunk_overlap: int) -> list[str]:
    """LangChain's recursive splitter when it is installed, a paragraph splitter
    otherwise, so ingestion works in a backend-only environment too."""
    text = (text or "").strip()
    if not text:
        return []
    try:
        from langchain_text_splitters import RecursiveCharacterTextSplitter  # noqa: PLC0415

        splitter = RecursiveCharacterTextSplitter(
            chunk_size=chunk_size, chunk_overlap=chunk_overlap
        )
        return [piece for piece in splitter.split_text(text) if piece.strip()]
    except Exception:  # noqa: BLE001 - fall back, never fail the upload
        paragraphs = [part.strip() for part in re.split(r"\n\s*\n", text) if part.strip()]
        chunks: list[str] = []
        current = ""
        for paragraph in paragraphs:
            if len(current) + len(paragraph) + 2 <= chunk_size:
                current = f"{current}\n\n{paragraph}".strip()
                continue
            if current:
                chunks.append(current)
            while len(paragraph) > chunk_size:
                chunks.append(paragraph[:chunk_size])
                paragraph = paragraph[chunk_size - chunk_overlap:]
            current = paragraph
        if current:
            chunks.append(current)
        return chunks


def build_chunks(
    *,
    document_id: str,
    filename: str,
    text: str,
    doc_type: str,
    department: str,
    classification_level: int,
    structured_data: dict[str, Any] | None = None,
    effective_date: str | None = None,
) -> list[dict[str, Any]]:
    """Chunk payloads ready for embedding, carrying the metadata the retriever
    filters on (domain, classification level) and the id that links back to SQL."""
    domain = domain_for(department)
    body = document_body(text, doc_type, structured_data, filename)
    pieces = _split_text(body, settings.chunk_size, settings.chunk_overlap)
    chunks: list[dict[str, Any]] = []
    for position, piece in enumerate(pieces):
        metadata: dict[str, Any] = {
            "doc_id": document_id,
            "source": filename,
            "domain": domain,
            "classification_level": int(classification_level),
            "document_type": doc_type,
            "chunk_id": position,
            "origin": "upload",
        }
        if effective_date:
            metadata["effective_date"] = effective_date
        chunks.append({
            "id": chunk_point_id(document_id, position),
            "text": piece,
            "metadata": metadata,
        })
    return chunks


def mirror_path(document_id: str) -> Path:
    return Path(settings.documents_index_dir) / f"{document_id}.txt"


def write_mirror(
    *,
    document_id: str,
    filename: str,
    text: str,
    doc_type: str,
    department: str,
    classification_level: int,
    structured_data: dict[str, Any] | None = None,
) -> str:
    """A front-matter text copy the offline lexical reader can open.

    The keys are the ones ``agents/rag_agent.py`` already understands
    (``department_id``, ``classification_level``, ``document_type``), so uploads
    show up in that path without changing its parsing rules.
    """
    directory = Path(settings.documents_index_dir)
    directory.mkdir(parents=True, exist_ok=True)
    body = document_body(text, doc_type, structured_data, filename)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    front = "\n".join([
        "---",
        f"tag: {MIRROR_TAG}",
        f"doc_id: {document_id}",
        f"source: {filename}",
        f"department_id: {domain_for(department)}",
        f"classification_level: {int(classification_level)}",
        f"document_type: {doc_type}",
        f"uploaded_at: {stamp}",
        "---",
        "",
    ])
    path = mirror_path(document_id)
    path.write_text(front + body[:200_000], encoding="utf-8")
    return str(path)


def remove_mirror(document_id: str) -> None:
    path = mirror_path(document_id)
    if path.exists():
        path.unlink()


def ingest_document(
    *,
    document_id: str,
    filename: str,
    text: str,
    doc_type: str,
    department: str,
    classification_level: int,
    structured_data: dict[str, Any] | None = None,
    effective_date: str | None = None,
) -> dict[str, Any]:
    """Run steps 3-6 for one document. Returns a summary, never raises."""
    summary: dict[str, Any] = {
        "chunk_count": 0,
        "domain": domain_for(department),
        "indexed": False,
        "index_backend": "",
        "embedder": "",
        "mirror_path": "",
        "error": "",
    }
    try:
        chunks = build_chunks(
            document_id=document_id,
            filename=filename,
            text=text,
            doc_type=doc_type,
            department=department,
            classification_level=classification_level,
            structured_data=structured_data,
            effective_date=effective_date,
        )
        summary["chunk_count"] = len(chunks)
        if not chunks:
            summary["error"] = "no text to index"
            return summary

        from rag.embeddings import get_embedder  # noqa: PLC0415 - heavy, lazy

        embedder = get_embedder()
        summary["embedder"] = embedder.name
        vectors = embedder.embed_documents([chunk["text"] for chunk in chunks])
        index = get_index()
        summary["index_backend"] = index.name
        index.delete_document(document_id)  # re-upload replaces, never duplicates
        written = index.upsert([
            {**chunk, "vector": vector} for chunk, vector in zip(chunks, vectors)
        ])
        summary["indexed"] = written > 0
    except Exception as exc:  # noqa: BLE001 - the upload must not fail here
        logger.warning("indexing failed for %s: %s", document_id, exc)
        summary["error"] = f"{type(exc).__name__}: {exc}"

    try:
        summary["mirror_path"] = write_mirror(
            document_id=document_id, filename=filename, text=text, doc_type=doc_type,
            department=department, classification_level=classification_level,
            structured_data=structured_data,
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("mirror write failed for %s: %s", document_id, exc)
        summary["error"] = summary["error"] or f"mirror: {type(exc).__name__}: {exc}"
    return summary


def document_chunks(document_id: str) -> list[dict[str, Any]]:
    """Every indexed chunk of one document, in order (for the results screen)."""
    try:
        return get_index().chunks_for_document(document_id)
    except Exception as exc:  # noqa: BLE001
        logger.warning("chunk lookup failed for %s: %s", document_id, exc)
        return []


def index_status() -> dict[str, Any]:
    try:
        index = get_index()
        stats = index.stats()
    except Exception as exc:  # noqa: BLE001
        return {"backend": "unavailable", "chunks": 0, "error": f"{type(exc).__name__}: {exc}"}
    try:
        from rag.embeddings import get_embedder  # noqa: PLC0415

        stats["embedder"] = get_embedder().name
    except Exception:  # noqa: BLE001
        stats["embedder"] = "unavailable"
    return stats


def reindex_document(document_id: str) -> dict[str, Any]:
    """Rebuild the index entry for a row already in SQL (after a restart, or when
    the vector store was rebuilt from scratch)."""
    from backend.app.db import connect  # noqa: PLC0415 - avoids an import cycle

    with connect() as conn:
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
    if row is None:
        raise KeyError(document_id)
    structured = json.loads(row["structured_data"] or "{}")
    summary = ingest_document(
        document_id=row["id"],
        filename=row["filename"],
        text=row["extracted_text"] or "",
        doc_type=row["doc_type"],
        department=row["department"],
        classification_level=int(row["classification_level"]),
        structured_data=structured,
    )
    with connect() as conn:
        conn.execute(
            "UPDATE documents SET chunk_count = ?, indexed = ?, domain = ? WHERE id = ?",
            (int(summary["chunk_count"]), 1 if summary["indexed"] else 0,
             summary["domain"], document_id),
        )
    return summary


def reindex_all() -> dict[str, Any]:
    """Every document in SQL. Used by scripts/reindex_documents.py."""
    from backend.app.db import connect  # noqa: PLC0415

    with connect() as conn:
        rows = conn.execute("SELECT id FROM documents ORDER BY created_at").fetchall()
    results = []
    for row in rows:
        try:
            results.append({"document_id": row["id"], **reindex_document(row["id"])})
        except Exception as exc:  # noqa: BLE001
            results.append({"document_id": row["id"], "error": f"{type(exc).__name__}: {exc}"})
    indexed = sum(1 for item in results if item.get("indexed"))
    return {"documents": len(results), "indexed": indexed, "results": results}
