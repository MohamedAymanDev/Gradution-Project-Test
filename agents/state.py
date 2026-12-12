"""Shared state that travels through the supervisor graph."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from agents.contracts import AgentRequest


@dataclass
class AgentState:
    """Everything the supervisor and its sub-agents read and write."""

    request: AgentRequest
    intent: str = "unknown"
    route: list[str] = field(default_factory=list)
    documents: list[dict[str, Any]] = field(default_factory=list)
    retrieval: dict[str, Any] = field(default_factory=dict)
    findings: dict[str, Any] = field(default_factory=dict)
    actions: list[str] = field(default_factory=list)
    review_reasons: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    trace: list[str] = field(default_factory=list)

    def note(self, agent: str, message: str) -> None:
        self.trace.append(f"{agent}: {message}")

    def need_review(self, reason: str) -> None:
        if reason not in self.review_reasons:
            self.review_reasons.append(reason)

    def fail(self, message: str) -> None:
        self.errors.append(message)

    @property
    def status(self) -> str:
        if self.errors and not self.findings:
            return "failed"
        if self.review_reasons:
            return "requires_review"
        return "success"
