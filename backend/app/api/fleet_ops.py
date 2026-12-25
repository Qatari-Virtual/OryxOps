"""Fleet operations endpoints backed by OryxGate telemetry and local DB claims."""

from __future__ import annotations

from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.models.live_models import Pilot
from app.services.assignment import (
    ClaimAirframeRequest,
    ClaimAirframeResponse,
    ReleaseAirframeRequest,
    ReleaseAirframeResponse,
    claim_airframe,
    claim_round_trip,
    take_over_flight,
    release_airframe,
)
from app.services.my_assignment import MyAssignmentResponse, get_my_assignment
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


@router.get("/my-assignment", response_model=MyAssignmentResponse)
async def read_my_assignment(
    pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> MyAssignmentResponse:
    """Return the pilot's live Infinite Flight crew assignment via OryxGate."""
    try:
        return await get_my_assignment(db, oryxgate, pilot)
    except OryxGateTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except OryxGateError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.post("/{aircraft_id}/takeover", response_model=ClaimAirframeResponse)
async def take_over_fleet_flight(
    aircraft_id: str,
    pilot: Pilot = Depends(get_current_pilot),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> ClaimAirframeResponse:
    """Take over a flight that has been stopped in the air for 6 hours."""
    return await take_over_flight(oryxgate, pilot, aircraft_id)


@router.post("/{aircraft_id}/claim", response_model=ClaimAirframeResponse)
async def claim_fleet_airframe(
    aircraft_id: str,
    body: ClaimAirframeRequest | None = None,
    pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> ClaimAirframeResponse:
    """Atomically claim an airframe in the local DB and OryxGate."""
    payload = body or ClaimAirframeRequest()
    if payload.schedule_ids:
        return await claim_round_trip(oryxgate, pilot, aircraft_id, payload.schedule_ids)
    return await claim_airframe(
        db,
        oryxgate,
        pilot,
        aircraft_id,
        schedule_id=payload.schedule_id,
        callsign=payload.callsign,
        origin_icao=payload.origin_icao,
        destination_icao=payload.destination_icao,
    )


@router.post("/{aircraft_id}/release", response_model=ReleaseAirframeResponse)
async def release_fleet_airframe(
    aircraft_id: str,
    body: ReleaseAirframeRequest | None = None,
    pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> ReleaseAirframeResponse:
    """Release an airframe in OryxGate and clear the local DB lock/booking."""
    payload = body or ReleaseAirframeRequest()
    return await release_airframe(
        db,
        oryxgate,
        pilot,
        aircraft_id,
        schedule_id=payload.schedule_id,
        reason=payload.reason,
    )
