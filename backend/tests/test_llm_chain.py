"""The provider chain: order, fallback, and what happens when it is exhausted."""

from __future__ import annotations

import pytest

from rag import llm
from rag.llm import (
    ProviderChainError,
    ProviderConfigError,
    chain_report,
    invoke_with_fallback,
    provider_status,
)

ENV_NAMES = (
    "LLM_PROVIDERS", "LLM_PROVIDER", "LLM_MODEL", "LLM_TIMEOUT_SECONDS",
    "LLM_BASE_URL", "LLM_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY",
    "GROQ_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY",
)


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ENV_NAMES:
        monkeypatch.delenv(name, raising=False)


class FakeAnswer:
    def __init__(self, text: str) -> None:
        self.content = text


class FakeModel:
    """Stands in for a chat model; the failure is chosen by the provider name."""

    def __init__(self, label: str, mode: str) -> None:
        self.label = label
        self.mode = mode
        self.prompts: list[object] = []

    def invoke(self, prompt):
        self.prompts.append(prompt)
        if self.mode == "raise":
            raise RuntimeError(f"{self.label} is down")
        if self.mode == "timeout":
            raise TimeoutError(f"{self.label} timed out")
        return FakeAnswer(f"answer from {self.label}")


@pytest.fixture
def builder(monkeypatch):
    """Replace model construction so no provider package is needed."""
    calls: list[str] = []
    modes: dict[str, str] = {}

    def fake_build(candidate):
        label = f"{candidate.provider.name}:{candidate.model}"
        calls.append(label)
        return FakeModel(label, modes.get(candidate.provider.name, "ok"))

    monkeypatch.setattr(llm, "_build_model", fake_build)
    return type("Builder", (), {"calls": calls, "modes": modes})


def _keys(monkeypatch, *names: str) -> None:
    for name in names:
        monkeypatch.setenv(f"{name.upper()}_API_KEY", f"fake-{name}-key")


