"""Fleet operations endpoints backed by OryxGate telemetry and local DB claims."""

from __future__ import annotations

from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.dependencies import get_current_pilot, get_current_staff
from app.models.live_models import Pilot
from app.schemas.fleet_pirep import FleetPirepFileData
from app.schemas.telemetry import RefreshData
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
from app.services.booking_limit import held_aircraft
from app.services.fleet_pirep import (
    FilePirepRequest,
    PirepFlightsResponse,
    file_pirep,
    get_pirep_flights,
)
from app.services.my_assignment import MyAssignmentResponse, get_my_assignment
from app.services.live_fleet import (
    FleetPathsResponse,
    LiveFleetResponse,
    get_fleet_paths,
    get_live_fleet_overview,
)
from app.services.oryxgate import OryxGateClient, OryxGateError, OryxGateTimeoutError

router = APIRouter(prefix="/v1/fleet", tags=["fleet-ops"])


class BookingLimitResponse(BaseModel):
    limit: int
    # Registrations that count towards it
    held: list[str]


async def get_oryxgate_client() -> AsyncIterator[OryxGateClient]:
    """Provide a request-scoped OryxGateClient instance."""
    async with OryxGateClient() as client:
        yield client


@router.get("/live", response_model=LiveFleetResponse)
async def list_live_fleet(
    pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> LiveFleetResponse:
    """Every airframe: where it is, how long for, and who holds its flights."""
    try:
        return await get_live_fleet_overview(db, oryxgate, pilot)
    except OryxGateTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except OryxGateError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.get("/paths", response_model=FleetPathsResponse)
async def list_fleet_paths(
    _pilot: Pilot = Depends(get_current_pilot),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> FleetPathsResponse:
    """Where every airborne aircraft is planning to go."""
    try:
        return await get_fleet_paths(oryxgate)
    except OryxGateTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except OryxGateError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.post("/refresh", response_model=RefreshData)
async def refresh_live_fleet(
    _staff: Pilot = Depends(get_current_staff),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> RefreshData:
    """Staff only: have OryxGate read Infinite Flight again."""
    try:
        return await oryxgate.refresh_fleet()
    except OryxGateTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except OryxGateError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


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


@router.get("/booking-limit", response_model=BookingLimitResponse)
async def read_booking_limit(
    pilot: Pilot = Depends(get_current_pilot),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> BookingLimitResponse:
    """How many aircraft the pilot may hold, and which ones they hold now."""
    try:
        data = await oryxgate.get_fleet_schedules(include_inactive=True)
    except OryxGateTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except OryxGateError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    held = held_aircraft(data.schedules, getattr(pilot, "ifuserid", None))
    return BookingLimitResponse(
        limit=settings.max_booked_aircraft, held=[aircraft.registration for aircraft in held]
    )


@router.get("/pireps", response_model=PirepFlightsResponse)
async def list_pirep_flights(
    pilot: Pilot = Depends(get_current_pilot),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> PirepFlightsResponse:
    """The pilot's completed flights and what would be filed for them."""
    try:
        return await get_pirep_flights(oryxgate, pilot)
    except OryxGateTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except OryxGateError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.post("/pireps", response_model=FleetPirepFileData)
async def file_fleet_pirep(
    body: FilePirepRequest,
    pilot: Pilot = Depends(get_current_pilot),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> FleetPirepFileData:
    """File a completed flight the pilot was on."""
    if not (pilot.ifuserid or "").strip():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Link your Infinite Flight account first."
        )
    try:
        return await file_pirep(oryxgate, pilot, body)
    except OryxGateTimeoutError as exc:
        # It may still have gone through; the list says which.
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except OryxGateError as exc:
        refused = exc.status_code in (403, 404, 422, 503)
        raise HTTPException(
            status_code=exc.status_code if refused else status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc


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
        return await claim_round_trip(db, oryxgate, pilot, aircraft_id, payload.schedule_ids)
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
