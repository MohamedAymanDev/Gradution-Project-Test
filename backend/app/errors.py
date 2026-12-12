"""One error shape for the whole API (CONTRACTS.md section 4)."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel


class ErrorResponse(BaseModel):
    error_code: str
    message: str
    details: str = ""
    timestamp: str


class ApiError(Exception):
    """Raise anywhere in the app; the handler renders ErrorResponse."""

    def __init__(self, status_code: int, error_code: str, message: str,
                 details: str = "") -> None:
        super().__init__(message)
        self.status_code = status_code
        self.error_code = error_code
        self.message = message
        self.details = details


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


async def api_error_handler(_: Request, exc: ApiError) -> JSONResponse:
    body = ErrorResponse(error_code=exc.error_code, message=exc.message,
                         details=exc.details, timestamp=_now())
    return JSONResponse(status_code=exc.status_code, content=body.model_dump())


async def validation_error_handler(_: Request, exc: Exception) -> JSONResponse:
    body = ErrorResponse(error_code="ERR_VALIDATION", message="Request validation failed",
                         details=str(exc), timestamp=_now())
    return JSONResponse(status_code=422, content=body.model_dump())


async def unhandled_error_handler(_: Request, exc: Exception) -> JSONResponse:
    body = ErrorResponse(error_code="ERR_INTERNAL", message="Internal server error",
                         details=str(exc), timestamp=_now())
    return JSONResponse(status_code=500, content=body.model_dump())
