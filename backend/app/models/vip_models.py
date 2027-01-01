from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CHAR,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    JSON,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.cargo_database import CargoBase


class VipFboAirport(CargoBase):
    __tablename__ = "vip_fbo_airports"

    icao: Mapped[str] = mapped_column(CHAR(4), primary_key=True)
    category: Mapped[str] = mapped_column(
        Enum("AMIRI_HUB", "FBO_HUB", "DIPLOMATIC", "TECH_STOP", name="vip_airport_category"),
        nullable=False,
        default="DIPLOMATIC",
    )
    fbo_name: Mapped[str | None] = mapped_column(String(96), nullable=True)
    parking_notes: Mapped[str | None] = mapped_column(String(255), nullable=True)
    region: Mapped[str] = mapped_column(
        Enum("ME", "EU", "NA", "SA", "APAC", "AF", name="vip_airport_region"),
        nullable=False,
        default="ME",
    )
    supports_amiri: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    supports_executive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_tech_stop: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )


class VipAircraftProfile(CargoBase):
    __tablename__ = "vip_aircraft_profiles"

    type_icao: Mapped[str] = mapped_column(String(8), primary_key=True)
    division: Mapped[str] = mapped_column(
        Enum("AMIRI", "EXECUTIVE", name="vip_profile_division"),
        nullable=False,
    )
    display_name: Mapped[str] = mapped_column(String(64), nullable=False)
    if_livery_hint: Mapped[str] = mapped_column(String(96), nullable=False)
    min_rank_name: Mapped[str] = mapped_column(String(32), nullable=False)
    is_heavy: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    max_range_nm: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    fuel_stop_trigger_nm: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    asset_key: Mapped[str] = mapped_column(String(64), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )


class VipFleet(CargoBase):
    __tablename__ = "vip_fleet"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    registration: Mapped[str] = mapped_column(String(12), nullable=False, unique=True)
    callsign_suffix: Mapped[str | None] = mapped_column(String(16), nullable=True)
    division: Mapped[str] = mapped_column(
        Enum("AMIRI", "EXECUTIVE", name="vip_fleet_division"),
        nullable=False,
    )
    type_icao: Mapped[str] = mapped_column(
        String(8), ForeignKey("vip_aircraft_profiles.type_icao"), nullable=False
    )
    mode: Mapped[str] = mapped_column(
        Enum("LIVE", "VIRTUAL", "RETIRED", name="vip_fleet_mode"),
        nullable=False,
        default="VIRTUAL",
    )
    live_aircraft_id: Mapped[str | None] = mapped_column(String(36), nullable=True, unique=True)
    current_icao: Mapped[str] = mapped_column(CHAR(4), nullable=False, default="OTHH")
    status: Mapped[str] = mapped_column(
        Enum("READY", "CLAIMED", "IN_FLIGHT", "MAINTENANCE", name="vip_fleet_status"),
        nullable=False,
        default="READY",
    )
    claimed_by_pilot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    claim_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    profile: Mapped["VipAircraftProfile"] = relationship("VipAircraftProfile", lazy="joined")


class VipContract(CargoBase):
    __tablename__ = "vip_contracts"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    flight_number: Mapped[str] = mapped_column(String(16), nullable=False, unique=True)
    division: Mapped[str] = mapped_column(
        Enum("AMIRI", "EXECUTIVE", name="vip_contract_division"),
        nullable=False,
    )
    mission_type: Mapped[str] = mapped_column(
        Enum(
            "ROUND_TRIP",
            "STATE_TOUR",
            "CONVOY",
            "CHARTER",
            "EMPTY_LEG",
            "EVENT",
            name="vip_mission_type",
        ),
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    briefing_text: Mapped[str] = mapped_column(Text, nullable=False)
    ai_enriched: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    required_type_icao: Mapped[str | None] = mapped_column(
        String(8),
        ForeignKey("vip_aircraft_profiles.type_icao", ondelete="SET NULL"),
        nullable=True,
    )
    min_rank_name: Mapped[str] = mapped_column(String(32), nullable=False, default="Ruby")
    preferred_fleet_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    origin_icao: Mapped[str] = mapped_column(CHAR(4), nullable=False)
    destination_icao: Mapped[str] = mapped_column(CHAR(4), nullable=False)
    route_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False)
    suggested_tech_stops: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    convoy_group_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    convoy_role: Mapped[str] = mapped_column(
        Enum("NONE", "LEAD", "ESCORT", name="vip_convoy_role"),
        nullable=False,
        default="NONE",
    )
    vip_persona: Mapped[str | None] = mapped_column(String(64), nullable=True)
    deadline_days: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=6)
    multiplier: Mapped[float] = mapped_column(Numeric(3, 2), nullable=False, default=1.50)
    source: Mapped[str] = mapped_column(
        Enum(
            "GENERATOR",
            "EMPTY_LEG_AUTO",
            "STAFF_EVENT",
            "FREE_MODE",
            name="vip_contract_source",
        ),
        nullable=False,
        default="GENERATOR",
    )
    status: Mapped[str] = mapped_column(
        Enum("OPEN", "CLAIMED", "EXPIRED", "ARCHIVED", name="vip_contract_status"),
        nullable=False,
        default="OPEN",
    )
    created_by_pilot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    required_profile: Mapped["VipAircraftProfile | None"] = relationship(
        "VipAircraftProfile", lazy="joined"
    )


