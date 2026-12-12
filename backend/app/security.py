"""Authentication and the role / clearance model.

* passwords: PBKDF2-HMAC-SHA256 with a per-user salt (stdlib only, no bcrypt
  wheel needed on the team's Windows machines).
* tokens: compact HMAC-signed tokens (`base64url(payload).base64url(sig)`),
  so the backend does not need a JWT library. Swap in PyJWT later without
  touching the routers: only `issue_token` / `decode_token` change.
* access control: three roles (admin, employee, visitor) plus a department and
  a clearance level 1-4, which is what the RAG layer filters on.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from dataclasses import dataclass

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from backend.app.config import settings
from backend.app.errors import ApiError

ROLES = ("admin", "employee", "visitor")
CLEARANCE_LEVELS = (1, 2, 3, 4)
DEPARTMENTS = ("company", "finance", "hr", "legal", "support", "executive")

# Department -> classification level a document created in it gets.
DEPARTMENT_LEVEL = {
    "company": 1,
    "support": 1,
    "hr": 2,
    "finance": 2,
    "legal": 3,
    "executive": 4,
}

PBKDF2_ROUNDS = 120_000


def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or base64.urlsafe_b64encode(os.urandom(16)).decode()
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), PBKDF2_ROUNDS)
    return f"pbkdf2_sha256${PBKDF2_ROUNDS}${salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algorithm, rounds, salt, expected = stored.split("$")
    except ValueError:
        return False
    if algorithm != "pbkdf2_sha256":
        return False
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), int(rounds))
    return hmac.compare_digest(digest.hex(), expected)


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _unb64(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def issue_token(user: dict, ttl_minutes: int | None = None) -> str:
    ttl = (ttl_minutes or settings.token_ttl_minutes) * 60
    payload = {
        "sub": user["id"],
        "email": user["email"],
        "role": user["role"],
        "department": user["department"],
        "clearance": user["clearance_level"],
        "exp": int(time.time()) + ttl,
    }
    body = _b64(json.dumps(payload, separators=(",", ":")).encode())
    signature = hmac.new(settings.secret_key.encode(), body.encode(), hashlib.sha256).digest()
    return f"{body}.{_b64(signature)}"


def decode_token(token: str) -> dict:
    try:
        body, signature = token.split(".")
    except ValueError as exc:
        raise ApiError(401, "ERR_TOKEN_INVALID", "Malformed token") from exc
    expected = hmac.new(settings.secret_key.encode(), body.encode(), hashlib.sha256).digest()
    if not hmac.compare_digest(_b64(expected), signature):
        raise ApiError(401, "ERR_TOKEN_INVALID", "Signature mismatch")
    payload = json.loads(_unb64(body))
    if payload.get("exp", 0) < time.time():
        raise ApiError(401, "ERR_TOKEN_EXPIRED", "Token expired")
    return payload


@dataclass
class CurrentUser:
    id: str
    email: str
    role: str
    department: str
    clearance_level: int

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    @property
    def is_visitor(self) -> bool:
        return self.role == "visitor"


# Declared so /docs shows the Authorize button and Swagger sends the header.
# auto_error=False keeps our own 401 envelope instead of FastAPI's {"detail": ...}.
bearer_scheme = HTTPBearer(
    auto_error=False,
    description=(
        "Paste the access_token returned by POST /auth/login (no 'Bearer ' prefix). "
        "Swagger adds the Authorization header to every locked route."
    ),
)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> CurrentUser:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise ApiError(401, "ERR_UNAUTHENTICATED", "Missing bearer token")
    payload = decode_token(credentials.credentials.strip())
    return CurrentUser(
        id=payload["sub"],
        email=payload["email"],
        role=payload["role"],
        department=payload["department"],
        clearance_level=int(payload["clearance"]),
    )


def require_roles(*roles: str):
    """Dependency factory: only the listed roles may call the route."""

    def dependency(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if roles and user.role not in roles:
            raise ApiError(403, "ERR_FORBIDDEN",
                           f"Role '{user.role}' cannot use this endpoint",
                           f"allowed roles: {', '.join(roles)}")
        return user

    return dependency


require_admin = require_roles("admin")
require_staff = require_roles("admin", "employee")
current_user = Depends(get_current_user)
