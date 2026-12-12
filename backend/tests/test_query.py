import os


def test_query_returns_the_contract_shape(client, admin_headers):
    response = client.post("/query", headers=admin_headers,
                           json={"question": "What is the invoice approval limit?"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) >= {"task_id", "status", "answer", "sources", "confidence",
                         "agent", "execution_time_ms"}
    assert body["status"] in {"success", "failed", "requires_review"}


def test_unknown_domain_is_rejected(client, admin_headers):
    response = client.post("/query", headers=admin_headers,
                           json={"question": "anything", "domain": "marketing"})
    assert response.status_code == 400
    assert response.json()["error_code"] == "ERR_UNSUPPORTED_DOMAIN"


def test_query_is_logged_in_the_dashboard(client, admin_headers):
    before = client.get("/dashboard/summary", headers=admin_headers).json()["queries"]
    client.post("/query", headers=admin_headers, json={"question": "annual leave days"})
    after = client.get("/dashboard/summary", headers=admin_headers).json()["queries"]
    assert after == before + 1


def test_stub_mode_is_reported_when_p1_is_absent(client, admin_headers):
    """On this branch P1 is not present, so the adapter must say so honestly."""
    if os.getenv("AGENTICA_SUPERVISOR_BACKEND") == "stub":
        body = client.post("/query", headers=admin_headers,
                           json={"question": "anything"}).json()
        assert body["agent"] == "stub"
