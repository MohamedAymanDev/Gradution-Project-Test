"""Search across every store at once, and get the record back.

This is the bridge in use: one query goes to the vector index, and each hit is
joined back to the row it came from (a document, a contract, a requisition, a
candidate, an email event). What the caller gets is the record, not a fragment of
its text, so a screen can show the employee the thing itself.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from backend.app.models import RecordSearchOut
from backend.app.security import CurrentUser, get_current_user
from backend.app.services import bridge

router = APIRouter(prefix="/records", tags=["records"])


@router.get("/search", response_model=RecordSearchOut)
def search(q: str = Query(min_length=2), k: int = 5, domain: str | None = None,
           user: CurrentUser = Depends(get_current_user)) -> RecordSearchOut:
    results = bridge.search_records(
        q, domain=domain, k=max(1, min(k, 20)),
        max_classification_level=user.clearance_level,
    )
    return RecordSearchOut(query=q, count=len(results), results=results)
