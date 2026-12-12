# P3 - Backend & API

Owner: Mohamed Amir. FastAPI application that fronts P1 (supervisor), P2 (RAG) and
P4 (DocAI), and enforces the access-control model in `docs/CONTRACTS.md`.

## Run it

```bash
python -m venv venv && venv/Scripts/activate      # Windows
pip install -r requirements.txt
uvicorn backend.app.main:app --reload
```

* API docs: <http://127.0.0.1:8000/docs>
* Health: `GET /health`, integration status: `GET /health/integrations`
* First boot creates `data/agentica.db` (SQLite) and seeds the demo users below.

## Seeded users

| email | password | role | department | clearance |
| :-- | :-- | :-- | :-- | :-- |
| admin@agentica.com | `Admin123!` | admin | executive | 4 |
| finance@agentica.com | `Finance123!` | employee | finance | 2 |
| hr@agentica.com | `Hr12345!` | employee | hr | 2 |
| viewer@agentica.com | `Viewer123!` | visitor | company | 1 |

Change these before anything is deployed. `AGENTICA_SECRET_KEY` must be set in
production; the default value is for local development only.

## Endpoints

| Method | Path | Who | Purpose |
| :-- | :-- | :-- | :-- |
| POST | `/auth/login` | public | email + password -> bearer token |
| GET | `/auth/me` | any token | current user |
| POST | `/documents/upload` | admin, employee | upload a file, run P4, store the result |
| GET | `/documents` | any token | list documents up to the caller's clearance |
| POST | `/query` | any token | ask a question, routed through P1 to P2 |
| POST | `/events/ingest` | admin, employee | email event -> department + risk signals |
| POST | `/events/{id}/review` | admin, employee | close a review-queue item |
| GET | `/dashboard/summary` | any token | counts for the dashboard |
| GET | `/dashboard/events` | any token | event timeline |
| GET | `/health`, `/health/integrations` | public | liveness and wiring status |

## Access control

* Roles: `admin`, `employee`, `visitor`.
* Every user has a `department` and a `clearance_level` (1-4).
* A document gets `classification_level` from the department it was uploaded in
  (`company`/`support` = 1, `hr`/`finance` = 2, `legal` = 3, `executive` = 4).
* Listing filters on `classification_level <= clearance`; a visitor is pinned to
  level 1 and to the `company` domain no matter what their token says.
* The clearance is passed to P1/P2 as `max_classification_level`, which is the
  same filter the Qdrant retriever applies, so a filtered answer cannot leak a
  higher-level document through the chat.

## How it plugs into the other parts

`backend/app/adapters.py` is the only file that knows about the other modules:

| Adapter | Uses | Fallback when missing |
| :-- | :-- | :-- |
| `run_supervisor` | `agents.handle` (P1) | `status=failed`, `agent=stub`, clear message |
| `run_docai` | `docai.process_document` (P4) | text passthrough for txt/md/csv/json, `confidence 0` |
| `rag_available` | `rag.pipeline` (P2) | reported as `stub` in `/health/integrations` |

Imports are lazy, so the backend boots even when P1/P2/P4 are not installed or
their heavy dependencies (PaddleOCR, Qdrant, BGE-M3) are missing.

## Tests

```bash
pytest backend/tests -q
```

19 tests: auth, token handling, RBAC, upload validation, clearance filtering,
query contract, event review queue, dashboard aggregates. They run against a
temporary SQLite file and need no network.

## Still open

* Tokens are HMAC-signed, not JWT. Fine for Phase 1, swap `issue_token` /
  `decode_token` for PyJWT if the frontend needs a standard library.
* No refresh tokens and no password reset flow yet.
* No pagination on `/documents` (200 row cap) and no audit log beyond
  `query_log`.
* `docs/CONTRACTS.md` still says `doc_type: cv` while the backend stores whatever
  P4 returns; the `cv`/`resume` naming needs one decision from the team.
