"""The signed-in pilot's completed flights and their PIREPs (TASK-7.25).

The rules live in OryxGate. This only says who is asking and adds what the page
shows. Nothing here is cached, stored or logged (Infinite Flight data rules).
"""

from __future__ import annotations

from pydantic import BaseModel

from app.models.live_models import Pilot
from app.schemas.fleet_pirep import FleetPirepFileData, FleetPirepFlight, FleetPirepPilot
from app.services.my_assignment import _airports
from app.services.oryxgate import OryxGateClient


class PirepPilotOut(BaseModel):
    is_you: bool
    callsign: str | None
    name: str | None
    flight_time: str
    multiplier: str
    status: str
    similar_pirep: bool


class PirepFlightOut(BaseModel):
    aircraft_id: str
    flight_id: str
    registration: str
    departure: str | None
    departure_city: str | None
    departure_country: str | None
    arrival: str | None
    arrival_city: str | None
    arrival_country: str | None
    date: str
    total_time: str
    blocker: str | None
    pilots: list[PirepPilotOut]


class PirepFlightsResponse(BaseModel):
    linked: bool
    complete: bool = True
    lift_check_ok: bool = True
    flights: list[PirepFlightOut] = []


class FilePirepRequest(BaseModel):
    aircraft_id: str
    flight_id: str


def _pilot_out(pilot: FleetPirepPilot, if_user_id: str) -> PirepPilotOut:
    return PirepPilotOut(
        is_you=pilot.if_user_id.lower() == if_user_id.lower(),
        callsign=pilot.callsign,
        name=pilot.name,
        flight_time=pilot.flight_time,
        multiplier=pilot.multiplier,
        status=pilot.status,
        similar_pirep=pilot.similar_pirep,
    )


def _flight_out(flight: FleetPirepFlight, if_user_id: str) -> PirepFlightOut:
    airports = _airports()
    origin = airports.get((flight.departure or "").upper(), (None, None))
    destination = airports.get((flight.arrival or "").upper(), (None, None))
    return PirepFlightOut(
        aircraft_id=flight.aircraft_id,
        flight_id=flight.flight_id,
        registration=flight.registration,
        departure=flight.departure,
        departure_city=origin[0],
        departure_country=origin[1],
        arrival=flight.arrival,
        arrival_city=destination[0],
        arrival_country=destination[1],
        date=flight.date.isoformat(),
        total_time=flight.total_time,
        blocker=flight.blocker,
        pilots=[_pilot_out(pilot, if_user_id) for pilot in flight.pilots],
    )


async def get_pirep_flights(oryxgate: OryxGateClient, pilot: Pilot) -> PirepFlightsResponse:
    if_user_id = (pilot.ifuserid or "").strip()
    if not if_user_id:
        return PirepFlightsResponse(linked=False)
    data = await oryxgate.get_fleet_pirep_flights(if_user_id)
    return PirepFlightsResponse(
        linked=True,
        complete=data.complete,
        lift_check_ok=data.lift_check_ok,
        flights=[_flight_out(flight, if_user_id) for flight in data.flights],
    )


async def file_pirep(
    oryxgate: OryxGateClient, pilot: Pilot, body: FilePirepRequest
) -> FleetPirepFileData:
    return await oryxgate.file_fleet_pirep(
        if_user_id=(pilot.ifuserid or "").strip(),
        aircraft_id=body.aircraft_id,
        flight_id=body.flight_id,
    )
