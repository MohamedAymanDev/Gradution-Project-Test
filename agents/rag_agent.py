"""Wraps P2's RAG pipeline, with an offline lexical fallback.

``RETRIEVAL_BACKEND`` selects the backend:

* ``auto`` (default) - use P2's ``rag.run_rag_pipeline`` when it imports and an
  LLM key is configured, otherwise the lexical reader below.
* ``rag``  - force P2's pipeline (raises if it cannot be imported).
* ``lexical`` - force the offline reader over ``data/knowledge_bases``.

The fallback matters for two reasons: the supervisor and the backend (P3) must
be runnable before Qdrant/BGE-M3 are installed, and the lexical reader honours
the same permission rule (``max_classification_level``) the vector retriever
enforces, so access-control behaviour can be tested without a vector store.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

from agents.base import BaseAgent
from agents.state import AgentState

VALID_DOMAINS = ("hr", "finance", "company")
DEFAULT_KB_DIR = Path(__file__).resolve().parents[1] / "data" / "knowledge_bases"
# Documents uploaded through the API are mirrored here by
# backend/app/services/ingestion.py, so the offline reader sees uploads too.
DEFAULT_DOCS_DIR = Path(__file__).resolve().parents[1] / "data" / "documents_index"
FRONT_MATTER_RE = re.compile(r"^---\s*$", re.MULTILINE)


def _parse_document(path: Path) -> dict[str, Any]:
    raw = path.read_text(encoding="utf-8-sig").lstrip()
    meta: dict[str, str] = {}
    body = raw
    parts = FRONT_MATTER_RE.split(raw)
    if raw.startswith("---") and len(parts) >= 3:
        for line in parts[1].splitlines():
            if ":" in line:
                key, value = line.split(":", 1)
                meta[key.strip()] = value.strip()
        body = parts[2]
    domain = meta.get("department_id", path.parent.name).strip().lower()
    return {
        "doc_id": meta.get("doc_id", ""),
        "source": meta.get("source") or path.name,
        "domain": "company" if domain == "general" else domain,
        "classification_level": int(meta.get("classification_level", 1)),
        "document_type": meta.get("document_type", "policy"),
        "text": body.strip(),
    }


def load_knowledge_base(kb_dir: str | Path | None = None) -> list[dict[str, Any]]:
    root = Path(kb_dir or os.getenv("AGENTICA_KB_DIR", DEFAULT_KB_DIR))
    if not root.exists():
        return []
    return [_parse_document(p) for p in sorted(root.rglob("*.txt"))]


def load_uploaded_documents(docs_dir: str | Path | None = None) -> list[dict[str, Any]]:
    """Uploaded documents, mirrored as front-matter text files."""
    root = Path(docs_dir or os.getenv("AGENTICA_DOCS_INDEX_DIR", DEFAULT_DOCS_DIR))
    if not root.exists():
        return []
    return [_parse_document(p) for p in sorted(root.glob("*.txt"))]


def lexical_retrieve(
    query: str,
    domain: str | None = None,
    max_classification_level: int | None = 1,
    k: int = 5,
    kb_dir: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Token-overlap retrieval with the same permission filter as P2."""
    terms = {t for t in re.findall(r"[a-z0-9\u0600-\u06FF]+", (query or "").lower())
             if len(t) > 2}
    if not terms:
        return []
    hits: list[dict[str, Any]] = []
    for doc in load_knowledge_base(kb_dir) + load_uploaded_documents():
        if domain and doc["domain"] != domain:
            continue
        if max_classification_level is not None and \
                doc["classification_level"] > max_classification_level:
            continue
        lowered = doc["text"].lower()
        score = sum(lowered.count(term) for term in terms)
        if score == 0:
            continue
        snippet = _best_snippet(doc["text"], terms)
        hits.append({
            "score": round(min(1.0, score / (len(terms) * 4)), 4),
            "text": snippet,
            "domain": doc["domain"],
            "doc_id": doc.get("doc_id", ""),
            "origin": "upload" if doc.get("doc_id") else "knowledge_base",
            "source": doc["source"],
            "chunk_id": 0,
            "classification_level": doc["classification_level"],
            "document_type": doc["document_type"],
        })
    hits.sort(key=lambda h: h["score"], reverse=True)
    return hits[:k]


def _best_snippet(text: str, terms: set[str], limit: int = 400) -> str:
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n", text) if s.strip()]
    scored = sorted(
        sentences,
        key=lambda s: sum(s.lower().count(t) for t in terms),
        reverse=True,
    )
    # Drop near-identical lines: the old join repeated the same sentence three
    # times in the answer, which reads like a bug to anyone trying the demo.
    picked: list[str] = []
    for sentence in scored:
        key = sentence.lower()[:60]
        if any(key == existing.lower()[:60] for existing in picked):
            continue
        picked.append(sentence)
        if len(picked) == 3:
            break
    return " ".join(picked).strip()[:limit]


