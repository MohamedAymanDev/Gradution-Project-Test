import pytest

from agents.graph import END, GraphError, StateGraph


def test_linear_graph_runs_in_order():
    order = []

    def a(state):
        order.append("a")
        state["x"] = 1
        return state

    def b(state):
        order.append("b")
        state["x"] += 1
        return state

    graph = StateGraph()
    graph.add_node("a", a)
    graph.add_node("b", b)
    graph.set_entry("a")
    graph.add_edge("a", "b")
    graph.add_edge("b", END)

    assert graph.run({}) == {"x": 2}
    assert order == ["a", "b"]


def test_conditional_edge_routes():
    graph = StateGraph()
    graph.add_node("start", lambda s: s)
    graph.add_node("left", lambda s: {**s, "route": "left"})
    graph.add_node("right", lambda s: {**s, "route": "right"})
    graph.set_entry("start")
    graph.add_conditional_edge("start", lambda s: s.get("want", "left"))
    graph.add_edge("left", END)
    graph.add_edge("right", END)

    assert graph.run({"want": "right"})["route"] == "right"
    assert graph.run({})["route"] == "left"


def test_router_cannot_return_unknown_node():
    graph = StateGraph()
    graph.add_node("start", lambda s: s)
    graph.set_entry("start")
    graph.add_conditional_edge("start", lambda s: "ghost")
    with pytest.raises(GraphError):
        graph.run({})
