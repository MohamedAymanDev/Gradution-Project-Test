"""Tests for the LangGraph executor the supervisor now runs on (task T7).

``test_graph.py`` still covers ``agents/graph.py``, the dependency-free
fallback. These tests cover ``agents/langgraph_executor.py`` and the wiring in
``agents/supervisor.py``, so a change to the graph cannot pass CI by only
satisfying the fallback.
"""

from __future__ import annotations

import pytest

from agents.contracts import AgentRequest
from agents.langgraph_executor import END, GraphError, StateGraph
from agents.state import AgentState
from agents.supervisor import Supervisor, build_graph


def _state(query: str = "q") -> AgentState:
    return AgentState(request=AgentRequest(user_query=query))


def test_linear_graph_runs_in_order():
    order: list[str] = []

    def a(s: AgentState) -> AgentState:
        order.append("a")
        s.findings["x"] = 1
        return s

    def b(s: AgentState) -> AgentState:
        order.append("b")
        s.findings["x"] = s.findings["x"] + 1
        return s

    graph = StateGraph()
    graph.add_node("a", a)
    graph.add_node("b", b)
    graph.set_entry("a")
    graph.add_edge("a", "b")
    graph.add_edge("b", END)

    result = graph.run(_state())
    assert order == ["a", "b"]
    assert result.findings["x"] == 2


def test_conditional_edge_picks_branch():
    def start(s: AgentState) -> AgentState:
        return s

    def left(s: AgentState) -> AgentState:
        s.route = ["left"]
        return s

    def right(s: AgentState) -> AgentState:
        s.route = ["right"]
        return s

    graph = StateGraph()
    graph.add_node("start", start)
    graph.add_node("left", left)
    graph.add_node("right", right)
    graph.set_entry("start")
    graph.add_conditional_edge("start", lambda s: s.intent)
    graph.add_edge("left", END)
    graph.add_edge("right", END)

    left_state = _state()
    left_state.intent = "left"
    assert graph.run(left_state).route == ["left"]
    right_state = _state()
    right_state.intent = "right"
    assert graph.run(right_state).route == ["right"]


def test_unknown_router_target_raises_graph_error():
    graph = StateGraph()
    graph.add_node("start", lambda s: s)
    graph.add_node("left", lambda s: s)
    graph.set_entry("start")
    graph.add_conditional_edge("start", lambda s: s.intent)
    graph.add_edge("left", END)
    with pytest.raises(GraphError):
        graph.run(_state())


def test_max_steps_guard_raises():
    graph = StateGraph(max_steps=3)
    graph.add_node("loop", lambda s: s)
    graph.set_entry("loop")
    graph.add_edge("loop", "loop")
    with pytest.raises(GraphError):
        graph.run(_state())


def test_reserved_end_node_is_rejected():
    graph = StateGraph()
    with pytest.raises(GraphError):
        graph.add_node(END, lambda s: s)


def test_supervisor_graph_compiles_on_langgraph():
    compiled = build_graph().compile()
    assert type(compiled).__module__.startswith("langgraph")


def test_supervisor_records_route_for_each_intent():
    supervisor = Supervisor()
    policy = supervisor.run({"user_query": "How many leave days do I get as a level 2 employee?"})
    assert policy.result["intent"] == "policy_question"
    assert policy.result["route"] == ["rag_agent"]

    invoice = supervisor.run({"user_query": "Extract the total from this invoice"})
    assert invoice.result["intent"] == "invoice_document"
    assert invoice.result["route"] == ["docai_agent", "validation_agent"]


def test_phase_two_agents_are_placeholders_not_routed():
    from agents.skeletons import SKELETONS
    from agents.supervisor import AGENTS

    assert set(SKELETONS) == {"email_agent", "finance_agent", "hr_agent"}
    assert not set(SKELETONS) & set(AGENTS)
    response = SKELETONS["hr_agent"].run(_state("كم يوم إجازة؟"))
    assert response.status == "failed"
    assert response.error is not None
    assert response.error.error_code == "ERR_NOT_IMPLEMENTED"
