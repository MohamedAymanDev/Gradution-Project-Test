"""Email flows: contract mail routed to its owner, CV mail screened for HR."""

from __future__ import annotations

import json

from fastapi import APIRouter, Depends

from backend.app.errors import ApiError
from backend.app.models import (
    CandidateOut,
    ContractOut,
    EmailEventOut,
    EmailIngestRequest,
    EmailIngestResponse,
    RequisitionOut,
)
from backend.app.security import CurrentUser, get_current_user, require_staff
from backend.app.services import email_flow

router = APIRouter(tags=["email"])


def _event_out(row: dict) -> EmailEventOut:
    payload = row.get("payload") or "{}"
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except json.JSONDecodeError:
            payload = {}
    return EmailEventOut(
        id=row["id"], kind=row["kind"], department=row["department"],
        subject=row["subject"], sender=row.get("sender", ""),
        summary=row.get("summary", ""), routed_to=row.get("routed_to", ""),
        status=row["status"], confidence=float(row.get("confidence") or 0.0),
        classification_level=int(row.get("classification_level") or 1),
        amount=row.get("amount"), contract_id=row.get("contract_id"),
        candidate_id=row.get("candidate_id"), created_at=row["created_at"],
        payload=payload,
        candidate=row.get("candidate"), contract=row.get("contract"),
    )


@router.post("/emails/ingest", response_model=EmailIngestResponse, status_code=201)
def ingest_email(body: EmailIngestRequest,
                 user: CurrentUser = Depends(require_staff)) -> EmailIngestResponse:
    """Classify one incoming email, route it, extract what it says and store it.

    ``attachment_paths`` are files already inside the app's upload folder (the
    same place ``POST /documents/upload`` writes), so a CV can be sent through the
    normal upload endpoint and then referenced here.
    """
    result = email_flow.ingest_email(
        sender=body.sender, subject=body.subject, body=body.body,
        attachment_paths=body.attachment_paths,
    )
    return EmailIngestResponse(
        event=_event_out(result["event"]),
        classification=result["classification"],
        facts=result["facts"],
        screening=result.get("screening") or None,
    )


@router.get("/emails", response_model=list[EmailEventOut])
def list_emails(status: str | None = None, limit: int = 50,
                user: CurrentUser = Depends(get_current_user)) -> list[EmailEventOut]:
    rows = email_flow.list_events(limit=limit, status=status)
    if not user.is_admin:
        rows = [row for row in rows
                if int(row.get("classification_level") or 1) <= user.clearance_level]
    return [_event_out(row) for row in rows]


@router.get("/emails/{event_id}", response_model=EmailEventOut)
def get_email(event_id: str,
              user: CurrentUser = Depends(get_current_user)) -> EmailEventOut:
    row = email_flow.get_event(event_id)
    if row is None:
        raise ApiError(404, "ERR_EVENT_NOT_FOUND", f"No email event with id {event_id}")
    if not user.is_admin and int(row.get("classification_level") or 1) > user.clearance_level:
        raise ApiError(403, "ERR_FORBIDDEN", "This email is above your clearance level")
    return _event_out(row)


@router.get("/candidates", response_model=list[CandidateOut])
def list_candidates(qualified: bool = True, limit: int = 100,
                    user: CurrentUser = Depends(require_staff)) -> list[CandidateOut]:
    """Only candidates who cover the role's required skills are listed by default."""
    return [CandidateOut(**row) for row in
            email_flow.list_candidates(qualified_only=qualified, limit=limit)]


@router.get("/contracts", response_model=list[ContractOut])
def list_contracts(limit: int = 100,
                   user: CurrentUser = Depends(get_current_user)) -> list[ContractOut]:
    return [ContractOut(**row) for row in email_flow.list_contracts(limit=limit)]


@router.get("/requisitions", response_model=list[RequisitionOut])
def list_requisitions(user: CurrentUser = Depends(get_current_user)) -> list[RequisitionOut]:
    return [RequisitionOut(**row) for row in email_flow.list_requisitions()]
