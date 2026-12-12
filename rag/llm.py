"""Chat model selection for the RAG pipeline.

Everything is read from the project-root ``.env`` (loaded by
``backend/app/config.py`` at startup, and by this module for scripts and tests,
so the backend and the RAG pipeline always see the same values):

``LLM_PROVIDERS``
    An ordered list, for example ``gemini,groq,openai``. Each entry may name its
    own model: ``gemini:gemini-3.5-flash-lite,groq``. The first entry that has a
    key is used; if building it or calling it fails, or it times out, the next
    entry is tried. Only when every entry failed does the query fail, and the
    error then names each provider and its reason.
``LLM_PROVIDER``
    The older single-provider switch. Still supported, and used when
    ``LLM_PROVIDERS`` is empty.
``LLM_MODEL``
    Model for entries that do not name one. Empty means the provider default.
``LLM_TIMEOUT_SECONDS``
    Per-attempt timeout, default 60. A provider that hangs is abandoned and the
    next one is tried.

``get_llm()`` builds the first usable provider on its own (kept for callers that
want a single object); ``invoke_with_fallback()`` walks the whole chain.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env", override=False)

DEFAULT_TIMEOUT_SECONDS = 60.0


class ProviderConfigError(RuntimeError):
    """No provider in the chain can be used (no key, no base URL, no package)."""


class ProviderChainError(ProviderConfigError):
    """Every provider in the chain was tried and every one of them failed."""


@dataclass(frozen=True)
class Provider:
    name: str
    label: str
    key_env: str
    package: str
    default_model: str
    keys_url: str
    base_url: str | None = None


PROVIDERS: dict[str, Provider] = {
    "gemini": Provider(
        name="gemini", label="Google Gemini", key_env="GEMINI_API_KEY",
        package="langchain-google-genai", default_model="gemini-3.5-flash-lite",
        keys_url="https://aistudio.google.com/apikey"),
    "openai": Provider(
        name="openai", label="OpenAI", key_env="OPENAI_API_KEY",
        package="langchain-openai", default_model="gpt-6-luna",
        keys_url="https://platform.openai.com/api-keys"),
    "groq": Provider(
        name="groq", label="Groq", key_env="GROQ_API_KEY",
        package="langchain-groq", default_model="openai/gpt-oss-120b",
        keys_url="https://console.groq.com/keys"),
    "anthropic": Provider(
        name="anthropic", label="Anthropic Claude", key_env="ANTHROPIC_API_KEY",
        package="langchain-anthropic", default_model="claude-haiku-5-5",
        keys_url="https://console.anthropic.com/settings/keys"),
    "openrouter": Provider(
        name="openrouter", label="OpenRouter", key_env="OPENROUTER_API_KEY",
        package="langchain-openai", default_model="openai/gpt-6-luna",
        keys_url="https://openrouter.ai/keys",
        base_url="https://openrouter.ai/api/v1"),
    "local": Provider(
        name="local", label="Local / OpenAI-compatible server", key_env="LLM_API_KEY",
        package="langchain-openai", default_model="local-model",
        keys_url="Ollama http://localhost:11434/v1 - LM Studio http://localhost:1234/v1"),
}


@dataclass(frozen=True)
class Candidate:
    """One usable entry of the chain: a provider plus the model it will call."""

    provider: Provider
    model: str


@dataclass(frozen=True)
class Problem:
    """One entry that cannot be used, with the reason."""

    name: str
    kind: str          # unknown_provider | missing_key | missing_base_url
    detail: str


@dataclass(frozen=True)
class ChainReport:
    entries: tuple[str, ...] = ()
    usable: tuple[Candidate, ...] = ()
    problems: tuple[Problem, ...] = ()
    states: tuple[str, ...] = field(default=())

    def label(self, candidate: Candidate) -> str:
        return f"{candidate.provider.name}:{candidate.model}"


@dataclass(frozen=True)
class LLMAnswer:
    """What came back, and which provider in the chain produced it."""

    answer: object
    provider: str
    model: str
    failures: tuple[str, ...] = ()


def _clean(name: str) -> str:
    return (os.getenv(name) or "").strip()


def selected_provider() -> str:
    """The single-provider switch (used when LLM_PROVIDERS is empty)."""
    return _clean("LLM_PROVIDER").lower()


def selected_model(provider: Provider, explicit: str | None = None) -> str:
    return explicit or _clean("LLM_MODEL") or provider.default_model


def timeout_seconds() -> float:
    raw = _clean("LLM_TIMEOUT_SECONDS")
    try:
        value = float(raw) if raw else DEFAULT_TIMEOUT_SECONDS
    except ValueError:
        return DEFAULT_TIMEOUT_SECONDS
    return value if value > 0 else DEFAULT_TIMEOUT_SECONDS


def _chain_entries() -> list[tuple[str, str | None]]:
    """``LLM_PROVIDERS`` split into (name, model) pairs, in the order written."""
    raw = _clean("LLM_PROVIDERS")
    if not raw:
        single = selected_provider()
        return [(single, None)] if single else []
    entries: list[tuple[str, str | None]] = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        name, sep, model = part.partition(":")
        entries.append((name.strip().lower(), model.strip() or None if sep else None))
    return entries


def _base_url(provider: Provider) -> str:
    """LLM_BASE_URL is the local server's address; other providers keep their own.

    Applying it to every provider would send, say, ``openai`` to an Ollama port
    whenever a chain mixes a cloud provider with a local one.
    """
    if provider.name == "local":
        return _clean("LLM_BASE_URL")
    return provider.base_url or ""


def _problem_for(provider: Provider) -> Problem | None:
    if provider.name == "local":
        if not _base_url(provider):
            return Problem(provider.name, "missing_base_url", "LLM_BASE_URL")
        return None
    if not _clean(provider.key_env):
        return Problem(provider.name, "missing_key", provider.key_env)
    return None


def chain_report() -> ChainReport:
    """Resolve ``LLM_PROVIDERS`` into usable entries, in order, plus the rest."""
    entries = _chain_entries()
    usable: list[Candidate] = []
    problems: list[Problem] = []
    states: list[str] = []
    labels: list[str] = []
    for name, explicit in entries:
        labels.append(name)
        provider = PROVIDERS.get(name)
        if provider is None:
            problems.append(Problem(name, "unknown_provider", name))
            states.append(f"{name} unknown")
            continue
        problem = _problem_for(provider)
        if problem is not None:
            problems.append(problem)
            states.append(f"{name} {problem.kind} ({problem.detail})")
            continue
        model = selected_model(provider, explicit)
        usable.append(Candidate(provider, model))
        states.append(f"{name} ready ({model})")
    return ChainReport(tuple(labels), tuple(usable), tuple(problems), tuple(states))


def provider_status() -> dict[str, str]:
    """A flat, JSON-friendly view for /health/integrations."""
    report = chain_report()
    if not report.entries:
        return {"llm": "not_selected", "llm_provider": "", "llm_model": "",
                "llm_providers": "", "llm_chain": ""}

    chain = " -> ".join(report.states)
    if report.usable:
        first = report.usable[0]
        return {
            "llm": "configured",
            "llm_provider": first.provider.name,
            "llm_model": first.model,
            "llm_providers": ",".join(c.provider.name for c in report.usable),
            "llm_chain": chain,
        }

    kinds = {p.kind for p in report.problems}
    if kinds == {"unknown_provider"}:
        state = "unknown_provider: " + ", ".join(p.name for p in report.problems)
    elif "missing_key" in kinds:
        keys = [p.detail for p in report.problems if p.kind == "missing_key"]
        state = "missing_key: " + ", ".join(keys)
    else:
        state = "missing_base_url: LLM_BASE_URL"
    return {
        "llm": state,
        "llm_provider": report.entries[0] if report.entries else "",
        "llm_model": "",
        "llm_providers": "",
        "llm_chain": chain,
    }


def _no_provider_message(report: ChainReport) -> str:
    if not report.entries:
        return ("No model provider is configured. Put LLM_PROVIDERS=gemini in the "
                ".env file at the project root (or LLM_PROVIDER=gemini), or set "
                "RETRIEVAL_BACKEND=lexical to answer without a model.")
    reasons = "; ".join(f"{p.name}: {_problem_text(p)}" for p in report.problems)
    return (f"No provider in the chain can be used ({reasons}). Fill the key in the "
            ".env file at the project root, or set RETRIEVAL_BACKEND=lexical to "
            "answer without a model.")


def _problem_text(problem: Problem) -> str:
    if problem.kind == "missing_key":
        return f"{problem.detail} is empty"
    if problem.kind == "missing_base_url":
        return "LLM_BASE_URL is empty (needed for a local server)"
    return f"'{problem.name}' is not a known provider"


def get_llm():
    """Build the first usable provider in the chain, or raise with a reason."""
    report = chain_report()
    if not report.usable:
        raise ProviderConfigError(_no_provider_message(report))
    return _build_model(report.usable[0])


def _build_model(candidate: Candidate):
    """Instantiate the chat model for one candidate. Raises on any problem."""
    provider = candidate.provider
    name = provider.name
    model = candidate.model
    base_url = _base_url(provider)
    api_key = _clean(provider.key_env)
    if name == "local":
        api_key = api_key or "not-needed"

    common: dict[str, object] = {"model": model, "temperature": 0, "timeout": timeout_seconds()}

    def build(extra: dict[str, object]):
        if name == "gemini":
            from langchain_google_genai import ChatGoogleGenerativeAI
            return ChatGoogleGenerativeAI(google_api_key=api_key, **extra)
        if name == "groq":
            from langchain_groq import ChatGroq
            return ChatGroq(api_key=api_key, **extra)
        if name == "anthropic":
            from langchain_anthropic import ChatAnthropic
            return ChatAnthropic(api_key=api_key, **extra)
        from langchain_openai import ChatOpenAI
        kwargs = dict(extra)
        kwargs["api_key"] = api_key
        if base_url:
            kwargs["base_url"] = base_url
        return ChatOpenAI(**kwargs)

    try:
        return build(common)
    except ImportError as exc:
        raise ProviderConfigError(
            f"{name} needs the package {provider.package} ({exc}). "
            f"Install it with: pip install {provider.package}") from exc
    except TypeError as exc:
        # An older client that does not accept ``timeout``: drop it rather than
        # making a working provider look broken.
        if "timeout" not in str(exc):
            raise
        common.pop("timeout", None)
        return build(common)


def invoke_with_fallback(prompt) -> LLMAnswer:
    """Ask the chain in order; the first provider that answers wins.

    A provider is skipped before the call when it has no key (or no base URL for
    a local server). During the call, any error, timeout or missing package moves
    on to the next entry. Only an exhausted chain raises, and that error names
    every provider that was tried and why it failed.
    """
    report = chain_report()
    if not report.usable:
        raise ProviderConfigError(_no_provider_message(report))

    failures: list[str] = []
    for candidate in report.usable:
        label = f"{candidate.provider.name} ({candidate.model})"
        try:
            answer = _build_model(candidate).invoke(prompt)
        except Exception as exc:  # noqa: BLE001 - any failure moves to the next
            failures.append(f"{label}: {type(exc).__name__}: {exc}")
            continue
        return LLMAnswer(answer=answer, provider=candidate.provider.name,
                         model=candidate.model, failures=tuple(failures))

    raise ProviderChainError(
        "Every provider in the chain failed: " + " | ".join(failures)
        + ". Add another provider to LLM_PROVIDERS in the .env file, or set "
        "RETRIEVAL_BACKEND=lexical to answer without a model.")
