"""Response models for the staff statistics API (TASK-8.4, part of #190)."""

from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel


class PeriodWindow(BaseModel):
    label: str
    start: date
    end: date


class FiltersEcho(BaseModel):
    aircraft_type_id: int | None = None
    airport: str | None = None
    operation: str
    codeshare: str
    order_by: str | None = None


class StatsEnvelopeBase(BaseModel):
    source: str
    source_label: str
    data_starts_on: date | None = None
    complete: bool
    fetched_at: datetime | None = None
    hours_unit: str
    hours_note: str
    period: PeriodWindow
    previous_period: PeriodWindow
    filters: FiltersEcho
    page: int
    page_size: int
    total: int
    total_pages: int


class RouteRankingItem(BaseModel):
    departure: str
    arrival: str
    flights: int
    #: Of ``flights``, those flown from ``arrival`` back to ``departure``.
    return_flights: int
    credited_hours: float
    pilots: int
    prev_flights: int
    prev_credited_hours: float
    prev_pilots: int
    scheduled: bool
    codeshare: bool
    route_ids: list[int]
    route_numbers: list[str]


class RouteRankingEnvelope(StatsEnvelopeBase):
    items: list[RouteRankingItem]


class RouteGapItem(BaseModel):
    route_id: int
    fltnum: str | None = None
    departure: str
    arrival: str
    codeshare: bool
    flights: int
    credited_hours: float
    pilots: int
    prev_flights: int
    prev_credited_hours: float
    ever_flown: bool


class RouteGapsEnvelope(StatsEnvelopeBase):
    items: list[RouteGapItem]


class FlightsPerDayItem(BaseModel):
    date: date
    flights: int
    credited_hours: float
    pilots: int
    prev_flights: int
    prev_credited_hours: float


class FlightsPerDayEnvelope(StatsEnvelopeBase):
    items: list[FlightsPerDayItem]


class PilotLeaderboardItem(BaseModel):
    pilot_id: int
    callsign: str | None = None
    name: str | None = None
    flights: int
    credited_hours: float
    routes: int
    aircraft_types: int
    prev_flights: int
    prev_credited_hours: float
    newly_active: bool


class PilotLeaderboardEnvelope(StatsEnvelopeBase):
    items: list[PilotLeaderboardItem]


class AircraftUtilisationItem(BaseModel):
    aircraft_id: int
    registration: str
    aircraft_type_id: int
    aircraft_type_icao: str | None = None
    aircraft_type_name: str | None = None
    flights: int
    credited_hours: float
    pilots: int
    days_flown: int
    days_idle: int
    prev_flights: int
    prev_credited_hours: float


class UnmatchedPireps(BaseModel):
    flights: int
    credited_hours: float


class AircraftUtilisationEnvelope(StatsEnvelopeBase):
    items: list[AircraftUtilisationItem]
    unmatched: UnmatchedPireps | None = None


# ---------------------------------------------------------------------------
# Infinite Flight flight-log source: block hours, completeness, expiry
# ---------------------------------------------------------------------------


class MissingAircraft(BaseModel):
    aircraft_id: str
    registration: str | None = None
    reason: str


class FlightLogEnvelopeBase(StatsEnvelopeBase):
    expires_at: datetime | None = None
    missing_aircraft: list[MissingAircraft]


class FlightLogRouteRankingItem(BaseModel):
    departure: str
    arrival: str
    flights: int
    #: Of ``flights``, those flown from ``arrival`` back to ``departure``.
    return_flights: int
    block_hours: float
    pilots: int
    #: null when the previous period was not fully read (see docs/staff-statistics-spec.md §8.4)
    prev_flights: int | None = None
    prev_block_hours: float | None = None
    prev_pilots: int | None = None
    scheduled: bool
    codeshare: bool
    route_ids: list[int]
    route_numbers: list[str]


class FlightLogRouteRankingEnvelope(FlightLogEnvelopeBase):
    items: list[FlightLogRouteRankingItem]


class FlightLogDayItem(BaseModel):
    date: date
    flights: int
    block_hours: float
    pilots: int
    aircraft: int
    prev_flights: int | None = None
    prev_block_hours: float | None = None


class FlightLogFlightsPerDayEnvelope(FlightLogEnvelopeBase):
    items: list[FlightLogDayItem]


class FlightLogLeaderboardItem(BaseModel):
    pilot_id: int
    callsign: str | None = None
    name: str | None = None
    flights: int
    block_hours: float
    routes: int
    aircraft_types: int
    prev_flights: int | None = None
    prev_block_hours: float | None = None
    newly_active: bool | None = None  # null when the previous period was not fully read


class FlightLogUnmatched(BaseModel):
    flights: int
    block_hours: float


class FlightLogUnmatchedPilots(FlightLogUnmatched):
    pilots: int


class FlightLogLeaderboardEnvelope(FlightLogEnvelopeBase):
    items: list[FlightLogLeaderboardItem]
    unmatched: FlightLogUnmatchedPilots | None = None


class FlightLogAircraftBase(BaseModel):
    aircraft_id: int
    registration: str
    aircraft_type_id: int
    aircraft_type_icao: str | None = None
    aircraft_type_name: str | None = None
    #: False: the log was not read, so figures are null rather than zero.
    data_read: bool
    #: True: only the newest flights were read; figures are lower bounds.
    partial: bool


class FlightLogUtilisationItem(FlightLogAircraftBase):
    flights: int | None = None
    block_hours: float | None = None
    pilots: int | None = None
    days_flown: int | None = None
    days_idle: int | None = None
    prev_flights: int | None = None
    prev_block_hours: float | None = None


class FlightLogUtilisationEnvelope(FlightLogEnvelopeBase):
    items: list[FlightLogUtilisationItem]
    unmatched: FlightLogUnmatched | None = None


class FlightLogAircraftDay(BaseModel):
    date: date
    flights: int | None = None  # null before the oldest flight read for a partial aircraft
    block_hours: float | None = None


class FlightLogAircraftByDayItem(FlightLogAircraftBase):
    days: list[FlightLogAircraftDay] | None = None


class FlightLogAircraftByDayEnvelope(FlightLogEnvelopeBase):
    items: list[FlightLogAircraftByDayItem]
    unmatched: FlightLogUnmatched | None = None


class FlightLogWeekdayHourItem(BaseModel):
    weekday: int  # 0 = Monday
    hour: int  # UTC
    departures: int
    arrivals: int
    prev_departures: int | None = None
    prev_arrivals: int | None = None


class FlightLogWeekdayHoursEnvelope(FlightLogEnvelopeBase):
    items: list[FlightLogWeekdayHourItem]
