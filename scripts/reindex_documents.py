"""Rebuild the retrieval index from what SQL already holds.

Run this after a restart with a fresh vector store, after switching
``VECTOR_BACKEND`` (local <-> qdrant), or after re-ingesting the knowledge base:

    python -m scripts.reindex_documents            # every document in SQL
    python -m scripts.reindex_documents --id <id>  # one document

The knowledge base itself is still loaded by ``rag/ingest.py``; this script only
covers uploads, which is the part that used to be missing from the index.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.app.services import ingestion  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Re-index uploaded documents")
    parser.add_argument("--id", dest="document_id", help="one document id")
    args = parser.parse_args()

    if args.document_id:
        try:
            summary = ingestion.reindex_document(args.document_id)
        except KeyError:
            print(f"No document with id {args.document_id}", file=sys.stderr)
            return 1
        print(json.dumps({"document_id": args.document_id, **summary}, indent=2))
        return 0 if summary.get("indexed") else 2

    result = ingestion.reindex_all()
    print(json.dumps({k: v for k, v in result.items() if k != "results"}, indent=2))
    for item in result["results"]:
        state = "indexed" if item.get("indexed") else "FAILED"
        print(f"  {item['document_id']}  {item.get('chunk_count', 0)} chunks  {state}")
    print(json.dumps(ingestion.index_status(), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