def test_chain_order_is_kept(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDERS", "gemini, groq , openai")
    _keys(monkeypatch, "gemini", "groq", "openai")
    report = chain_report()
    assert [c.provider.name for c in report.usable] == ["gemini", "groq", "openai"]
    assert provider_status()["llm"] == "configured"
    assert provider_status()["llm_providers"] == "gemini,groq,openai"
    assert provider_status()["llm_provider"] == "gemini"


def test_per_provider_model_and_global_override(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDERS", "gemini:gemini-x,groq")
    monkeypatch.setenv("LLM_MODEL", "global-model")
    _keys(monkeypatch, "gemini", "groq")
    report = chain_report()
    assert [c.model for c in report.usable] == ["gemini-x", "global-model"]


def test_entry_without_a_model_uses_the_provider_default(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDERS", "groq")
    _keys(monkeypatch, "groq")
    assert chain_report().usable[0].model == llm.PROVIDERS["groq"].default_model


def test_first_provider_fails_and_the_second_answers(monkeypatch, builder):
    monkeypatch.setenv("LLM_PROVIDERS", "gemini,groq")
    _keys(monkeypatch, "gemini", "groq")
    builder.modes["gemini"] = "raise"

    result = invoke_with_fallback("how many annual leave days?")

    assert result.provider == "groq"
    assert result.answer.content == "answer from groq:openai/gpt-oss-120b"
    assert builder.calls == [
        "gemini:gemini-3.5-flash-lite",
        "groq:openai/gpt-oss-120b",
    ]
    assert len(result.failures) == 1
    assert "gemini" in result.failures[0] and "is down" in result.failures[0]


def test_a_timeout_moves_to_the_next_provider(monkeypatch, builder):
    monkeypatch.setenv("LLM_PROVIDERS", "openai,groq")
    _keys(monkeypatch, "openai", "groq")
    builder.modes["openai"] = "timeout"

    result = invoke_with_fallback("question")

    assert result.provider == "groq"
    assert "TimeoutError" in result.failures[0]


def test_provider_without_a_key_is_skipped_before_the_call(monkeypatch, builder):
    monkeypatch.setenv("LLM_PROVIDERS", "gemini,groq")
    _keys(monkeypatch, "groq")

    result = invoke_with_fallback("question")

    assert builder.calls == ["groq:openai/gpt-oss-120b"]
    assert result.provider == "groq"


def test_no_keys_at_all_is_loud_and_names_both(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDERS", "gemini,groq")
    status = provider_status()
    assert status["llm"] == "missing_key: GEMINI_API_KEY, GROQ_API_KEY"
    assert "gemini missing_key" in status["llm_chain"]
    assert "groq missing_key" in status["llm_chain"]
    with pytest.raises(ProviderConfigError) as err:
        invoke_with_fallback("question")
    message = str(err.value)
    assert "GEMINI_API_KEY" in message and "GROQ_API_KEY" in message
    assert "RETRIEVAL_BACKEND=lexical" in message


def test_exhausted_chain_names_every_failure(monkeypatch, builder):
    monkeypatch.setenv("LLM_PROVIDERS", "gemini,groq")
    _keys(monkeypatch, "gemini", "groq")
    builder.modes["gemini"] = "raise"
    builder.modes["groq"] = "timeout"

    with pytest.raises(ProviderChainError) as err:
        invoke_with_fallback("question")

    message = str(err.value)
    assert "gemini" in message and "is down" in message
    assert "groq" in message and "timed out" in message
    assert builder.calls == [
        "gemini:gemini-3.5-flash-lite",
        "groq:openai/gpt-oss-120b",
    ]


def test_exhausted_chain_error_is_also_a_config_error(monkeypatch, builder):
    """rag_agent reports ProviderConfigError loudly; the chain error must match."""
    monkeypatch.setenv("LLM_PROVIDERS", "groq")
    _keys(monkeypatch, "groq")
    builder.modes["groq"] = "raise"
    with pytest.raises(ProviderConfigError):
        invoke_with_fallback("question")


def test_single_provider_variable_still_works(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "groq")
    _keys(monkeypatch, "groq")
    assert provider_status()["llm"] == "configured"
    assert [c.provider.name for c in chain_report().usable] == ["groq"]


def test_llm_providers_wins_over_the_single_variable(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("LLM_PROVIDERS", "groq")
    _keys(monkeypatch, "gemini", "groq")
    assert [c.provider.name for c in chain_report().usable] == ["groq"]


def test_unknown_entry_is_reported_and_the_rest_still_works(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDERS", "skynet,groq")
    _keys(monkeypatch, "groq")
    report = chain_report()
    assert [p.name for p in report.problems] == ["skynet"]
    assert report.problems[0].kind == "unknown_provider"
    assert provider_status()["llm"] == "configured"
    assert "skynet unknown" in provider_status()["llm_chain"]


def test_a_chain_of_only_unknown_names_is_rejected(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDERS", "skynet,hal9000")
    assert provider_status()["llm"].startswith("unknown_provider")
    with pytest.raises(ProviderConfigError):
        invoke_with_fallback("question")


def test_empty_chain_is_not_selected(monkeypatch):
    assert provider_status()["llm"] == "not_selected"
    with pytest.raises(ProviderConfigError) as err:
        invoke_with_fallback("question")
    assert "LLM_PROVIDERS" in str(err.value)


def test_local_entry_needs_a_base_url(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDERS", "local,groq")
    _keys(monkeypatch, "groq")
    report = chain_report()
    assert [c.provider.name for c in report.usable] == ["groq"]
    assert report.problems[0].kind == "missing_base_url"


def test_timeout_default_and_override(monkeypatch):
    assert llm.timeout_seconds() == llm.DEFAULT_TIMEOUT_SECONDS
    monkeypatch.setenv("LLM_TIMEOUT_SECONDS", "12")
    assert llm.timeout_seconds() == 12.0
    monkeypatch.setenv("LLM_TIMEOUT_SECONDS", "nonsense")
    assert llm.timeout_seconds() == llm.DEFAULT_TIMEOUT_SECONDS
