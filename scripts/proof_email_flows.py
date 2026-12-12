"""End-to-end proof for the email flows and the SQL <-> vector bridge.

Starts the real server on a temporary database and prints what each step returned:

    python -m scripts.proof_email_flows

Four things are shown, in the order an employee would meet them:
  1. a contract email is matched to the contract on file, routed to its owner and
     summarised from the facts it actually contains;
  2. the event lands on the timeline and the dashboard counts it;
  3. a qualified CV is screened against the open roles and surfaced;
  4. a weak CV is recorded as screened out and never reaches the HR shortlist;
  5. a record search returns the contract itself, joined back from the index.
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

TMP = Path(tempfile.mkdtemp(prefix="agentica-email-proof-"))
PORT = int(os.getenv("PROOF_PORT", "8138"))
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
os.environ.update({key: value for key, value in ENV.items()
                   if key != "AGENTICA_DB_PATH"})
ENV = {**os.environ, **ENV}

CONTRACT_MAIL = {
    "sender": "hala.mansour@nile-logistics.example",
    "subject": "Delivery update for contract CT-2026-114",
    "body": ("Hello, the shipment for purchase order 4471 arrives on 2026-12-20. "
             "Please confirm the dock slot. Total value on this delivery is 12,400 USD."),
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


def _wait(client: httpx.Client) -> None:
    for _ in range(80):
        try:
            if client.get(f"{BASE}/health").status_code == 200:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.25)
    raise RuntimeError("server did not start")


def main() -> int:
    uploads = Path(ENV["AGENTICA_UPLOAD_DIR"])
    uploads.mkdir(parents=True, exist_ok=True)
    (uploads / "cv_amr_hassan.txt").write_text(QUALIFIED_CV, encoding="utf-8")
    (uploads / "cv_mona_salem.txt").write_text(WEAK_CV, encoding="utf-8")

    server = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "backend.app.main:app",
         "--host", "127.0.0.1", "--port", str(PORT), "--log-level", "warning"],
        cwd=str(ROOT), env=ENV, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )
    try:
        with httpx.Client(timeout=60) as client:
            _wait(client)
            login = client.post(f"{BASE}/auth/login",
                                json={"email": "hr@agentica.com", "password": "Hr12345!"})
            login.raise_for_status()
            headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

            print("1. contract email")
            result = client.post(f"{BASE}/emails/ingest", headers=headers,
                                 json=CONTRACT_MAIL).json()
            event = result["event"]
            print("   kind:", result["classification"]["kind"],
                  "| confidence:", event["confidence"])
            print("   routed to:", event["routed_to"], "| status:", event["status"])
            print("   summary:", event["summary"])
            print("   facts:", json.dumps(result["facts"]))

            print("2. timeline and dashboard")
            events = client.get(f"{BASE}/emails", headers=headers).json()
            print("   events on the timeline:", len(events),
                  "| kinds:", sorted({item["kind"] for item in events}))
            summary = client.get(f"{BASE}/dashboard/summary", headers=headers).json()
            print("   dashboard:", json.dumps({k: summary[k] for k in
                                               ("events", "pending_reviews", "documents")}))

            print("3. qualified CV")
            cv = client.post(f"{BASE}/emails/ingest", headers=headers, json={
                "sender": "amr.hassan@example.com",
                "subject": "Application: Junior Backend Engineer",
                "body": "Please find my CV attached.",
                "attachment_paths": [str(uploads / "cv_amr_hassan.txt")],
            }).json()
            print("   status:", cv["event"]["status"], "|", cv["event"]["summary"])
            print("   screening:", json.dumps(cv["screening"]))

            print("4. weak CV")
            weak = client.post(f"{BASE}/emails/ingest", headers=headers, json={
                "sender": "mona.salem@example.com",
                "subject": "CV for the open role",
                "body": "Attached is my CV.",
                "attachment_paths": [str(uploads / "cv_mona_salem.txt")],
            }).json()
            print("   status:", weak["event"]["status"], "|", weak["event"]["summary"])
            surfaced = client.get(f"{BASE}/candidates", headers=headers).json()
            everything = client.get(f"{BASE}/candidates?qualified=false",
                                    headers=headers).json()
            print("   shortlist:", [(row["name"], row["match_score"]) for row in surfaced])
            print("   recorded (incl. screened out):",
                  [(row["name"], row["match_score"], bool(row["qualified"]))
                   for row in everything])

            print("5. record search (index hit joined back to the row)")
            found = client.get(f"{BASE}/records/search", headers=headers,
                               params={"q": "contract CT-2026-114 delivery owner",
                                       "k": 5}).json()
            for hit in found["results"][:3]:
                record = hit["record"]
                label = record.get("reference") or record.get("name") or record.get("subject")
                print(f"   {hit['score']:.3f}  {hit['kind']}/{hit['table']}  {label}")
        print("proof finished")
        return 0
    finally:
        server.terminate()
        try:
            output = server.communicate(timeout=10)[0]
        except subprocess.TimeoutExpired:
            server.kill()
            output = ""
        if output.strip():
            print("--- server log ---")
            print(output[-1500:])


if __name__ == "__main__":
    raise SystemExit(main())
