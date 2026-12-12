def test_health_is_public(client):
    body = client.get("/health").json()
    assert body["status"] == "ok"


def test_login_returns_token_and_user(client):
    response = client.post("/auth/login",
                           json={"email": "admin@agentica.com", "password": "Admin123!"})
    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["role"] == "admin"
    assert body["user"]["clearance_level"] == 4


def test_wrong_password_is_rejected_with_contract_error(client):
    response = client.post("/auth/login",
                           json={"email": "admin@agentica.com", "password": "nope"})
    assert response.status_code == 401
    body = response.json()
    assert body["error_code"] == "ERR_INVALID_CREDENTIALS"
    assert set(body) == {"error_code", "message", "details", "timestamp"}


def test_me_requires_a_token(client):
    assert client.get("/auth/me").status_code == 401


def test_me_returns_the_caller(client, finance_headers):
    body = client.get("/auth/me", headers=finance_headers).json()
    assert body["email"] == "finance@agentica.com"
    assert body["department"] == "finance"


def test_invalid_email_is_a_validation_error(client):
    response = client.post("/auth/login", json={"email": "not-an-email", "password": "x"})
    assert response.status_code == 422
    assert response.json()["error_code"] == "ERR_VALIDATION"
