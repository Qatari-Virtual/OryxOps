"""Fleet operations endpoints backed by OryxGate telemetry and local DB claims."""

from __future__ import annotations

from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.models.live_models import Pilot
from app.services.availability import AvailableFleetResponse, get_available_fleet
from app.services.oryxgate import OryxGateClient, OryxGateError, OryxGateTimeoutError

router = APIRouter(prefix="/v1/fleet", tags=["fleet-ops"])


async def get_oryxgate_client() -> AsyncIterator[OryxGateClient]:
    """Provide a request-scoped OryxGateClient instance."""
    async with OryxGateClient() as client:
        yield client


@router.get("/available", response_model=AvailableFleetResponse)
async def list_available_fleet(
    category: str | None = Query(default=None, description="Widebody, Narrowbody, or Cargo"),
    search: str | None = Query(default=None, description="Filter by registration or ICAO code"),
    hub: str | None = Query(default=None, description="Filter by hub airport ICAO (e.g. OTHH)"),
    _pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> AvailableFleetResponse:
    """Return aircraft whose next scheduled route is unclaimed, plus recently released TOD airframes."""
    try:
        return await get_available_fleet(
            db,
            oryxgate,
            category=category,
            search=search,
            hub=hub,
        )
    except OryxGateTimeoutError as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=str(exc),
        ) from exc
    except OryxGateError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
