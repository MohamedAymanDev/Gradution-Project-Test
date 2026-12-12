"""Dashboard aggregates and the event timeline."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from backend.app.db import connect
from backend.app.models import DashboardSummary, EventOut
from backend.app.security import CurrentUser, get_current_user

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("/summary", response_model=DashboardSummary)
def summary(user: CurrentUser = Depends(get_current_user)) -> DashboardSummary:
    where, params = "", []
    if not user.is_admin:
        where = " WHERE classification_level <= ?"
        params = [user.clearance_level]
    with connect() as conn:
        documents = conn.execute(f"SELECT COUNT(*) FROM documents{where}", params).fetchone()[0]
        by_type = {
            row[0]: row[1]
            for row in conn.execute(
                f"SELECT doc_type, COUNT(*) FROM documents{where} GROUP BY doc_type", params
            )
        }
        by_department = {
            row[0]: row[1]
            for row in conn.execute(
                f"SELECT department, COUNT(*) FROM documents{where} GROUP BY department", params
            )
        }
        pending = conn.execute(
            "SELECT COUNT(*) FROM events WHERE status = 'requires_review'"
        ).fetchone()[0]
        events = conn.execute("SELECT COUNT(*) FROM events").fetchone()[0]
        queries = conn.execute("SELECT COUNT(*) FROM query_log").fetchone()[0]
    return DashboardSummary(documents=documents, pending_reviews=pending, events=events,
                            queries=queries, by_doc_type=by_type,
                            by_department=by_department)


@router.get("/events", response_model=list[EventOut])
def events(limit: int = 50, user: CurrentUser = Depends(get_current_user)) -> list[EventOut]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM events ORDER BY created_at DESC LIMIT ?", (min(limit, 200),)
        ).fetchall()
    return [
        EventOut(id=row["id"], kind=row["kind"], department=row["department"],
                 subject=row["subject"], amount=row["amount"], status=row["status"],
                 created_at=row["created_at"])
        for row in rows
    ]
