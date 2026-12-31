"""OryxGate Live Fleet PIREP responses (``/pireps/fleet``).

Infinite Flight data: hold it in memory only. Never store, log or export it.
"""

from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel


class FleetPirepPilot(BaseModel):
    if_user_id: str
    pilot_id: int | None = None
    callsign: str | None = None
    name: str | None = None
    flight_time: str
    multiplier: str
    status: str
    similar_pirep: bool = False


class FleetPirepFlight(BaseModel):
    aircraft_id: str
    flight_id: str
    registration: str
    departure: str | None = None
    arrival: str | None = None
    date: date
    arrived_at: datetime | None = None
    total_time: str
    blocker: str | None = None
    pilots: list[FleetPirepPilot]


class FleetPirepFlightsData(BaseModel):
    complete: bool = True
    lift_check_ok: bool = True
    flights: list[FleetPirepFlight]


class FleetPirepResult(BaseModel):
    pilot_id: int | None = None
    callsign: str | None = None
    status: str
    flight_time: str
    multiplier: str
    message: str | None = None


class FleetPirepFileData(BaseModel):
    results: list[FleetPirepResult]
