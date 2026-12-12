"""Upload -> SQL -> chunks -> vectors -> retrieval, end to end.

This is the regression test for the gap the week-1 build had: a document uploaded
through ``POST /documents/upload`` was stored and displayed, but never chunked or
embedded, so asking about it returned nothing.

Everything runs on the local index backend with the hashing embedder, so the test
needs no Qdrant server, no BGE-M3 download and no model key.
"""

from __future__ import annotations

import os
import sys
import tempfile
import uuid
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

_TMP = Path(tempfile.mkdtemp(prefix="agentica-ingest-"))
_TMP_ENV = {
    "AGENTICA_DB_PATH": str(_TMP / "agentica.db"),
    "AGENTICA_UPLOAD_DIR": str(_TMP / "uploads"),
    "AGENTICA_DOCS_INDEX_DIR": str(_TMP / "documents_index"),
    "AGENTICA_INDEX_PATH": str(_TMP / "index"),
    "VECTOR_BACKEND": "local",
    "EMBEDDING_BACKEND": "hashing",
    "RETRIEVAL_BACKEND": "lexical",      # deterministic: no model key in CI
    "RAG_SCORE_THRESHOLD": "0.05",       # the hashing embedder scores lower
    "AGENTICA_SECRET_KEY": "test-secret",
}
os.environ.update(_TMP_ENV)

from fastapi.testclient import TestClient  # noqa: E402

from backend.app.db import connect, hash_password, now  # noqa: E402
from rag.index import get_index, reset_index  # noqa: E402

CONTRACT_TEXT = """DELIVERY AGREEMENT - ADDENDUM 4

Vendor: Nile Logistics LLC
Contract reference: CT-2026-114
Signed: 2026-03-04

Section 3. Delivery windows
The vendor delivers every shipment within four business days of the purchase
order date. Late deliveries carry a penalty of two percent of the order value
per day, capped at fifteen percent.

Section 4. Packaging
All pallets must be wrapped and labelled with the purchase order number.
"""


