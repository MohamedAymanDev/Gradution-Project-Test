"""Email as an event source: the two flows his plan asks for.

An email arrives and the system has to do two different things with it:

* a <b>contract email</b> - the company already has a contract with that client, so
  the email is not a new request, it is an event on an existing commitment. It is
  matched to the contract reference, routed to the person who owns that contract,
  summarised, and written to the timeline.
* a <b>CV email</b> - a candidate sends a resume. It is extracted, screened against
  the open requisitions and their required skills, and only a candidate who covers
  what the company actually needs is surfaced; the rest are recorded as screened
  out instead of filling the HR inbox.

Both flows are deterministic on purpose. Classification, matching and scoring are
rules over extracted text, so every decision can be explained to the employee who
receives it, and nothing here needs a model key to run. The summary is extractive
(it quotes the facts it found), not a paraphrase invented by a model.
"""

from __future__ import annotations

import json
import logging
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.app.config import settings
from backend.app.db import connect, now
from backend.app.services import bridge

logger = logging.getLogger(__name__)

CONTRACT_REF_RE = re.compile(r"\bCT-\d{4}-\d{3}\b", re.IGNORECASE)
ISO_DATE_RE = re.compile(r"\b(20\d{2}-\d{2}-\d{2})\b")
DMY_DATE_RE = re.compile(r"\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b")
AMOUNT_RE = re.compile(r"(?:(USD|EGP|EUR|\$|€|£)\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)")

KIND_KEYWORDS: dict[str, tuple[str, ...]] = {
    "contract_update": ("contract", "agreement", "addendum", "delivery", "shipment",
                        "purchase order", "عقد", "اتفاقية"),
    "cv_application": ("cv", "resume", "curriculum vitae", "application", "applying",
                       "candidate", "سيرة ذاتية"),
    "invoice": ("invoice", "receipt", "bill", "payment", "فاتورة"),
    "hr_request": ("leave", "vacation", "holiday", "attendance", "overtime",
                   "أجازة", "اجازة"),
    "finance_request": ("reimburs", "expense", "budget", "approval", "مصروف"),
}

HR_OWNER = "hr@agentica.com"
FINANCE_OWNER = "finance@agentica.com"

DEFAULT_CV_THRESHOLD = 0.6


def _threshold() -> float:
    try:
        value = float(__import__("os").getenv("AGENTICA_CV_MATCH_THRESHOLD", "0.6"))
    except ValueError:
        return DEFAULT_CV_THRESHOLD
    return value if 0 < value <= 1 else DEFAULT_CV_THRESHOLD


def _stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _norm(text: str) -> str:
    return (text or "").lower()


def classify_email(subject: str, body: str, *, has_attachment: bool = False) -> dict[str, Any]:
    """Which flow this email belongs to, with the evidence for the decision."""
    text = _norm(f"{subject}\n{body}")
    scores: dict[str, int] = {}
    matched: dict[str, list[str]] = {}
    for kind, keywords in KIND_KEYWORDS.items():
        hits = [word for word in keywords if word in text]
        scores[kind] = len(hits)
        matched[kind] = hits
    # A contract reference in the text is the strongest signal there is: the
    # company's own identifier for a commitment.
    if CONTRACT_REF_RE.search(f"{subject}\n{body}"):
        scores["contract_update"] = scores.get("contract_update", 0) + 3
        matched.setdefault("contract_update", []).append("contract reference")
    if has_attachment and (scores.get("cv_application") or 0) > 0:
        scores["cv_application"] += 1

    best = max(scores, key=lambda kind: scores[kind])
    if scores[best] == 0:
        return {"kind": "other", "confidence": 0.0, "matched": []}
    total = sum(scores.values()) or 1
    confidence = round(min(0.95, 0.45 + 0.5 * (scores[best] / total) * min(1.0, scores[best] / 3)),
                       4)
    return {"kind": best, "confidence": confidence, "matched": matched[best]}


