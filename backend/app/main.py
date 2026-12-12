"""AGENTICA backend entry point (P3).

Run it with:

    uvicorn backend.app.main:app --reload

The OpenAPI docs are then at http://127.0.0.1:8000/docs.
"""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from backend.app.config import settings
from backend.app.db import init_db
from backend.app.errors import (
    ApiError,
    api_error_handler,
    unhandled_error_handler,
    validation_error_handler,
)
from backend.app.routers import auth, dashboard, documents, emails, health, query, records


def create_app(seed: bool = True) -> FastAPI:
    app = FastAPI(
        title="AGENTICA API",
        version=health.VERSION,
        description="Enterprise multi-agent platform: documents, retrieval and events.",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_exception_handler(ApiError, api_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
    app.add_exception_handler(Exception, unhandled_error_handler)

    for module in (health, auth, documents, query, dashboard, emails, records):
        app.include_router(module.router)

    init_db(seed=seed)
    return app


app = create_app()
