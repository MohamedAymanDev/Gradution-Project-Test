"""Authentication endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from backend.app.config import settings
from backend.app.db import get_user_by_email
from backend.app.errors import ApiError
from backend.app.models import LoginRequest, TokenResponse, UserOut
from backend.app.security import CurrentUser, get_current_user, issue_token, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])


def _public(user: dict) -> UserOut:
    return UserOut(
        id=user["id"], email=user["email"], full_name=user["full_name"],
        name=user["full_name"],
        role=user["role"], department=user["department"],
        clearance_level=user["clearance_level"],
    )


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest) -> TokenResponse:
    user = get_user_by_email(body.email)
    # Same error for unknown user and wrong password: do not leak which one.
    if user is None or not verify_password(body.password, user["password_hash"]):
        raise ApiError(401, "ERR_INVALID_CREDENTIALS", "Wrong email or password")
    return TokenResponse(
        access_token=issue_token(user),
        expires_in_minutes=settings.token_ttl_minutes,
        user=_public(user),
    )


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser = Depends(get_current_user)) -> UserOut:
    record = get_user_by_email(user.email)
    if record is None:
        raise ApiError(404, "ERR_USER_NOT_FOUND", "User no longer exists")
    return _public(record)
