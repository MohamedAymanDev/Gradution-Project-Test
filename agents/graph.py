"""A very small state-graph executor, kept as the dependency-free fallback.

The supervisor now runs on LangGraph (``agents/langgraph_executor.py``, task T7).
This module keeps the same tiny API with the standard library only, so the graph
can still be exercised somewhere ``langgraph`` is not installed. ``supervisor.py``
imports the LangGraph executor; switching back is a one-line import change.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

END = "__end__"


class GraphError(RuntimeError):
    """Raised when the graph is wired wrong or loops past max_steps."""


class StateGraph:
    def __init__(self, max_steps: int = 25) -> None:
        self._nodes: dict[str, Callable[[Any], Any]] = {}
        self._edges: dict[str, str] = {}
        self._conditional: dict[str, Callable[[Any], str]] = {}
        self._entry: str | None = None
        self._max_steps = max_steps

    def add_node(self, name: str, fn: Callable[[Any], Any]) -> None:
        if name == END:
            raise GraphError(f"'{END}' is reserved")
        self._nodes[name] = fn

    def set_entry(self, name: str) -> None:
        self._entry = name

    def add_edge(self, src: str, dst: str) -> None:
        self._edges[src] = dst

    def add_conditional_edge(self, src: str, router: Callable[[Any], str]) -> None:
        self._conditional[src] = router

    def _next(self, name: str, state: Any) -> str:
        if name in self._conditional:
            target = self._conditional[name](state)
            if target not in self._nodes and target != END:
                raise GraphError(f"router from '{name}' returned unknown node '{target}'")
            return target
        if name in self._edges:
            return self._edges[name]
        return END

    def run(self, state: Any) -> Any:
        if self._entry is None:
            raise GraphError("entry node is not set")
        current = self._entry
        steps = 0
        while current != END:
            steps += 1
            if steps > self._max_steps:
                raise GraphError(f"graph exceeded max_steps={self._max_steps}")
            if current not in self._nodes:
                raise GraphError(f"unknown node '{current}'")
            state = self._nodes[current](state)
            current = self._next(current, state)
        return state
