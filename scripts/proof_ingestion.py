"""End-to-end proof for the ingestion pipeline (upload -> index -> retrieval).

Runs the real server on a temporary database and prints what each step returned,
so the report can quote actual output instead of a claim:

    python -m scripts.proof_ingestion            # vector backend: qdrant (local mode)
    VECTOR_BACKEND=local python -m scripts.proof_ingestion

No model key is needed: ``RETRIEVAL_BACKEND=lexical`` answers through the
offline reader, and the vector path is checked directly through
``rag.retriever.retrieve_from_index``.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

TMP = Path(tempfile.mkdtemp(prefix="agentica-proof-"))
PORT = int(os.getenv("PROOF_PORT", "8137"))
BASE = f"http://127.0.0.1:{PORT}"

ENV = {
    "AGENTICA_DB_PATH": str(TMP / "agentica.db"),
    "AGENTICA_UPLOAD_DIR": str(TMP / "uploads"),
    "AGENTICA_DOCS_INDEX_DIR": str(TMP / "documents_index"),
    "AGENTICA_QDRANT_PATH": str(TMP / "qdrant"),
    "AGENTICA_INDEX_PATH": str(TMP / "local_index"),
    "EMBEDDING_BACKEND": "hashing",
    "RETRIEVAL_BACKEND": "lexical",
    "RAG_SCORE_THRESHOLD": "0.05",
}
# The parent process reads the same index as the server it starts, so the vector
# check at the end looks at the data the uploads just wrote.
os.environ.update({key: value for key, value in ENV.items() if key != "AGENTICA_DB_PATH"})
ENV = {**os.environ, **ENV}

DELIVERY = """DELIVERY AGREEMENT - ADDENDUM 4

Vendor: Nile Logistics LLC
Contract reference: CT-2026-114
Signed: 2026-03-04
Account manager: Hala Mansour (hala.mansour@nile-logistics.example)

Section 3. Delivery windows
The vendor delivers every shipment within four business days of the purchase
order date. Late deliveries carry a penalty of two percent of the order value
per day, capped at fifteen percent.

Section 4. Packaging
All pallets must be wrapped and labelled with the purchase order number.
"""

INVOICE = """INVOICE

Invoice number: INV-2026-0912
Seller: Delta Office Supplies
Bill to: Agentica Ltd
Date of issue: 2026-05-11
Subtotal: 1,200.00 USD
Tax: 168.00 USD
Total amount due: 1,368.00 USD
Payment terms: net 30 days
"""


def _wait_for_server(client: httpx.Client) -> None:
    for _ in range(80):
        try:
            if client.get(f"{BASE}/health").status_code == 200:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.25)
    raise RuntimeError("server did not start")


def _upload(client: httpx.Client, headers: dict, name: str, text: str) -> dict:
    response = client.post(
        f"{BASE}/documents/upload", headers=headers,
        files={"file": (name, text.encode("utf-8"), "text/plain")},
    )
    response.raise_for_status()
    return response.json()


def main() -> int:
    server = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "backend.app.main:app",
         "--host", "127.0.0.1", "--port", str(PORT), "--log-level", "warning"],
        cwd=str(ROOT), env=ENV,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )
    try:
        with httpx.Client(timeout=60) as client:
            _wait_for_server(client)

            login = client.post(f"{BASE}/auth/login",
                                json={"email": "finance@agentica.com",
                                      "password": "Finance123!"})
            login.raise_for_status()
            headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

            stats = client.get(f"{BASE}/documents/index/stats", headers=headers).json()
            print("1. index before any upload:", json.dumps(stats))

            contract = _upload(client, headers, "delivery_agreement.txt", DELIVERY)
            print("2. upload contract ->",
                  json.dumps({k: contract[k] for k in
                              ("chunk_count", "indexed", "index_backend", "embedder")}))
            invoice = _upload(client, headers, "invoice_INV-2026-0912.txt", INVOICE)
            print("3. upload invoice  ->",
                  json.dumps({k: invoice[k] for k in
                              ("chunk_count", "indexed", "index_backend", "embedder")}))

            stats = client.get(f"{BASE}/documents/index/stats", headers=headers).json()
            print("4. index after uploads:", json.dumps(stats))

            detail = client.get(f"{BASE}/documents/{contract['document']['id']}",
                                headers=headers).json()
            print("5. document detail: chunks =", len(detail["chunks"]),
                  "| first chunk:", json.dumps(detail["chunks"][0]["text"][:160]))

            for question in ("How many business days does the vendor have to deliver?",
                             "What is the total amount due on invoice INV-2026-0912?"):
                answer = client.post(f"{BASE}/query", headers=headers,
                                     json={"question": question}).json()
                print(f"6. Q: {question}")
                print(f"   status={answer['status']} confidence={answer['confidence']}")
                print(f"   answer: {answer['answer'][:220]}")
                print("   sources:",
                      json.dumps([{"source": s.get("source"), "doc_id": s.get("doc_id"),
                                   "origin": s.get("origin")}
                                  for s in answer["sources"]][:3]))

    finally:
        server.terminate()
        try:
            output = server.communicate(timeout=10)[0]
        except subprocess.TimeoutExpired:
            server.kill()
            output = ""
        if output.strip():
            print("--- server log ---")
            print(output[-2000:])

    # The vector path itself, with the permission filter. It runs after the server
    # stopped because an embedded Qdrant store allows one process at a time.
    from rag.index import close_index, get_index
    from rag.retriever import retrieve_from_index

    for level in (1, 2):
        hits = retrieve_from_index("delivery penalty per day", domain="finance",
                                   max_classification_level=level, k=3)
        print(f"7. vector search at clearance {level}:",
              json.dumps([{"score": round(hit["score"], 3),
                           "source": hit.get("source"),
                           "origin": hit.get("origin")} for hit in hits]))
    print("8. index stats:", json.dumps(get_index().stats()))
    close_index()
    print("proof finished")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
