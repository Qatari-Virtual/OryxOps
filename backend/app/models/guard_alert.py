"""SQLAlchemy model for automated fleet-protection guard alerts."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Column, DateTime, Enum, ForeignKey, Integer, String
from sqlalchemy.orm import relationship

from app.core.database import Base


class GuardAlert(Base):
    __tablename__ = "live_guard_alerts"

    id = Column(Integer, primary_key=True, autoincrement=True)
    alert_type = Column(
        Enum(
            "stopped_at_tod",
            "takeoff_deadline_expired",
            "idle_parked",
            name="guard_alert_type",
        ),
        nullable=False,
    )
    aircraft_id = Column(Integer, ForeignKey("live_aircraft.id"), nullable=False)
    pilot_id = Column(Integer, ForeignKey("pilots.id"), nullable=True)
    booking_id = Column(Integer, ForeignKey("live_flight_bookings.id"), nullable=True)
    escalates_at = Column(DateTime, nullable=True)
    status = Column(String(32), nullable=False, default="TODHold")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)
    resolved_at = Column(DateTime, nullable=True)

    aircraft = relationship("LiveAircraft", foreign_keys=[aircraft_id])
    pilot = relationship("Pilot", foreign_keys=[pilot_id])
    booking = relationship("LiveFlightBooking", foreign_keys=[booking_id])
