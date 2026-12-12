# T6 proof: the vector branch runs end to end

Captured on 11 December 2026 while closing task T6 (Retrieval POC) for week 1.
This is a real run on this machine, not a plan.

## What was run

1. Loaded the ten knowledge-base documents through `rag/document_loader.py`.
2. Split them with `rag/chunking.py` (chunk_size 400, overlap 100).
3. Embedded every chunk and wrote three Qdrant collections through
   `rag/ingest.py` and `rag/vector_store.py` (local path `data/vector_store`).
4. Queried through `rag/retriever.py` at three clearance levels, so the
   permission filter is exercised on the same question.

## Result

    documents: 10
    chunks: 31
    chunks per classification_level: {1: 9, 2: 10, 3: 6, 4: 6}
    chunks per domain: {'hr': 12, 'finance': 13, 'company': 6}
    collections: ['finance', 'hr', 'company']

Query: "How do I get an invoice approved before paying a supplier?"
domain: finance, k = 4

    max_classification_level=1 -> 3 hits
       score 0.2448  level 1  finance_02_travel_expenses.txt
       score 0.1721  level 1  finance_02_travel_expenses.txt
       score 0.1552  level 1  finance_02_travel_expenses.txt

    max_classification_level=2 -> 4 hits
       score 0.6958  level 2  finance_01_invoice_approval.txt
       score 0.6072  level 2  finance_01_invoice_approval.txt
       score 0.5176  level 2  finance_01_invoice_approval.txt
       score 0.4986  level 2  finance_01_invoice_approval.txt

    max_classification_level=4 -> 4 hits
       (same four level-2 invoice-approval chunks; no level 3 or 4 finance chunk scores higher)

## What the numbers say

* The store builds: 31 chunks across 3 collections, split 9 / 10 / 6 / 6 by
  classification level.
* The permission filter works. At clearance 1 the invoice-approval policy is not
  returned at all, only level-1 travel-expense text, and its best score (0.2448)
  is under the pipeline's 0.3 threshold, so the RAG pipeline answers
  "Not found in the documents." instead of guessing. At clearance 2 the same
  question returns the correct policy at 0.6958. Same question, same store,
  different clearance: that is the whole access-control story in one run.

## Caveats, stated plainly

* Embedding model: this run used `sentence-transformers/all-MiniLM-L6-v2`
  because `BAAI/bge-m3`, the model `rag/pipeline.py` names as its default, is a
  2.2 GB download and was not pulled on this machine. The mechanism is proven;
  the absolute scores are MiniLM's, not bge-m3's. Re-run with the default model
  on a machine that can hold it before quoting these scores as bge-m3 quality.
* The answer-generation step (`rag/llm.py`) was not exercised: it needs a
  provider key, and no key was tried. What is proven here is ingestion,
  embedding, indexing, filtered retrieval and the threshold decision.
* Qdrant runs in local (embedded) mode at `data/vector_store`; the same code
  points at a Qdrant server by changing the path/client.
