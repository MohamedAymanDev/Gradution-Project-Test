"""The provider switch: selection, missing keys, and loud failures."""

from __future__ import annotations

import pytest

from rag.llm import PROVIDERS, ProviderConfigError, get_llm, provider_status


def test_registry_has_every_promised_provider():
    assert {"gemini", "openai", "groq", "anthropic", "openrouter", "local"} <= set(PROVIDERS)


def test_no_provider_selected_is_reported_not_crashed(monkeypatch):
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    status = provider_status()
    assert status["llm"] == "not_selected"


def test_missing_key_names_the_variable(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "groq")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    assert provider_status()["llm"] == "missing_key: GROQ_API_KEY"
    with pytest.raises(ProviderConfigError) as err:
        get_llm()
    assert "GROQ_API_KEY" in str(err.value)
    assert "RETRIEVAL_BACKEND=lexical" in str(err.value)


def test_unknown_provider_is_rejected(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "skynet")
    assert provider_status()["llm"].startswith("unknown_provider")
    with pytest.raises(ProviderConfigError):
        get_llm()


def test_model_override_is_used(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "openai")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-not-a-real-key")
    monkeypatch.setenv("LLM_MODEL", "gpt-4o")
    status = provider_status()
    assert status["llm"] == "configured"
    assert status["llm_model"] == "gpt-4o"


def test_local_provider_needs_a_base_url(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "local")
    monkeypatch.delenv("LLM_BASE_URL", raising=False)
    assert provider_status()["llm"] == "missing_base_url: LLM_BASE_URL"
    with pytest.raises(ProviderConfigError):
        get_llm()


def test_query_fails_loudly_when_the_chosen_provider_has_no_key(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "groq")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setenv("RETRIEVAL_BACKEND", "auto")
    from agents import AgentRequest, handle  # noqa: PLC0415

    response = handle(AgentRequest(
        user_query="how many annual leave days do full-time employees get?",
        payload={"question": "how many annual leave days do full-time employees get?"},
    ))
    retrieval = response.result["findings"]["retrieval"]
    assert retrieval["status"] == "llm_config_error"
    assert "GROQ_API_KEY" in retrieval["answer"]


def test_lexical_mode_is_still_available_when_asked_for(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "groq")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setenv("RETRIEVAL_BACKEND", "lexical")
    from agents import AgentRequest, handle  # noqa: PLC0415

    response = handle(AgentRequest(
        user_query="how many annual leave days do full-time employees get?",
        payload={"question": "how many annual leave days do full-time employees get?"},
    ))
    retrieval = response.result["findings"]["retrieval"]
    assert retrieval["backend"] == "lexical"
    assert retrieval["status"] in {"success", "no_relevant_chunks"}
