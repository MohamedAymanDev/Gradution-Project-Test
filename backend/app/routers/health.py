"""Liveness and integration status."""

from __future__ import annotations

from fastapi import APIRouter

from backend.app.adapters import integration_status
from backend.app.models import HealthOut

router = APIRouter(tags=["health"])
VERSION = "0.1.0"


@router.get("/health", response_model=HealthOut)
def health() -> HealthOut:
    return HealthOut(status="ok", version=VERSION, integrations={})


@router.get("/health/integrations", response_model=HealthOut)
def integrations() -> HealthOut:
    return HealthOut(status="ok", version=VERSION, integrations=integration_status())
