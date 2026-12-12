"""LangGraph-backed state graph for the supervisor (task T7).

The week-1 plan names T7 "Supervisor POC (LangGraph)". This module wires the
supervisor graph with ``langgraph.graph.StateGraph``: the nodes are the same
functions ``supervisor.build_graph`` already used, the edges are the same, and
the entry point is the same. Only the executor changed, so routing, the error
contract and the returned ``AgentResponse`` are unchanged.

``GraphError`` still guards the two cases the hand-written executor caught:
an unknown node name and a graph that runs past ``max_steps`` (passed to
LangGraph as its recursion limit).
"""

from __future__ import annotations

import dataclasses
from collections.abc import Callable
from typing import Any

from langgraph.graph import END as _LG_END
from langgraph.graph import StateGraph as _LGStateGraph

from agents.state import AgentState

END = "__end__"


class GraphError(RuntimeError):
    """Raised when the graph is wired wrong or loops past max_steps."""


class StateGraph:
    """Thin wrapper that keeps the call shape ``supervisor.py`` expects."""

    def __init__(self, max_steps: int = 25) -> None:
        self._nodes: dict[str, Callable[[AgentState], AgentState]] = {}
        self._edges: dict[str, str] = {}
        self._conditional: dict[str, Callable[[AgentState], str]] = {}
        self._entry: str | None = None
        self._max_steps = max_steps

    def add_node(self, name: str, fn: Callable[[AgentState], AgentState]) -> None:
        if name == END:
            raise GraphError(f"'{END}' is reserved")
        self._nodes[name] = fn

    def set_entry(self, name: str) -> None:
        self._entry = name

    def add_edge(self, src: str, dst: str) -> None:
        self._edges[src] = dst

    def add_conditional_edge(self, src: str, router: Callable[[AgentState], str]) -> None:
        self._conditional[src] = router

    def _path_map(self) -> dict[str, str]:
        """Every value a router may return, mapped to its LangGraph target."""
        targets = {name: name for name in self._nodes}
        targets[END] = _LG_END
        return targets

    @staticmethod
    def _guarded(router: Callable[[AgentState], str], path_map: dict[str, str]):
        """Turn a router's unknown target into a GraphError, as the old executor did."""

        def go(state: AgentState) -> str:
            target = router(state)
            if target not in path_map:
                raise GraphError(f"router returned unknown node '{target}'")
            return target

        return go

    def compile(self) -> Any:
        if self._entry is None:
            raise GraphError("entry node is not set")
        if self._entry not in self._nodes:
            raise GraphError(f"unknown entry node '{self._entry}'")
        graph = _LGStateGraph(AgentState)
        for name, fn in self._nodes.items():
            graph.add_node(name, fn)
        graph.set_entry_point(self._entry)
        for src, dst in self._edges.items():
            if src not in self._nodes:
                raise GraphError(f"edge from unknown node '{src}'")
            graph.add_edge(src, _LG_END if dst == END else dst)
        path_map = self._path_map()
        for src, router in self._conditional.items():
            if src not in self._nodes:
                raise GraphError(f"conditional edge from unknown node '{src}'")
            graph.add_conditional_edges(src, self._guarded(router, path_map), path_map)
        return graph.compile()

    def run(self, state: AgentState) -> AgentState:
        compiled = self.compile()
        try:
            result = compiled.invoke(state, {"recursion_limit": self._max_steps})
        except GraphRecursionErrorLike as exc:  # pragma: no cover - guard
            raise GraphError(f"graph exceeded max_steps={self._max_steps}") from exc
        if isinstance(result, AgentState):
            return result
        fields = {f.name for f in dataclasses.fields(AgentState)}
        return AgentState(**{k: v for k, v in dict(result).items() if k in fields})


try:  # LangGraph raises this when the recursion limit is hit.
    from langgraph.errors import GraphRecursionError as GraphRecursionErrorLike
except Exception:  # pragma: no cover - older layouts
    class GraphRecursionErrorLike(RuntimeError):  # type: ignore[no-redef]
        pass
