"""Base class for every AGENTICA sub-agent."""

from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime, timezone

from agents.contracts import AgentError, AgentResponse, Timer
from agents.state import AgentState


class BaseAgent(ABC):
    """One specialised worker. Subclasses implement :meth:`handle`."""

    name: str = "agent"

    def run(self, state: AgentState) -> AgentResponse:
        timer = Timer()
        try:
            self.handle(state)
            status = "success"
            error = None
        except Exception as exc:  # noqa: BLE001 - converted to a contract error
            state.fail(f"{self.name}: {exc}")
            status = "failed"
            error = AgentError(
                error_code="ERR_AGENT_FAILED",
                message=f"{self.name} failed",
                details=str(exc),
                timestamp=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            )
        state.actions.append(self.name)
        return AgentResponse(
            task_id=state.request.task_id,
            status=status,
            agent_name=self.name,
            result=dict(state.findings),
            error=error,
            execution_time_ms=timer.elapsed_ms,
        )

    @abstractmethod
    def handle(self, state: AgentState) -> None:
        """Read and update ``state``. Raise to report a failure."""
