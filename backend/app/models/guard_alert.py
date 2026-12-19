"""SQLAlchemy models mapped to existing OryxOps/Oryxie guard tables in MySQL."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from sqlalchemy import Boolean, Column, DateTime, Integer, String, Text

from app.core.database import Base

GuardAlertType = Literal["stopped_at_tod", "takeoff_deadline_expired", "idle_parked"]


@dataclass(frozen=True)
class GuardAlert:
    """In-memory guard state representation backed by existing MySQL tables."""

    alert_type: GuardAlertType
    aircraft_id: str
    pilot_id: int | str | None
    escalates_at: datetime | None
    status: str


class StoppedFlightIncident(Base):
    __tablename__ = "if_stopped_flight_incidents"

    schedule_id = Column(String(64), primary_key=True)
    aircraft_id = Column(String(64), nullable=False)
    registration = Column(String(32), nullable=False)
    callsign = Column(String(64), nullable=False)
    origin_icao = Column(String(8), nullable=False)
    destination_icao = Column(String(8), nullable=False)
    original_crew_json = Column(Text, nullable=False)
    stopped_since = Column(DateTime, nullable=True)
    lifecycle = Column(String(16), nullable=False, default="monitoring")
    eta_warning_sent = Column(Boolean, nullable=False, default=False)
    one_hour_sent = Column(Boolean, nullable=False, default=False)
    two_hour_sent = Column(Boolean, nullable=False, default=False)
    three_hour_sent = Column(Boolean, nullable=False, default=False)
    four_hour_sent = Column(Boolean, nullable=False, default=False)
    claim_user_id = Column(String(64), nullable=True)
    alert_channel_id = Column(String(32), nullable=True)
    alert_message_id = Column(String(32), nullable=True)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    eta_warning_attempts = Column(Integer, nullable=False, default=0)
    eta_warning_last_attempt_at = Column(DateTime, nullable=True)


class GroundTakeoffMonitorState(Base):
    __tablename__ = "if_ground_takeoff_monitor_state"

    schedule_id = Column(String(64), primary_key=True)
    aircraft_id = Column(String(64), nullable=False)
    registration = Column(String(32), nullable=False)
    callsign = Column(String(64), nullable=False)
    origin_icao = Column(String(8), nullable=False)
    destination_icao = Column(String(8), nullable=False)
    parked_icao = Column(String(8), nullable=False)
    crew_json = Column(Text, nullable=False)
    assigned_since = Column(DateTime, nullable=False)
    takeoff_limit_hours = Column(Integer, nullable=False)
    warning_sent = Column(Boolean, nullable=False, default=False)
    warning_sent_at = Column(DateTime, nullable=True)
    unassigned = Column(Boolean, nullable=False, default=False)
    unassigned_at = Column(DateTime, nullable=True)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow)
