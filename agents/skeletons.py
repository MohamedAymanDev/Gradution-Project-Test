"""Placeholder agents for the week-2 phase (task T8).

Each one subclasses :class:`agents.base.BaseAgent`, so it has the same contract
as the week-1 agents: same ``run`` signature, same ``AgentResponse`` shape, same
``AgentError`` block. None of them answers a request yet. They exist so the
week-2 structure is visible in the code, and they say so instead of pretending:
calling one returns ``status="failed"`` with ``error_code="ERR_NOT_IMPLEMENTED"``
and a message that names the phase-2 task.

They are registered in ``SKELETONS`` but deliberately kept out of the
supervisor's routing table (``agents.supervisor.AGENTS``), so week-1 routing is
exactly what it was.
"""

from __future__ import annotations

from datetime import datetime, timezone

from agents.base import BaseAgent
from agents.contracts import AgentError, AgentResponse, Timer
from agents.state import AgentState

PHASE = "phase 2 (week 2)"


class SkeletonAgent(BaseAgent):
    """A named, wired-up agent with no behaviour yet."""

    name: str = "skeleton_agent"
    purpose: str = ""
    planned_task: str = ""

    def run(self, state: AgentState) -> AgentResponse:
        """Answer with an explicit not-implemented error, never a fake success."""
        timer = Timer()
        state.note(self.name, f"not implemented: planned for {self.planned_task}")
        return AgentResponse(
            task_id=state.request.task_id,
            status="failed",
            agent_name=self.name,
            result={
                "not_implemented": True,
                "purpose": self.purpose,
                "planned_task": self.planned_task,
            },
            error=AgentError(
                error_code="ERR_NOT_IMPLEMENTED",
                message=f"{self.name} is a placeholder for {self.planned_task}",
                details=(
                    f"{self.purpose} This agent is part of {PHASE} and does not "
                    "answer requests yet."
                ),
                timestamp=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            ),
            execution_time_ms=timer.elapsed_ms,
        )

    def handle(self, state: AgentState) -> None:  # pragma: no cover - never reached
        raise NotImplementedError(f"{self.name} is a {PHASE} placeholder")


class FinanceAgent(SkeletonAgent):
    """Answers budget, invoice-policy and cost questions from the finance KB."""

    name = "finance_agent"
    purpose = "Answers finance questions with the finance knowledge base and the audit trail."
    planned_task = "T13 finance agent"


class HRAgent(SkeletonAgent):
    """Answers leave, policy and contract questions from the HR knowledge base."""

    name = "hr_agent"
    purpose = "Answers HR questions with the HR knowledge base and the access levels L1-L4."
    planned_task = "T14 HR agent"


class EmailAgent(SkeletonAgent):
    """Reads a mailbox, classifies the mail and drafts a reply for review."""

    name = "email_agent"
    purpose = "Reads email, classifies it and drafts a reply a person approves before it is sent."
    planned_task = "T12 email agent"


SKELETONS: dict[str, SkeletonAgent] = {
    agent.name: agent for agent in (EmailAgent(), FinanceAgent(), HRAgent())
}


def is_skeleton(name: str) -> bool:
    """True when ``name`` is a phase-2 placeholder rather than a live agent."""
    return name in SKELETONS