class VipAssignment(CargoBase):
    __tablename__ = "vip_assignments"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    contract_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("vip_contracts.id"), nullable=False
    )
    pilot_id: Mapped[int] = mapped_column(Integer, nullable=False)
    fleet_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("vip_fleet.id", ondelete="SET NULL"), nullable=True
    )
    type_icao: Mapped[str] = mapped_column(
        String(8), ForeignKey("vip_aircraft_profiles.type_icao"), nullable=False
    )
    mode: Mapped[str] = mapped_column(
        Enum("LIVE", "VIRTUAL", name="vip_assignment_mode"),
        nullable=False,
        default="VIRTUAL",
    )
    flight_number: Mapped[str] = mapped_column(String(16), nullable=False)
    callsign_used: Mapped[str] = mapped_column(String(48), nullable=False)
    convoy_partner_assignment_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    status: Mapped[str] = mapped_column(
        Enum(
            "PLANNED",
            "IN_FLIGHT",
            "AWAITING_PIREP",
            "COMPLETED",
            "CANCELLED",
            "EXPIRED",
            name="vip_assignment_status",
        ),
        nullable=False,
        default="PLANNED",
    )
    total_legs: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)
    completed_legs: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    total_nm: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    smoothness_score: Mapped[float | None] = mapped_column(Numeric(3, 2), nullable=True)
    avg_landing_fpm: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    deadline_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    claimed_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    contract: Mapped["VipContract"] = relationship("VipContract", lazy="joined")
    fleet: Mapped["VipFleet | None"] = relationship("VipFleet", lazy="joined")
    profile: Mapped["VipAircraftProfile"] = relationship("VipAircraftProfile", lazy="joined")
    legs: Mapped[list["VipAssignmentLeg"]] = relationship(
        "VipAssignmentLeg",
        back_populates="assignment",
        order_by="VipAssignmentLeg.leg_number",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class VipAssignmentLeg(CargoBase):
    __tablename__ = "vip_assignment_legs"
    __table_args__ = (
        UniqueConstraint("assignment_id", "leg_number", name="uq_vip_leg_order"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    assignment_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("vip_assignments.id", ondelete="CASCADE"), nullable=False
    )
    leg_number: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    origin_icao: Mapped[str] = mapped_column(CHAR(4), nullable=False)
    destination_icao: Mapped[str] = mapped_column(CHAR(4), nullable=False)
    distance_nm: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    is_fuel_stop: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    schedule_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(
        Enum(
            "PENDING",
            "IN_FLIGHT",
            "AWAITING_PIREP",
            "COMPLETED",
            "CANCELLED",
            name="vip_leg_status",
        ),
        nullable=False,
        default="PENDING",
    )
    landing_fpm: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    fbo_stand_note: Mapped[str | None] = mapped_column(String(160), nullable=True)
    pirep_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    pirep_status: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    departed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    assignment: Mapped["VipAssignment"] = relationship("VipAssignment", back_populates="legs")


class VipFeedback(CargoBase):
    __tablename__ = "vip_feedback"
    __table_args__ = (
        UniqueConstraint("assignment_id", name="uq_vip_feedback_assignment"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    assignment_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("vip_assignments.id", ondelete="CASCADE"), nullable=False
    )
    pilot_id: Mapped[int] = mapped_column(Integer, nullable=False)
    division: Mapped[str] = mapped_column(
        Enum("AMIRI", "EXECUTIVE", name="vip_feedback_division"),
        nullable=False,
    )
    route_realism: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    briefing_accuracy: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    fuel_stop_suitability: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    comment: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())


class VipSetting(CargoBase):
    __tablename__ = "vip_settings"

    setting_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    setting_value: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(String(255), nullable=True)
    updated_by_pilot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )
