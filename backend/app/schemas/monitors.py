"""OryxGate monitor, alert and aircraft flight models (OryxGate issues 84 and 89).

Response fields are optional: the endpoints are not live yet, and an action that succeeded in
OryxGate must not fail here because a field is missing.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.telemetry import OryxGateMeta, OryxGateModel

MonitorType = Literal["takeoff", "stopped"]
MonitorLifecycle = Literal["monitoring", "warned", "claimed", "unassigned", "resolved"]


class MonitorData(OryxGateModel):
    """One takeoff timer or stopped flight watched by OryxGate."""

    # Discord IDs may arrive as numbers.
    model_config = ConfigDict(coerce_numbers_to_str=True)

    schedule_id: str | None = None
    monitor_type: str | None = None
    aircraft_id: str | None = None
    registration: str | None = None
    lifecycle: str | None = None
    timer_started_at: datetime | None = None
    parked_icao: str | None = None
    limit_hours: float | None = None
    warning_sent_at: datetime | None = None
    warning_attempts: int | None = None
    claim_user_id: str | None = None
    alert_channel_id: str | None = None
    alert_message_id: str | None = None
    updated_at: datetime | None = None


class MonitorsData(OryxGateModel):
    meta: OryxGateMeta | None = None
    count: int = 0
    monitors: list[MonitorData] = Field(default_factory=list)


class MonitorAck(BaseModel):
    """What was sent to Discord. Only the fields that are set reach OryxGate."""

    warning_sent_at: datetime | None = None
    warning_attempts: int | None = None
    alert_channel_id: str | None = None
    alert_message_id: str | None = None


class AircraftAlertData(OryxGateModel):
    aircraft_id: str | None = None
    registration: str | None = None
    status_text: str | None = None
    has_active_routes: bool | None = None
    route_alert_sent: bool | None = None
    updated_at: datetime | None = None


class AircraftAlertsData(OryxGateModel):
    meta: OryxGateMeta | None = None
    count: int = 0
    alerts: list[AircraftAlertData] = Field(default_factory=list)


class AircraftFlightsData(OryxGateModel):
    """Recent flights of one aircraft, as Infinite Flight v3 returns them."""

    aircraft_id: str | None = None
    registration: str | None = None
    count: int = 0
    flights: list[dict[str, object]] = Field(default_factory=list)
