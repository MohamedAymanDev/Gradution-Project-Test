import os
import sys
import tempfile
from pathlib import Path

_TMP = Path(tempfile.mkdtemp(prefix="agentica-test-"))
os.environ.setdefault("AGENTICA_DB_PATH", str(_TMP / "test.db"))
os.environ.setdefault("AGENTICA_UPLOAD_DIR", str(_TMP / "uploads"))
os.environ.setdefault("AGENTICA_SECRET_KEY", "test-secret-key")
os.environ.setdefault("AGENTICA_SUPERVISOR_BACKEND", "auto")

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from backend.app.main import create_app  # noqa: E402

USERS = {
    "admin": ("admin@agentica.com", "Admin123!"),
    "finance": ("finance@agentica.com", "Finance123!"),
}


@pytest.fixture(scope="session")
def client():
    app = create_app(seed=True)
    with TestClient(app) as test_client:
        yield test_client


def _login(client, who: str) -> str:
    email, password = USERS[who]
    response = client.post("/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


@pytest.fixture(scope="session")
def admin_headers(client):
    return {"Authorization": f"Bearer {_login(client, 'admin')}"}


@pytest.fixture(scope="session")
def finance_headers(client):
    return {"Authorization": f"Bearer {_login(client, 'finance')}"}


