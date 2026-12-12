"""Email flows: contract mail routed to its owner, CV mail screened for HR.

Both flows are rules over extracted text, so these tests can state the expected
routing, summary and screening outcome exactly.
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

_TMP = Path(tempfile.mkdtemp(prefix="agentica-email-"))
_ENV = {
    "AGENTICA_DB_PATH": str(_TMP / "agentica.db"),
    "AGENTICA_UPLOAD_DIR": str(_TMP / "uploads"),
    "AGENTICA_DOCS_INDEX_DIR": str(_TMP / "documents_index"),
    "AGENTICA_INDEX_PATH": str(_TMP / "index"),
    "VECTOR_BACKEND": "local",
    "EMBEDDING_BACKEND": "hashing",
    "RETRIEVAL_BACKEND": "lexical",
    "RAG_SCORE_THRESHOLD": "0.05",
    "AGENTICA_SECRET_KEY": "test-secret",
}
os.environ.update(_ENV)

from fastapi.testclient import TestClient  # noqa: E402

from rag.index import reset_index  # noqa: E402

CONTRACT_MAIL = {
    "sender": "hala.mansour@nile-logistics.example",
    "subject": "Delivery update for contract CT-2026-114",
    "body": "Hello, the shipment for purchase order 4471 arrives on 2026-12-20. "
            "Please confirm the dock slot. Total value on this delivery is 12,400 USD.",
}

QUALIFIED_CV = """AMR HASSAN
Backend Developer
amr.hassan@example.com | +20 100 111 2233

Skills: Python, FastAPI, SQL, Docker, REST APIs, Git.
Experience: 2 years building REST services with FastAPI and PostgreSQL.
"""

WEAK_CV = """MONA SALEM
Office Assistant
mona.salem@example.com

