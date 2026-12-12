"""P1 Supervisor: plans, routes and aggregates the sub-agents."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from agents.base import BaseAgent
from agents.contracts import AgentError, AgentRequest, AgentResponse, Timer
from agents.docai_agent import DocAIAgent
from agents.langgraph_executor import END, StateGraph
from agents.rag_agent import RAGAgent
from agents.skeletons import SKELETONS
from agents.state import AgentState
from agents.tools import classify_intent
from agents.validation_agent import ValidationAgent

# Week 1 surface: the supervisor plus three agents (DocAI, RAG, validation).
# The graph itself runs on langgraph (agents/langgraph_executor.py, task T7).
# The email / finance / HR agents are registered placeholders in
# agents/skeletons.py (task T8): they are imported and listed, but they are not
# in AGENTS, so week-1 routing is unchanged.
AGENTS: dict[str, BaseAgent] = {
    "docai_agent": DocAIAgent(),
    "rag_agent": RAGAgent(),
    "validation_agent": ValidationAgent(),
}


def _node(agent_name: str):
    def run_node(state: AgentState) -> AgentState:
        response = AGENTS[agent_name].run(state)
        if response.error is not None:
            state.fail(f"{agent_name}: {response.error.message}")
        return state

    return run_node


def _intake(state: AgentState) -> AgentState:
    state.intent = classify_intent(state.request.user_query, state.request.payload)
    target = _target_for(state.intent)
    state.route = [target, "validation_agent"] if target == "docai_agent" else [target]
    state.note("supervisor", f"intent={state.intent}")
    return state


_ROUTES = {
    "invoice_document": "docai_agent",
    "cv_document": "docai_agent",
    "policy_question": "rag_agent",
}


def _target_for(intent: str) -> str:
    """Which worker answers this intent."""
    return _ROUTES.get(intent, "rag_agent")


def _route(state: AgentState) -> str:
    """Conditional edge: pick the first worker from the intent.

    Pure on purpose: under LangGraph the router may run on a copy of the state,
    so the route is recorded by ``_intake`` instead of here.
    """
    return _target_for(state.intent)


def _after_docai(state: AgentState) -> str:
    return "validation_agent" if state.documents else END


def _after_worker(state: AgentState) -> str:
    # Week 1 stops after the retrieval agent; department agents are phase 2.
    return END


def build_graph() -> StateGraph:
    """Wire the supervisor graph.

    intake -> (docai -> validation) | email | rag -> (finance | hr)? -> END
    """
    graph = StateGraph()
    graph.add_node("intake", _intake)
    graph.add_node("docai_agent", _node("docai_agent"))
    graph.add_node("validation_agent", _node("validation_agent"))
    graph.add_node("rag_agent", _node("rag_agent"))

    graph.set_entry("intake")
    graph.add_conditional_edge("intake", _route)
    graph.add_conditional_edge("docai_agent", _after_docai)
    graph.add_edge("validation_agent", END)
    graph.add_conditional_edge("rag_agent", _after_worker)
    return graph


class Supervisor:
    """Public entry point used by the FastAPI backend (P3)."""

    name = "supervisor"

    def __init__(self) -> None:
        self._graph = build_graph()

    def run(self, request: AgentRequest | dict[str, Any]) -> AgentResponse:
        if not isinstance(request, AgentRequest):
            request = AgentRequest(**request)

        timer = Timer()
        if request.target_agent != "supervisor":
            agent = AGENTS.get(request.target_agent)
            if agent is None:
                return AgentResponse(
                    task_id=request.task_id,
                    status="failed",
                    agent_name="supervisor",
                    error=AgentError(
                        error_code="ERR_UNKNOWN_AGENT",
                        message=f"Unknown target_agent '{request.target_agent}'",
                        details=(
                            "available agents: "
                            + ", ".join(sorted(AGENTS))
                            + "; phase-2 placeholders not yet wired: "
                            + ", ".join(sorted(SKELETONS))
                        ),
                        timestamp=_now(),
                    ),
                    execution_time_ms=timer.elapsed_ms,
                )
            state = AgentState(request=request, route=[agent.name])
            response = agent.run(state)
            response.result = _result(state)
            response.status = state.status  # type: ignore[assignment]
            response.execution_time_ms = timer.elapsed_ms
            return response

        state = AgentState(request=request)
        try:
            state = self._graph.run(state)
        except Exception as exc:  # noqa: BLE001 - always answer with a contract
            state.fail(f"supervisor: {exc}")
            return AgentResponse(
                task_id=request.task_id,
                status="failed",
                agent_name="supervisor",
                result=_result(state),
                error=AgentError(
                    error_code="ERR_SUPERVISOR_FAILED",
                    message="Supervisor graph failed",
                    details=str(exc),
                    timestamp=_now(),
                ),
                execution_time_ms=timer.elapsed_ms,
            )

        return AgentResponse(
            task_id=request.task_id,
            status=state.status,  # type: ignore[arg-type]
            agent_name="supervisor",
            result=_result(state),
            execution_time_ms=timer.elapsed_ms,
        )


def _result(state: AgentState) -> dict[str, Any]:
    return {
        "summary": _summary(state),
        "intent": state.intent,
        "route": state.route,
        "actions_taken": state.actions,
        "findings": state.findings,
        "review_reasons": state.review_reasons,
        "errors": state.errors,
        "trace": state.trace,
    }


def _summary(state: AgentState) -> str:
    if state.status == "failed":
        return "Task failed: " + "; ".join(state.errors or ["unknown error"])
    parts: list[str] = []
    if state.documents:
        parts.append(f"{len(state.documents)} document(s) processed")
    if state.findings.get("validation"):
        passed = state.findings["validation"].get("passed")
        parts.append("policy checks passed" if passed else "policy checks need review")
    for key in ("retrieval",):
        answer = state.findings.get(key, {}).get("answer")
        if answer:
            parts.append(str(answer)[:200])
    if state.review_reasons:
        parts.append("needs human review: " + ", ".join(state.review_reasons))
    return "; ".join(parts) or "Nothing to do."


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


_DEFAULT = Supervisor()


def handle(request: AgentRequest | dict[str, Any]) -> AgentResponse:
    """Module-level convenience wrapper."""
    return _DEFAULT.run(request)