def run_rag_pipeline(query: str, domain: str | None = None,
                     max_classification_level: int = 1) -> dict[str, Any]:
    """P2's pipeline, imported lazily so its heavy deps stay optional."""
    from rag.pipeline import run_rag_pipeline as _run  # noqa: PLC0415

    return _run(query=query, domain=domain,
                max_classification_level=max_classification_level)


class RAGAgent(BaseAgent):
    """Answers a policy question from the knowledge base, with sources."""

    name = "rag_agent"

    def handle(self, state: AgentState) -> None:
        payload = state.request.payload
        query = payload.get("question") or state.request.user_query
        domain = payload.get("domain")
        level = int(payload.get("max_classification_level", 1))
        backend = os.getenv("RETRIEVAL_BACKEND", "auto").lower()

        result = self._query(query, domain, level, backend, state)
        state.retrieval = result
        state.findings["retrieval"] = result
        state.note(self.name, f"backend={result.get('backend')} "
                              f"status={result.get('status')} "
                              f"sources={len(result.get('sources', []))}")
        if result.get("status") != "success":
            state.need_review(f"retrieval_{result.get('status')}")

    def _query(self, query: str, domain: str | None, level: int,
               backend: str, state: AgentState) -> dict[str, Any]:
        if domain and domain not in VALID_DOMAINS:
            return {"answer": "The requested domain is not supported.",
                    "sources": [], "domain": domain, "confidence": 0.0,
                    "status": "unsupported_domain", "backend": backend}

        mode = (backend or "auto").strip().lower()
        if mode not in {"auto", "rag", "lexical"}:
            return _config_error(
                f"RETRIEVAL_BACKEND='{backend}' is not a valid mode. "
                "Use auto, rag or lexical.", mode, domain)

        if mode != "lexical":
            llm = _llm_status()
            if llm.get("llm") == "configured" or mode == "rag":
                try:
                    result = run_rag_pipeline(query=query, domain=domain,
                                              max_classification_level=level)
                    result["backend"] = "rag"
                    return result
                except Exception as exc:  # noqa: BLE001
                    state.note(self.name,
                               f"rag pipeline failed: {type(exc).__name__}: {exc}")
                    if type(exc).__name__ == "ProviderConfigError":
                        return _config_error(str(exc), "rag", domain)
                    return _config_error(
                        f"The RAG pipeline could not run: {type(exc).__name__}: {exc}. "
                        "Install the RAG stack from requirements.txt, or set "
                        "RETRIEVAL_BACKEND=lexical to answer from the knowledge base "
                        "without a model.", "rag", domain)
            state = llm.get("llm", "")
            if state.startswith("missing_key"):
                return _config_error(
                    "No provider in LLM_PROVIDERS has a usable key "
                    f"({state}). Fill one key in .env, or set "
                    "RETRIEVAL_BACKEND=lexical to answer without a model.", "auto", domain)
            if state.startswith("unknown_provider"):
                return _config_error(
                    f"LLM_PROVIDERS='{llm.get('llm_provider')}' is not a known provider. "
                    "Choose gemini, openai, groq, anthropic, openrouter or local.",
                    "auto", domain)
            if state.startswith("missing_base_url"):
                return _config_error(
                    "A local entry needs LLM_BASE_URL, for example "
                    "http://localhost:11434/v1.", "auto", domain)

        chunks = lexical_retrieve(query, domain=domain,
                                  max_classification_level=level)
        if not chunks:
            return {"answer": "Not found in the documents.", "sources": [],
                    "domain": domain, "confidence": 0.0,
                    "status": "no_relevant_chunks", "backend": "lexical"}
        return {
            "answer": chunks[0]["text"],
            "sources": [{"source": c["source"], "chunk_id": c["chunk_id"],
                         # The chat screen ranks its sources by this number; the
                         # lexical path used to omit it, so every source showed 0.
                         "score": c.get("score", 0.0),
                         "doc_id": c.get("doc_id", ""),
                         "origin": c.get("origin", "knowledge_base"),
                         "domain": c["domain"],
                         "classification_level": c["classification_level"]}
                        for c in chunks],
            "domain": domain,
            "confidence": chunks[0]["score"],
            "status": "success",
            "backend": "lexical",
        }


def _llm_status() -> dict[str, str]:
    """What the provider switch says, without importing any model package."""
    try:
        from rag.llm import provider_status  # noqa: PLC0415
        return provider_status()
    except Exception as exc:  # noqa: BLE001 - dotenv or the module missing
        return {"llm": f"unavailable ({type(exc).__name__})"}


def _config_error(message: str, backend: str, domain: str | None) -> dict[str, Any]:
    """A loud, user-visible failure. Never a plausible answer from the fallback."""
    return {"answer": message, "sources": [], "domain": domain,
            "confidence": 0.0, "status": "llm_config_error", "backend": backend}