Skills: Excel, filing, reception.
Experience: 3 years of front-desk work.
"""


@pytest.fixture(scope="module")
def client() -> TestClient:
    from backend.app.config import settings  # noqa: PLC0415
    from backend.app.main import create_app  # noqa: PLC0415

    env_keys = ("AGENTICA_DB_PATH", "AGENTICA_UPLOAD_DIR", "AGENTICA_DOCS_INDEX_DIR",
                "AGENTICA_INDEX_PATH", "VECTOR_BACKEND", "EMBEDDING_BACKEND",
                "RETRIEVAL_BACKEND", "RAG_SCORE_THRESHOLD")
    env_originals = {key: os.environ.get(key) for key in env_keys}
    os.environ.update({key: value for key, value in _ENV.items() if key in env_keys})

    fields = ("db_path", "upload_dir", "documents_index_dir", "index_path")
    originals = {name: getattr(settings, name) for name in fields}
    settings.db_path = os.environ["AGENTICA_DB_PATH"]
    settings.upload_dir = os.environ["AGENTICA_UPLOAD_DIR"]
    settings.documents_index_dir = os.environ["AGENTICA_DOCS_INDEX_DIR"]
    settings.index_path = os.environ["AGENTICA_INDEX_PATH"]
    reset_index()
    application = create_app(seed=True)
    with TestClient(application) as test_client:
        yield test_client
    reset_index()
    for name, value in originals.items():
        setattr(settings, name, value)
    for key, value in env_originals.items():
        if value is None:
            os.environ.pop(key, None)
        else:
            os.environ[key] = value


def _headers(client: TestClient, email: str = "hr@agentica.com",
             password: str = "Hr12345!") -> dict[str, str]:
    response = client.post("/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _store_attachment(name: str, text: str) -> str:
    folder = Path(os.environ["AGENTICA_UPLOAD_DIR"])
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    path.write_text(text, encoding="utf-8")
    return str(path)


def test_contract_email_is_matched_routed_and_summarised(client: TestClient) -> None:
    headers = _headers(client)
    response = client.post("/emails/ingest", headers=headers, json=CONTRACT_MAIL)
    assert response.status_code == 201, response.text
    body = response.json()

    event = body["event"]
    assert body["classification"]["kind"] == "contract_update"
    assert event["contract_id"], event
    assert "Hala Mansour" in event["routed_to"]
    assert "hala.mansour@agentica.com" in event["routed_to"]
    assert event["department"] == "finance"
    assert event["status"] == "routed"
    # The summary quotes the facts that were in the email, it does not invent them.
    assert "CT-2026-114" in event["summary"]
    assert "Nile Logistics LLC" in event["summary"]
    assert body["facts"]["contract_reference"] == "CT-2026-114"
    assert body["facts"]["date"] == "2026-12-20"
    assert body["facts"]["amount"] == 12400.0


def test_contract_email_for_an_unknown_reference_goes_to_review(client: TestClient) -> None:
    headers = _headers(client)
    payload = dict(CONTRACT_MAIL, subject="Delivery update CT-2099-777",
                   body="Please see the attached delivery note for contract CT-2099-777.")
    body = client.post("/emails/ingest", headers=headers, json=payload).json()
    assert body["event"]["status"] == "requires_review"
    assert body["event"]["contract_id"] is None
    assert "no contract on file" in body["event"]["summary"].lower()


def test_qualified_cv_is_surfaced_with_its_evidence(client: TestClient) -> None:
    headers = _headers(client)
    attachment = _store_attachment("cv_amr_hassan.txt", QUALIFIED_CV)
    body = client.post("/emails/ingest", headers=headers, json={
        "sender": "amr.hassan@example.com",
        "subject": "Application: Junior Backend Engineer",
        "body": "Please find my CV attached. I am applying for the backend role.",
        "attachment_paths": [attachment],
    }).json()

    event = body["event"]
    assert body["classification"]["kind"] == "cv_application"
    assert event["status"] == "routed"
    assert event["routed_to"] == "hr@agentica.com"
    screening = body["screening"]
    assert screening["qualified"] is True
    assert screening["title"] == "Junior Backend Engineer"
    assert screening["score"] >= 0.6

    candidates = client.get("/candidates", headers=headers).json()
    match = [row for row in candidates if row["id"] == event["candidate_id"]]
    assert match, candidates
    assert match[0]["qualified"] is True
    assert match[0]["requisition_id"] == screening["requisition_id"]


def test_weak_cv_is_screened_out_and_not_surfaced(client: TestClient) -> None:
    headers = _headers(client)
    attachment = _store_attachment("cv_mona_salem.txt", WEAK_CV)
    body = client.post("/emails/ingest", headers=headers, json={
        "sender": "mona.salem@example.com",
        "subject": "CV for the open role",
        "body": "Attached is my CV.",
        "attachment_paths": [attachment],
    }).json()

    event = body["event"]
    assert event["status"] == "screened_out"
    assert body["screening"]["qualified"] is False

    surfaced = client.get("/candidates", headers=headers).json()
    assert event["candidate_id"] not in {row["id"] for row in surfaced}
    everything = client.get("/candidates?qualified=false", headers=headers).json()
    assert event["candidate_id"] in {row["id"] for row in everything}


def test_attachment_outside_the_upload_folder_is_ignored(client: TestClient) -> None:
    headers = _headers(client)
    body = client.post("/emails/ingest", headers=headers, json={
        "sender": "someone@example.com",
        "subject": "CV attached",
        "body": "My CV is attached, skills: Python, SQL, Docker.",
        "attachment_paths": ["../../etc/passwd"],
    }).json()
    # The flow still records the email; it just never reads the outside file.
    assert body["event"]["id"]
    assert body["event"]["payload"]["attachments"] == []


def test_the_bridge_returns_the_record_behind_a_search_hit(client: TestClient) -> None:
    headers = _headers(client, "finance@agentica.com", "Finance123!")
    client.post("/emails/ingest", headers=headers, json=CONTRACT_MAIL)

    found = client.get("/records/search", headers=headers,
                       params={"q": "contract CT-2026-114 delivery owner", "k": 5})
    assert found.status_code == 200, found.text
    results = found.json()["results"]
    assert results, found.text
    contract_hits = [hit for hit in results
                     if hit["kind"] == "record" and hit["table"] == "contracts"]
    assert contract_hits, [hit["table"] for hit in results]
    record = contract_hits[0]["record"]
    assert record["reference"] == "CT-2026-114"
    assert record["owner_name"] == "Hala Mansour"

    # The same bridge hydrates a document upload, not only table rows.
    upload = client.post("/documents/upload", headers=headers,
                         files={"file": ("terms.txt", b"Vendor terms: net 45 days.",
                                         "text/plain")})
    document_id = upload.json()["document"]["id"]
    document_hits = client.get("/records/search", headers=headers,
                               params={"q": "vendor terms net 45 days", "k": 10}).json()
    assert any(hit["doc_id"] == document_id and hit["kind"] == "document"
               for hit in document_hits["results"])
