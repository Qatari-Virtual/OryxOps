"""OryxGate flight-log responses (``/fleet/flights``, ``/fleet/aircraft/{reg}/flights``).

Infinite Flight data: hold it in memory only. Never store, log or export it.
Usernames are deliberately not modelled; pilots are matched by user id.
"""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel


class FlightLogCrew(BaseModel):
    user_id: str


class FlightLogPilotTime(BaseModel):
    user_id: str
    flight_time_seconds: float = 0


class FlightLogFlight(BaseModel):
    # Null for a leg that never took off (the gateway sends it that way).
    flight_id: str | None = None
    callsign: str | None = None
    origin_icao: str | None = None
    destination_icao: str | None = None
    actual_departure_utc: datetime | None = None
    actual_arrival_utc: datetime | None = None
    status: str | None = None
    flight_time_minutes: float | None = None
    crew: list[FlightLogCrew] = []
    pilot_flight_times: list[FlightLogPilotTime] = []


class FleetLogAircraft(BaseModel):
    aircraft_id: str
    # Null is possible; such an airframe matches no fleet aircraft.
    registration: str | None = None
    fetched_at: datetime
    flights: list[FlightLogFlight] = []


class FleetLogMissingAircraft(BaseModel):
    aircraft_id: str
    registration: str | None = None
    reason: str


class FleetFlightsData(BaseModel):
    since: datetime
    complete: bool
    oldest_fetched_at: datetime | None = None
    aircraft: list[FleetLogAircraft]
    missing_aircraft: list[FleetLogMissingAircraft] = []


class AircraftFlightLogData(BaseModel):
    aircraft_id: str
    registration: str
    page: int
    page_size: int
    total_count: int
    total_pages: int
    fetched_at: datetime
    flights: list[FlightLogFlight]
