"""P1 agent contracts.

Implements section 2 of ``docs/CONTRACTS.md`` (AgentRequest / AgentResponse) as
Pydantic models so the supervisor and the FastAPI backend (P3) speak exactly the
same shape.
"""

from __future__ import annotations

import time
import uuid
from typing import Any, Literal

from pydantic import BaseModel, Field

AgentName = Literal[
    "supervisor",
    "docai_agent",
    "rag_agent",
    "validation_agent",
    "email_agent",
    "finance_agent",
    "hr_agent",
]
TaskStatus = Literal["success", "failed", "requires_review"]


class AgentRequest(BaseModel):
    """A unit of work handed to the supervisor or straight to one agent."""

    task_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    session_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_query: str
    target_agent: str = "supervisor"
    payload: dict[str, Any] = Field(default_factory=dict)


class AgentError(BaseModel):
    """Error block of AgentResponse; mirrors CONTRACTS.md ErrorResponse."""

    error_code: str
    message: str
    details: str = ""
    timestamp: str


class AgentResponse(BaseModel):
    """Result of one agent execution."""

    task_id: str
    status: TaskStatus = "success"
    agent_name: str = "supervisor"
    result: dict[str, Any] = Field(default_factory=dict)
    error: AgentError | None = None
    execution_time_ms: int = 0


class Timer:
    """Small helper so every agent reports execution_time_ms the same way."""

    def __init__(self) -> None:
        self._start = time.perf_counter()

    @property
    def elapsed_ms(self) -> int:
        return int((time.perf_counter() - self._start) * 1000)
