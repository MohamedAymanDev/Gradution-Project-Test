"""Wraps P4's DocAI pipeline for the supervisor."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from agents.base import BaseAgent
from agents.state import AgentState


def _run_docai(file_path: str) -> dict[str, Any]:
    """Call P4's real pipeline when it is importable.

    Imported lazily: ``docai`` pulls PyMuPDF/PaddleOCR, and the supervisor must
    stay runnable (and testable) on a machine where those wheels are absent.
    """
    from docai import process_document  # noqa: PLC0415 - lazy on purpose

    result = process_document(file_path)
    return result.model_dump() if hasattr(result, "model_dump") else dict(result)


class DocAIAgent(BaseAgent):
    """Turns a document path into a CONTRACTS.md ``DocumentResult`` dict."""

    name = "docai_agent"

    def handle(self, state: AgentState) -> None:
        payload = state.request.payload
        documents: list[dict[str, Any]] = []

        paths = payload.get("file_paths") or (
            [payload["file_path"]] if payload.get("file_path") else []
        )
        for path in paths:
            documents.append(self._one(path, state))

        if not documents and isinstance(payload.get("document"), dict):
            documents.append(payload["document"])

        if not documents:
            state.note(self.name, "no document supplied")
            state.need_review("no_document_to_process")
            return

        state.documents.extend(documents)
        state.findings["documents"] = documents
        state.note(self.name, f"processed {len(documents)} document(s)")

    def _one(self, path: str, state: AgentState) -> dict[str, Any]:
        if not Path(path).exists():
            state.note(self.name, f"missing file: {path}")
            state.need_review(f"file_not_found:{Path(path).name}")
            return {"filename": Path(path).name, "doc_type": "generic",
                    "extracted_text": "", "structured_data": {},
                    "confidence_score": 0.0}
        try:
            document = _run_docai(path)
        except ImportError:
            state.note(self.name, "docai dependencies unavailable; text passthrough")
            document = {
                "filename": Path(path).name,
                "doc_type": "generic",
                "extracted_text": Path(path).read_text(encoding="utf-8", errors="ignore")[:5000],
                "structured_data": {},
                "confidence_score": 0.0,
            }
        except Exception as exc:  # noqa: BLE001
            state.note(self.name, f"docai error on {Path(path).name}: {exc}")
            state.need_review(f"docai_failed:{Path(path).name}")
            document = {"filename": Path(path).name, "doc_type": "generic",
                        "extracted_text": "", "structured_data": {},
                        "confidence_score": 0.0}
        return document
