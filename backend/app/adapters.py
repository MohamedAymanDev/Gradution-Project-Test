"""Bridges from the backend to the other people's modules.

Every adapter imports its target lazily and degrades to a documented stub when
the module (or its heavy dependencies) is not installed. That is what lets the
backend run on its own before P1/P2/P4 are merged.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from backend.app.config import settings

INTEGRATION_STATE: dict[str, str] = {}


def _mark(name: str, state: str) -> None:
    INTEGRATION_STATE[name] = state


def supervisor_available() -> bool:
    if settings.supervisor_backend == "stub":
        return False
    try:
        # Probe the symbol, not just the package: on a branch where P1 has not
        # landed yet ``agents/`` is an empty directory, which Python happily
        # imports as a namespace package with nothing in it.
        from agents import handle  # noqa: PLC0415
    except Exception:  # noqa: BLE001 - any import error means "not wired yet"
        return False
    return callable(handle)


def docai_available() -> bool:
    try:
        from docai import process_document  # noqa: PLC0415
    except Exception:  # noqa: BLE001
        return False
    return callable(process_document)


def rag_available() -> bool:
    try:
        from rag.pipeline import run_rag_pipeline  # noqa: PLC0415
    except Exception:  # noqa: BLE001
        return False
    return callable(run_rag_pipeline)


def run_supervisor(question: str, *, department: str, clearance: int,
                   domain: str | None = None) -> dict[str, Any]:
    """Send a question to P1. Returns a QueryResponse-shaped dict."""
    if supervisor_available():
        from agents import AgentRequest, handle  # noqa: PLC0415

        response = handle(AgentRequest(
            user_query=question,
            payload={"question": question, "domain": domain,
                     "department": department,
                     "max_classification_level": clearance},
        ))
        findings = response.result.get("findings", {})
        retrieval = findings.get("retrieval") or findings.get("finance") or findings.get("hr") or {}
        _mark("supervisor", "connected")
        return {
            "task_id": response.task_id,
            "status": response.status,
            "answer": str(retrieval.get("answer") or response.result.get("summary", "")),
            "sources": retrieval.get("sources", []),
            "confidence": float(retrieval.get("confidence") or 0.0),
            "agent": "supervisor",
            "execution_time_ms": response.execution_time_ms,
        }

    _mark("supervisor", "stub")
    return {
        "task_id": "stub",
        "status": "failed",
        "answer": "The supervisor module (P1) is not installed in this deployment.",
        "sources": [],
        "confidence": 0.0,
        "agent": "stub",
        "execution_time_ms": 0,
    }


def run_docai(file_path: str) -> dict[str, Any]:
    """Turn an uploaded file into a DocumentResult dict."""
    if docai_available():
        from docai import process_document  # noqa: PLC0415

        result = process_document(file_path)
        payload = result.model_dump() if hasattr(result, "model_dump") else dict(result)
        _mark("docai", "connected")
        return payload

    _mark("docai", "stub")
    path = Path(file_path)
    text = ""
    if path.suffix.lower() in {".txt", ".md", ".csv", ".json"}:
        text = path.read_text(encoding="utf-8", errors="ignore")[:20_000]
    return {
        "filename": path.name,
        "doc_type": "generic",
        "extracted_text": text,
        "structured_data": {},
        "confidence_score": 0.0,
    }


def llm_status() -> dict[str, str]:
    """Provider switch state, straight from rag/llm.py (no model package import)."""
    try:
        from rag.llm import provider_status  # noqa: PLC0415
        return provider_status()
    except Exception as exc:  # noqa: BLE001
        return {"llm": f"unavailable ({type(exc).__name__})",
                "llm_provider": "", "llm_model": ""}


def integration_status() -> dict[str, str]:
    status = {
        "supervisor": "connected" if supervisor_available() else "stub",
        "docai": "connected" if docai_available() else "stub",
        "rag": "connected" if rag_available() else "stub",
        "database": "sqlite" if os.path.exists(settings.db_path) else "missing",
    }
    status.update(llm_status())
    return status
