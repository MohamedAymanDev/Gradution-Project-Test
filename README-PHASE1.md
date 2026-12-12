# AGENTICA - Phase 1, complete tree

This is the whole project at the end of Phase 1, continuing on the team's existing build:
the GitHub repo (`Mohamed-Sobhy-2006/AGENTICA-AI`, frontend from `feat/p5-maisoun-ibrahim-frontend`
at b919918) plus the work that finished the pipeline, the email flows and the three screens.

`AGENTICA_Phase1_Build_Log.pdf`, in the folder above this one, explains every addition and why it
was made, section by section. This file is only how to run it and what was verified.

## Layout

```
backend/        FastAPI app: auth, documents (upload -> index), query, dashboard, emails, records
frontend/       React + Vite + TypeScript dashboard (upload, results, chat, analytics)
rag/            chunking, embeddings, the shared index (qdrant or numpy), retrieval, pipeline
agents/         supervisor (LangGraph), DocAI / RAG / validation agents, routing tools
docai/          document text extraction, classification, structured fields
data/           knowledge bases, samples, ground truth, datasets metadata
evaluation/     metrics, runner, report
schemas/        shared data contracts
scripts/        reindex, proof runs, email cleaning
tests/          backend + pipeline + email-flow + extraction tests, sample PDFs
docs/           contracts, interfaces, proof runs, screenshots
.github/        CI workflow
```

## Run it

```bash
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                              # no keys needed to start
python -m uvicorn backend.app.main:app --reload    # http://127.0.0.1:8000/docs

cd frontend
pnpm install --frozen-lockfile
pnpm dev                                           # http://localhost:5173
```

Sign in with the seeded accounts: `admin@agentica.com / Admin123!`,
`finance@agentica.com / Finance123!`, `hr@agentica.com / Hr12345!`.

Optional pieces: Qdrant (`docker compose` per the tracker, then `QDRANT_URL`), BGE-M3 (installs
with `requirements.txt`; `EMBEDDING_BACKEND=auto` picks it up), PaddleOCR for scanned pages.
Without them the app still runs: a numpy index and a deterministic embedder take over, and every
response names which one answered.

## Verified on the build machine (Linux, Python 3.10, Node 22)

| Check | Command | Result |
| --- | --- | --- |
| backend tests | `python -m pytest` | 99 passed |
| backend lint | `python -m ruff check .` | clean |
| app starts | `uvicorn backend.app.main:app` | `/health` 200, `/docs` 200, supervisor/docai/rag connected |
| frontend install | `pnpm install --frozen-lockfile` | lockfile matches, no changes |
| frontend typecheck | `tsc --noEmit` (both configs) | clean |
| frontend tests | `npx vitest run` | 171 passed in 22 files |
| frontend build | `vite build` | succeeds, preview serves 200 |

## What was added on top of the team's code

1. Uploads reach the retrieval index (they were stored and displayed but never chunked or embedded).
2. The full upload pipeline: preprocess -> SQL row -> record card + chunks -> embeddings -> index,
   with `GET /documents/{id}` returning the document with every indexed chunk.
3. The SQL <-> vector bridge: table rows indexed as searchable records, and a search hit joined back
   to the row it came from (`GET /records/search`, and sources on `/query`).
4. Email flows: a contract email matched to the contract on file, routed to its owner and summarised;
   a CV email extracted and screened against the open requisitions, only qualified candidates surfaced.
5. The three frontend screens that were placeholders: upload, results, chat.
6. Fixes found on the way: the frontend could not log in against the real backend (`name` vs
   `full_name`), invoice totals were read from the wrong line (a 15,960.00 total came back as 1.9),
   a question containing "invoice" was routed to the document parser, and the offline reader
   reported every source score as 0.
7. A wrong-version install trap: `npm install` ignored the pnpm lockfile and made four analytics
   view tests fail. `pnpm install --frozen-lockfile` is the supported path, and the tree ships with
   the lockfile that matches.

## Known limits (stated, not hidden)

- No model key ships with the project, so the answer path runs on the built-in lexical reader. With
  `LLM_PROVIDERS` set in `.env` the RAG pipeline answers through the model instead.
- The proofs run on the numpy index and the deterministic embedder; BGE-M3 and a Qdrant server were
  not exercised here. Every response names the backend and embedder that actually answered.
- Scanned pages need the PaddleOCR stack, which is not installed in this environment.
- Extraction confidence is text-extraction confidence, so a wrong field can still look certain. That
  is recorded as the open item for the evaluation step.
- The evaluation gate (T23-T28) is the next piece of work; `evaluation/` holds the metrics and
  runner, not yet a full run over every labelled set.
