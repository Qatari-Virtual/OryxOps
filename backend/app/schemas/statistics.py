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
