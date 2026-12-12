"""The chat / query endpoint: supervisor in front, RAG behind it."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends

from backend.app.adapters import run_supervisor
from backend.app.db import connect, now
from backend.app.errors import ApiError
from backend.app.models import QueryRequest, QueryResponse
from backend.app.security import CurrentUser, get_current_user
from backend.app.services import bridge

router = APIRouter(tags=["query"])

VALID_DOMAINS = ("company", "finance", "hr")


@router.post("/query", response_model=QueryResponse)
def query(body: QueryRequest, user: CurrentUser = Depends(get_current_user)) -> QueryResponse:
    domain = body.domain or (None if user.is_admin else user.department)
    if domain is not None and domain not in VALID_DOMAINS:
        raise ApiError(400, "ERR_UNSUPPORTED_DOMAIN",
                       f"Domain '{domain}' is not supported",
                       ", ".join(VALID_DOMAINS))

    clearance = user.clearance_level

    result = run_supervisor(body.question, department=user.department,
                            clearance=clearance, domain=domain)
    # A hit is only useful if the answer can show what it came from: join each
    # source back to its row (document, contract, candidate, event).
    result["sources"] = _with_records(result.get("sources") or [])
    with connect() as conn:
        conn.execute(
            "INSERT INTO query_log (id, user_id, question, status, confidence, created_at) "
            "VALUES (?,?,?,?,?,?)",
            (str(uuid.uuid4()), user.id, body.question, result["status"],
             float(result.get("confidence") or 0.0), now()),
        )
    return QueryResponse(**{**result, "task_id": str(result.get("task_id") or uuid.uuid4())})


def _with_records(sources: list[dict]) -> list[dict]:
    enriched: list[dict] = []
    for source in sources:
        item = dict(source)
        detail = bridge.hydrate(str(source.get("doc_id") or ""))
        if detail is not None:
            item["record"] = detail["record"]
            item["record_kind"] = detail["kind"]
            item["record_table"] = detail["table"]
        enriched.append(item)
    return enriched