def extract_facts(text: str) -> dict[str, Any]:
    """The facts an employee needs from an email, without inventing any."""
    facts: dict[str, Any] = {}
    reference = CONTRACT_REF_RE.search(text or "")
    if reference:
        facts["contract_reference"] = reference.group(0).upper()
    date = ISO_DATE_RE.search(text or "")
    if date:
        facts["date"] = date.group(1)
    else:
        dmy = DMY_DATE_RE.search(text or "")
        if dmy:
            day, month, year = dmy.groups()
            facts["date"] = f"{year}-{int(month):02d}-{int(day):02d}"
    # Scan for money after removing dates, otherwise "2026-12-20" reads as 2026.
    scan = DMY_DATE_RE.sub(" ", ISO_DATE_RE.sub(" ", text or ""))
    for currency, number in AMOUNT_RE.findall(scan):
        # Without a currency or a separator, a bare number is a count, an order
        # number or a year, not money.
        if not currency and "," not in number and "." not in number:
            continue
        try:
            amount = float(number.replace(",", ""))
        except ValueError:
            continue
        if amount >= 100:
            facts["amount"] = amount
            facts["currency"] = {"$": "USD", "€": "EUR", "£": "GBP"}.get(
                currency, currency or "USD")
            break
    return facts


def summarise(subject: str, body: str, facts: dict[str, Any], contract: dict | None) -> str:
    """Two extractive sentences: what the email is, and the facts found in it."""
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n", body or "") if s.strip()]
    opening = sentences[0] if sentences else (subject or "").strip()
    opening = re.sub(r"\s+", " ", opening)[:220]
    parts = [opening] if opening else []
    if contract:
        parts.append(f"Matched to contract {contract['reference']} ({contract['client']}), "
                     f"owner {contract['owner_name']}.")
    if facts.get("date"):
        parts.append(f"Date mentioned: {facts['date']}.")
    if facts.get("amount"):
        parts.append(f"Amount mentioned: {facts['amount']:,.2f} {facts.get('currency', 'USD')}.")
    return " ".join(parts)


# ---------------------------------------------------------------------------
# Storage helpers
# ---------------------------------------------------------------------------
def _find_contract(reference: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM contracts WHERE UPPER(reference) = ?",
                           (reference.upper(),)).fetchone()
    return dict(row) if row else None


def _open_requisitions() -> list[dict[str, Any]]:
    with connect() as conn:
        rows = [dict(row) for row in
                conn.execute("SELECT * FROM requisitions WHERE status = 'open'")]
    for row in rows:
        row["required_skills"] = json.loads(row["required_skills"] or "[]")
    return rows


def _skill_key(skill: str) -> str:
    return re.sub(r"[^a-z0-9+#.]", "", (skill or "").lower())


def screen_candidate(cv: dict[str, Any], requisitions: list[dict[str, Any]]) -> dict[str, Any]:
    """Which open role this CV fits, how well, and what it is missing.

    Coverage is the share of the role's required skills the CV actually lists;
    a CV that covers less than the threshold is recorded as screened out rather
    than surfaced to HR.
    """
    skills = {_skill_key(skill) for skill in (cv.get("skills") or [])}
    best: dict[str, Any] = {"requisition": None, "score": 0.0, "missing": [],
                            "matched": [], "qualified": False}
    for requisition in requisitions:
        required = [(_skill_key(skill), skill) for skill in requisition["required_skills"]]
        if not required:
            continue
        matched = [name for key, name in required
                   if any(key in own or own in key for own in skills)]
        missing = [name for key, name in required if name not in matched]
        score = round(len(matched) / len(required), 4)
        if score > best["score"]:
            best = {"requisition": requisition, "score": score, "missing": missing,
                    "matched": matched, "qualified": False}
    best["qualified"] = bool(best["requisition"]) and best["score"] >= _threshold()
    return best


def _write_event(event: dict[str, Any]) -> dict[str, Any]:
    with connect() as conn:
        conn.execute(
            "INSERT INTO events (id, kind, department, subject, amount, status, payload, "
            " created_at, sender, summary, routed_to, confidence, classification_level, "
            " contract_id, candidate_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (event["id"], event["kind"], event["department"], event["subject"],
             event.get("amount"), event["status"], json.dumps(event.get("payload") or {}),
             event["created_at"], event.get("sender", ""), event.get("summary", ""),
             event.get("routed_to", ""), float(event.get("confidence") or 0.0),
             int(event.get("classification_level") or 1), event.get("contract_id"),
             event.get("candidate_id")),
        )
        row = conn.execute("SELECT * FROM events WHERE id = ?", (event["id"],)).fetchone()
    return dict(row)


