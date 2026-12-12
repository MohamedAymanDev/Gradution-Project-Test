from agents.contracts import AgentRequest, AgentResponse
from agents.supervisor import Supervisor


def test_request_defaults_match_contract():
    request = AgentRequest(user_query="hello")
    assert request.target_agent == "supervisor"
    assert request.task_id and request.session_id


def test_unknown_agent_returns_contract_error():
    response = Supervisor().run(AgentRequest(user_query="x", target_agent="nope"))
    assert response.status == "failed"
    assert response.error is not None
    assert response.error.error_code == "ERR_UNKNOWN_AGENT"


def test_response_is_serialisable():
    response = Supervisor().run(AgentRequest(user_query="what is the travel limit?"))
    payload = response.model_dump()
    assert set(AgentResponse.model_fields) <= set(payload)
    assert isinstance(payload["execution_time_ms"], int)