@pytest.fixture(scope="module")
def client() -> TestClient:
    """A fresh app on this module's own database, upload folder and index.

    ``settings`` is a process-wide object built at first import, and another test
    package may already have imported it, so the fields are pointed at this
    module's temp folder explicitly and restored afterwards.
    """
    from backend.app.config import settings  # noqa: PLC0415
    from backend.app.main import create_app  # noqa: PLC0415

    # Another test module may set the same environment variables when it is
    # imported (pytest imports every module before running any test), so this
    # fixture owns them for its own run and puts them back afterwards.
    env_originals = {key: os.environ.get(key) for key in _TMP_ENV}
    os.environ.update(_TMP_ENV)

    fields = ("db_path", "upload_dir", "documents_index_dir", "index_path")
    originals = {name: getattr(settings, name) for name in fields}
    for name, value in (("db_path", _TMP_ENV["AGENTICA_DB_PATH"]),
                        ("upload_dir", _TMP_ENV["AGENTICA_UPLOAD_DIR"]),
                        ("documents_index_dir", _TMP_ENV["AGENTICA_DOCS_INDEX_DIR"]),
                        ("index_path", _TMP_ENV["AGENTICA_INDEX_PATH"])):
        setattr(settings, name, value)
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


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    response = client.post("/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _upload(client: TestClient, headers: dict[str, str], name: str, text: str) -> dict:
    response = client.post(
        "/documents/upload",
        headers=headers,
        files={"file": (name, text.encode("utf-8"), "text/plain")},
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_upload_is_indexed_immediately(client: TestClient) -> None:
    headers = _login(client, "finance@agentica.com", "Finance123!")
    payload = _upload(client, headers, "delivery_agreement.txt", CONTRACT_TEXT)

    assert payload["indexed"] is True, payload
    assert payload["chunk_count"] >= 1, payload
    assert payload["index_backend"] == "local"
    assert payload["embedder"] == "hashing"
    assert payload["index_error"] == ""
    assert payload["document"]["domain"] == "finance"

    document_id = payload["document"]["id"]
    detail = client.get(f"/documents/{document_id}", headers=headers)
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["chunk_count"] == payload["chunk_count"]
    assert len(body["chunks"]) == payload["chunk_count"]
    assert "four business days" in " ".join(chunk["text"] for chunk in body["chunks"])

    stats = client.get("/documents/index/stats", headers=headers)
    assert stats.status_code == 200
    assert stats.json()["chunks"] >= 1


def test_uploaded_document_is_retrievable(client: TestClient) -> None:
    headers = _login(client, "finance@agentica.com", "Finance123!")
    uploaded = _upload(client, headers, "delivery_agreement_2.txt", CONTRACT_TEXT)

    answer = client.post(
        "/query",
        headers=headers,
        json={"question": "How many business days does the vendor have to deliver?"},
    )
    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert body["status"] == "success", body
    sources = body["sources"]
    assert sources, body
    assert any(source.get("doc_id") == uploaded["document"]["id"] for source in sources), sources


def test_upload_is_visible_in_the_offline_reader(client: TestClient) -> None:
    """The lexical path (no model key) reads the mirror file the upload wrote."""
    from agents.rag_agent import lexical_retrieve, load_uploaded_documents

    headers = _login(client, "finance@agentica.com", "Finance123!")
    uploaded = _upload(client, headers, "delivery_agreement_3.txt", CONTRACT_TEXT)

    documents = load_uploaded_documents()
    assert any(doc["doc_id"] == uploaded["document"]["id"] for doc in documents)

    hits = lexical_retrieve("delivery penalty per day", domain="finance",
                            max_classification_level=2, k=5)
    assert hits
    # Every upload of the same text scores the same; the point is that this
    # document is in the corpus the reader searches, not that it ranks first.
    assert any(hit["doc_id"] == uploaded["document"]["id"] for hit in hits)


def test_reindex_rebuilds_the_chunks(client: TestClient) -> None:
    headers = _login(client, "finance@agentica.com", "Finance123!")
    uploaded = _upload(client, headers, "delivery_agreement_4.txt", CONTRACT_TEXT)
    document_id = uploaded["document"]["id"]

    get_index().delete_document(document_id)
    assert get_index().chunks_for_document(document_id) == []

    response = client.post(f"/documents/{document_id}/reindex", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["indexed"] is True
    assert len(get_index().chunks_for_document(document_id)) == uploaded["chunk_count"]


def test_clearance_filters_the_index_and_the_detail_route(client: TestClient) -> None:
    hr_headers = _login(client, "hr@agentica.com", "Hr12345!")
    hr_document = _upload(client, hr_headers, "salary_bands.txt",
                          "Salary bands 2026. Grade 4 engineers earn above the cap.")

    # A clearance-1 employee in the company department.
    email = f"viewer-{uuid.uuid4().hex[:8]}@agentica.com"
    with connect() as conn:
        conn.execute(
            "INSERT INTO users (id, email, password_hash, full_name, role, department,"
            " clearance_level, created_at) VALUES (?,?,?,?,?,?,?,?)",
            (str(uuid.uuid4()), email, hash_password("Viewer123!"), "Company Viewer",
             "employee", "company", 1, now()),
        )
    viewer = _login(client, email, "Viewer123!")

    detail = client.get(f"/documents/{hr_document['document']['id']}", headers=viewer)
    assert detail.status_code == 403, detail.text

    listing = client.get("/documents", headers=viewer)
    assert listing.status_code == 200
    ids = {item["id"] for item in listing.json()}
    assert hr_document["document"]["id"] not in ids

    from rag.retriever import retrieve_from_index

    allowed = retrieve_from_index("salary bands engineers", domain="hr",
                                  max_classification_level=1, k=5)
    assert all(hit.get("doc_id") != hr_document["document"]["id"] for hit in allowed)
    visible = retrieve_from_index("salary bands engineers", domain="hr",
                                  max_classification_level=2, k=5)
    assert any(hit.get("doc_id") == hr_document["document"]["id"] for hit in visible)


def test_a_blank_upload_still_succeeds() -> None:
    """An empty file must not fail the request: the row is stored and the response
    says what the ingestion step did with it."""
    from backend.app.main import create_app  # noqa: PLC0415

    client = TestClient(create_app(seed=True))
    headers = _login(client, "finance@agentica.com", "Finance123!")
    payload = _upload(client, headers, "blank.txt", "   \n  ")
    assert payload["document"]["id"]
    assert payload["indexed"] is True or payload["index_error"]
    assert payload["chunk_count"] >= 0
    reset_index()  # leaves no open handle on the temp index for the next module