# ---------------------------------------------------------------------------
# The flows
# ---------------------------------------------------------------------------
def ingest_email(
    *,
    sender: str,
    subject: str,
    body: str,
    attachment_paths: list[str] | None = None,
) -> dict[str, Any]:
    """Run one email through classification, routing, extraction and indexing."""
    attachments = _safe_attachments(attachment_paths or [])
    classification = classify_email(subject, body, has_attachment=bool(attachments))
    kind = classification["kind"]
    confidence = float(classification["confidence"])
    text = f"{subject}\n{body}"
    facts = extract_facts(text)

    event: dict[str, Any] = {
        "id": str(uuid.uuid4()),
        "kind": kind,
        "department": "company",
        "subject": (subject or "(no subject)")[:200],
        "sender": sender,
        "confidence": confidence,
        "created_at": now(),
        "payload": {"classification": classification, "facts": facts,
                    "attachments": [Path(path).name for path in attachments]},
    }

    if kind == "contract_update" and facts.get("contract_reference"):
        contract = _find_contract(facts["contract_reference"])
        if contract:
            event.update({
                "department": contract["department"],
                "classification_level": 2 if contract["department"] == "finance" else 1,
                "contract_id": contract["id"],
                "routed_to": f"{contract['owner_name']} <{contract['owner_email']}>",
                "summary": summarise(subject, body, facts, contract),
                "status": "routed",
            })
        else:
            event.update({
                "department": "finance",
                "classification_level": 2,
                "summary": summarise(subject, body, facts, None)
                           + f" No contract on file for {facts['contract_reference']}.",
                "routed_to": FINANCE_OWNER,
                "status": "requires_review",
            })
    elif kind == "cv_application":
        candidate, screening = _handle_cv(event, attachments, subject, body, facts)
        event["candidate_id"] = candidate["id"]
        event.update({
            "department": "hr",
            "classification_level": 2,
            "routed_to": HR_OWNER,
            "summary": (
                f"{candidate['name'] or 'Candidate'} applied"
                + (f" for {screening['requisition']['title']}" if screening["requisition"] else "")
                + f". Skill coverage {screening['score']:.0%}"
                + (f"; missing {', '.join(screening['missing'])}" if screening["missing"] else "")
                + ("." if screening["qualified"] else ". Screened out: below the hiring bar.")
            ),
            "status": "routed" if screening["qualified"] else "screened_out",
        })
        event["payload"]["screening"] = {
            "requisition_id": (screening["requisition"] or {}).get("id"),
            "title": (screening["requisition"] or {}).get("title"),
            "score": screening["score"],
            "missing": screening["missing"],
            "qualified": screening["qualified"],
        }
    elif kind == "invoice":
        event.update({
            "department": "finance",
            "classification_level": 2,
            "amount": facts.get("amount"),
            "routed_to": FINANCE_OWNER,
            "summary": summarise(subject, body, facts, None),
            "status": "requires_review" if (facts.get("amount") or 0) > 500 else "routed",
        })
    elif kind == "hr_request":
        event.update({"department": "hr", "classification_level": 2,
                      "routed_to": HR_OWNER,
                      "summary": summarise(subject, body, facts, None),
                      "status": "routed" if confidence >= 0.6 else "requires_review"})
    elif kind == "finance_request":
        event.update({"department": "finance", "classification_level": 2,
                      "routed_to": FINANCE_OWNER,
                      "summary": summarise(subject, body, facts, None),
                      "status": "routed" if confidence >= 0.6 else "requires_review"})
    else:
        event.update({
            "department": "company",
            "routed_to": "",
            "summary": summarise(subject, body, facts, None)
                       or "No routing rule matched this email.",
            "status": "requires_review",
        })

    row = _write_event(event)
    _index_event(row)
    if row.get("contract_id"):
        contract = bridge.load_record("contracts", row["contract_id"])
        if contract:
            bridge.index_record("contracts", contract)
    return {"event": row, "classification": classification, "facts": facts,
            "screening": event["payload"].get("screening")}


def _safe_attachments(paths: list[str]) -> list[str]:
    """Only files the app itself stored may be read (no path traversal)."""
    root = Path(settings.upload_dir).resolve()
    allowed: list[str] = []
    for raw in paths:
        candidate = Path(raw)
        resolved = (candidate if candidate.is_absolute() else root / candidate).resolve()
        try:
            resolved.relative_to(root)
        except ValueError:
            logger.warning("email flow ignored an attachment outside the upload dir: %s", raw)
            continue
        if resolved.exists() and resolved.is_file():
            allowed.append(str(resolved))
    return allowed


