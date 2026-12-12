"""The bridge between SQLite and the vector index.

Two stores answer two different questions. SQLite knows exactly what a record is:
a contract with an owner, a requisition with required skills, an event with a
status. The vector index knows what a question is about, in words. Without a
bridge you have to choose: search the index and lose the record, or read the table
and lose the search.

This module keeps both, in the direction that matters for Phase 1:

* <b>table -> vector</b>: ``record_card`` renders a row as the few lines that make
  it findable ("Contract CT-2026-114 / Client: Nile Logistics / Owner: Hala
  Mansour / ..."), and ``index_record`` writes that card into the index under the
  id ``table:<table>:<row id>``.
* <b>vector -> table</b>: ``hydrate`` takes a search hit and returns the full row
  it came from, so an answer can show the record itself, not a fragment of its
  text.

The same card text is what the record search returns, so what the model reads and
what the employee sees cannot drift apart.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from backend.app.db import connect
from rag.index import chunk_point_id, get_index

logger = logging.getLogger(__name__)

RECORD_PREFIX = "table:"

# Which tables the bridge indexes, the department each row belongs to and the
# clearance it carries. Everything here is Phase-1 data the product itself
# writes (email events, candidates) or the company's own master data.
TABLES: dict[str, dict[str, str]] = {
    "contracts": {"domain": "company", "level": "1", "id": "id"},
    "requisitions": {"domain": "hr", "level": "2", "id": "id"},
    "candidates": {"domain": "hr", "level": "2", "id": "id"},
    "events": {"domain": "company", "level": "1", "id": "id"},
}


def record_doc_id(table: str, row_id: str) -> str:
    return f"{RECORD_PREFIX}{table}:{row_id}"


def parse_record_doc_id(doc_id: str) -> tuple[str, str] | None:
    if not doc_id or not doc_id.startswith(RECORD_PREFIX):
        return None
    rest = doc_id[len(RECORD_PREFIX):]
    table, _, row_id = rest.partition(":")
    if not table or not row_id:
        return None
    return table, row_id


def _value(value: Any) -> str:
    if value in (None, "", [], {}):
        return ""
    if isinstance(value, (list, tuple)):
        return ", ".join(str(item) for item in value)
    if isinstance(value, dict):
        return json.dumps(value, ensure_ascii=False)
    return str(value)


def record_card(table: str, row: dict[str, Any]) -> str:
    """The lines that make one row findable, in a stable order."""
    titles = {
        "contracts": "Contract",
        "requisitions": "Open role",
        "candidates": "Candidate",
        "events": "Email event",
    }
    order = {
        "contracts": ("reference", "client", "owner_name", "owner_email", "value",
                      "currency", "starts_on", "ends_on", "status", "summary"),
        "requisitions": ("title", "department", "required_skills", "min_years", "status"),
        "candidates": ("name", "email", "phone", "requisition_id", "match_score",
                       "qualified", "missing_skills", "source_file"),
        "events": ("kind", "sender", "subject", "summary", "department", "status",
                   "routed_to", "amount"),
    }
    lines = [f"{titles.get(table, table)} record ({table})"]
    for key in order.get(table, tuple(row.keys())):
        text = _value(row.get(key))
        if text:
            lines.append(f"{key.replace('_', ' ').capitalize()}: {text}")
    return "\n".join(lines)


def record_domain_level(table: str, row: dict[str, Any]) -> tuple[str, int]:
    spec = TABLES.get(table, {})
    domain = spec.get("domain", "company")
    level = int(spec.get("level", 1))
    # A row can be more specific than its table: an HR event stays in HR, a
    # contract belongs to the department that owns it.
    row_domain = (row.get("domain") or row.get("department") or "").strip().lower()
    if row_domain in {"finance", "hr", "company"}:
        domain = row_domain
    if row.get("classification_level"):
        try:
            level = int(row["classification_level"])
        except (TypeError, ValueError):
            pass
    return domain, level


def index_record(table: str, row: dict[str, Any], *, embedder=None) -> dict[str, Any]:
    """Write one row into the index (idempotent: the point id is the row id)."""
    from rag.embeddings import get_embedder  # noqa: PLC0415

    row_id = str(row.get(TABLES.get(table, {}).get("id", "id")) or "")
    if not row_id:
        return {"indexed": False, "reason": "row has no id"}
    domain, level = record_domain_level(table, row)
    card = record_card(table, row)
    doc_id = record_doc_id(table, row_id)
    embedder = embedder or get_embedder()
    vector = embedder.embed_documents([card])[0]
    index = get_index()
    index.delete_document(doc_id)
    written = index.upsert([{
        "id": chunk_point_id(doc_id, 0),
        "text": card,
        "vector": vector,
        "metadata": {
            "doc_id": doc_id, "source": f"{table}:{row_id}", "domain": domain,
            "classification_level": level, "document_type": table, "chunk_id": 0,
            "origin": "table", "table": table, "record_id": row_id,
        },
    }])
    return {"indexed": written > 0, "doc_id": doc_id, "domain": domain, "level": level}


def index_all() -> dict[str, Any]:
    """Index every row of every bridged table (startup, or after a schema change)."""
    totals: dict[str, Any] = {}
    for table in TABLES:
        try:
            with connect() as conn:
                rows = [dict(row) for row in conn.execute(f"SELECT * FROM {table}")]
        except Exception as exc:  # noqa: BLE001 - a missing table is not fatal
            totals[table] = {"indexed": 0, "error": f"{type(exc).__name__}: {exc}"}
            continue
        indexed = 0
        for row in rows:
            try:
                if index_record(table, row).get("indexed"):
                    indexed += 1
            except Exception as exc:  # noqa: BLE001
                logger.warning("bridge: could not index %s row %s: %s", table, row, exc)
        totals[table] = {"rows": len(rows), "indexed": indexed}
    return totals


def load_record(table: str, row_id: str) -> dict[str, Any] | None:
    if table not in TABLES:
        return None
    try:
        with connect() as conn:
            row = conn.execute(f"SELECT * FROM {table} WHERE id = ?", (row_id,)).fetchone()
    except Exception:  # noqa: BLE001
        return None
    return dict(row) if row else None


def hydrate(doc_id: str) -> dict[str, Any] | None:
    """Turn an index hit back into the row it describes, or into a document."""
    parsed = parse_record_doc_id(doc_id)
    if parsed:
        table, row_id = parsed
        row = load_record(table, row_id)
        if row is None:
            return None
        return {"kind": "record", "table": table, "record": row,
                "card": record_card(table, row)}
    if not doc_id:
        return None
    with connect() as conn:
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
    if row is None:
        return None
    data = dict(row)
    structured = json.loads(data["structured_data"] or "{}")
    record = {
        "id": data["id"], "filename": data["filename"], "doc_type": data["doc_type"],
        "department": data["department"],
        "classification_level": data["classification_level"],
        "confidence_score": data["confidence_score"],
        "structured_data": structured,
        "created_at": data["created_at"],
    }
    card_lines = ["Document record (documents)", f"Filename: {data['filename']}",
                  f"Type: {data['doc_type']}", f"Department: {data['department']}"]
    card_lines += [f"{key.replace('_', ' ').capitalize()}: {_value(value)}"
                   for key, value in structured.items() if _value(value)]
    return {"kind": "document", "table": "documents", "record": record,
            "card": "\n".join(card_lines)}


def search_records(
    query: str,
    *,
    domain: str | None = None,
    k: int = 5,
    max_classification_level: int | None = None,
) -> list[dict[str, Any]]:
    """Search the index and return each hit with the record it came from."""
    from rag.retriever import retrieve_from_index  # noqa: PLC0415

    hits = retrieve_from_index(query, domain=domain, k=k,
                               max_classification_level=max_classification_level)
    results: list[dict[str, Any]] = []
    for hit in hits:
        detail = hydrate(hit.get("doc_id") or "")
        if detail is None:
            continue
        results.append({
            "score": round(float(hit.get("score") or 0.0), 4),
            "origin": hit.get("origin"),
            "doc_id": hit.get("doc_id"),
            "source": hit.get("source"),
            "text": hit.get("text"),
            "record": detail["record"],
            "kind": detail["kind"],
            "table": detail["table"],
        })
    return results