def _handle_cv(event: dict[str, Any], attachments: list[str], subject: str, body: str,
               facts: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """Extract the CV, screen it against the open roles, store the candidate."""
    from backend.app.adapters import run_docai  # noqa: PLC0415 - avoids a cycle

    cv_data: dict[str, Any] = {}
    cv_text = ""
    source_file = ""
    if attachments:
        source_file = Path(attachments[0]).name
        try:
            result = run_docai(attachments[0])
            structured = result.get("structured_data") or {}
            if isinstance(structured, dict):
                cv_data = structured
            cv_text = str(result.get("extracted_text") or "")
        except Exception as exc:  # noqa: BLE001
            logger.warning("CV extraction failed for %s: %s", attachments[0], exc)

    name = cv_data.get("name") or ""
    contact = cv_data.get("contact") or {}
    if not name:
        # Fall back to the sender line, never to an invented name.
        name = (event.get("sender") or "").split("@")[0].replace(".", " ").title()
    skills = cv_data.get("skills") or []
    if not skills:
        # The attachment's own text first: the email body rarely lists skills.
        skills = _skills_from_text(cv_text) or _skills_from_text(body)

    screening = screen_candidate({"skills": skills}, _open_requisitions())
    candidate = {
        "id": str(uuid.uuid4()),
        "name": name,
        "email": (contact.get("email") if isinstance(contact, dict) else "") or "",
        "phone": (contact.get("phone") if isinstance(contact, dict) else "") or "",
        "skills": skills,
        "requisition_id": (screening["requisition"] or {}).get("id"),
        "match_score": screening["score"],
        "qualified": 1 if screening["qualified"] else 0,
        "missing_skills": screening["missing"],
        "source_file": source_file,
        "email_event_id": event["id"],
        "created_at": now(),
    }
    with connect() as conn:
        conn.execute(
            "INSERT INTO candidates (id, name, email, phone, skills, requisition_id, "
            " match_score, qualified, missing_skills, source_file, email_event_id, created_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (candidate["id"], candidate["name"], candidate["email"], candidate["phone"],
             json.dumps(skills), candidate["requisition_id"], candidate["match_score"],
             candidate["qualified"], json.dumps(candidate["missing_skills"]),
             candidate["source_file"], candidate["email_event_id"], candidate["created_at"]),
        )
    bridge.index_record("candidates", candidate)
    return candidate, screening


def _skills_from_text(body: str) -> list[str]:
    """Last resort when a CV is pasted as text: match known skill names."""
    known = set()
    for requisition in _open_requisitions():
        known.update(requisition["required_skills"])
    text = _norm(body)
    return sorted({skill for skill in known if _norm(skill) in text})


def _index_event(row: dict[str, Any]) -> None:
    try:
        bridge.index_record("events", row)
    except Exception as exc:  # noqa: BLE001 - the event is stored either way
        logger.warning("could not index event %s: %s", row.get("id"), exc)


def list_events(limit: int = 50, status: str | None = None) -> list[dict[str, Any]]:
    query = "SELECT * FROM events"
    params: list[Any] = []
    if status:
        query += " WHERE status = ?"
        params.append(status)
    query += " ORDER BY created_at DESC LIMIT ?"
    params.append(max(1, min(limit, 200)))
    with connect() as conn:
        return [dict(row) for row in conn.execute(query, params)]


def get_event(event_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
        if row is None:
            return None
        event = dict(row)
        if event.get("candidate_id"):
            candidate = conn.execute("SELECT * FROM candidates WHERE id = ?",
                                     (event["candidate_id"],)).fetchone()
            event["candidate"] = dict(candidate) if candidate else None
        if event.get("contract_id"):
            contract = conn.execute("SELECT * FROM contracts WHERE id = ?",
                                    (event["contract_id"],)).fetchone()
            event["contract"] = dict(contract) if contract else None
    return event


def list_candidates(qualified_only: bool = True, limit: int = 100) -> list[dict[str, Any]]:
    query = "SELECT * FROM candidates"
    if qualified_only:
        query += " WHERE qualified = 1"
    query += " ORDER BY match_score DESC, created_at DESC LIMIT ?"
    with connect() as conn:
        rows = [dict(row) for row in conn.execute(query, (max(1, min(limit, 200)),))]
    for row in rows:
        row["skills"] = json.loads(row["skills"] or "[]")
        row["missing_skills"] = json.loads(row["missing_skills"] or "[]")
    return rows


def list_contracts(limit: int = 100) -> list[dict[str, Any]]:
    with connect() as conn:
        return [dict(row) for row in
                conn.execute("SELECT * FROM contracts ORDER BY reference LIMIT ?",
                             (max(1, min(limit, 200)),))]


def list_requisitions() -> list[dict[str, Any]]:
    with connect() as conn:
        rows = [dict(row) for row in conn.execute(
            "SELECT * FROM requisitions ORDER BY created_at")]
    for row in rows:
        row["required_skills"] = json.loads(row["required_skills"] or "[]")
    return rows
