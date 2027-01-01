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
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.cargo_database import CargoBase


class CargoAirport(CargoBase):
    __tablename__ = "cargo_v2_airports"

    icao: Mapped[str] = mapped_column(CHAR(4), primary_key=True)
    tier: Mapped[str] = mapped_column(
        Enum("HUB", "MAJOR", "SPOKE", name="cargo_airport_tier"),
        nullable=False,
        default="SPOKE",
    )
    pallet_capacity: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=30)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )


class CargoAircraftProfile(CargoBase):
    __tablename__ = "cargo_v2_aircraft_profiles"

    type_icao: Mapped[str] = mapped_column(String(8), primary_key=True)
    display_name: Mapped[str] = mapped_column(String(64), nullable=False)
    main_deck_slots: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    lower_deck_slots: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    max_payload_kg: Mapped[int] = mapped_column(Integer, nullable=False)
    max_range_nm: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )


class CargoFleet(CargoBase):
    __tablename__ = "cargo_v2_fleet"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    registration: Mapped[str] = mapped_column(String(12), nullable=False, unique=True)
    type_icao: Mapped[str] = mapped_column(
        String(8), ForeignKey("cargo_v2_aircraft_profiles.type_icao"), nullable=False
    )
    mode: Mapped[str] = mapped_column(
        Enum("LIVE", "VIRTUAL", "RETIRED", name="cargo_fleet_mode"),
        nullable=False,
        default="VIRTUAL",
    )
    live_aircraft_id: Mapped[str | None] = mapped_column(String(36), nullable=True, unique=True)
    current_icao: Mapped[str] = mapped_column(CHAR(4), nullable=False, default="OTHH")
    status: Mapped[str] = mapped_column(
        Enum("READY", "CLAIMED", "IN_FLIGHT", "MAINTENANCE", name="cargo_fleet_status"),
        nullable=False,
        default="READY",
    )
    claimed_by_pilot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    claimed_by_copilot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    claim_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    profile: Mapped["CargoAircraftProfile"] = relationship("CargoAircraftProfile", lazy="joined")


class CargoProductTier(CargoBase):
    __tablename__ = "cargo_v2_product_tiers"

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=True)
    id_prefix: Mapped[str] = mapped_column(String(24), nullable=False, unique=True)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    next_seq: Mapped[int] = mapped_column(Integer, nullable=False, default=1000001)
    asset_key: Mapped[str] = mapped_column(String(64), nullable=False)
    deck_rule: Mapped[str] = mapped_column(
        Enum("ANY", "MAIN_ONLY", name="cargo_tier_deck_rule"),
        nullable=False,
        default="ANY",
    )
    slots_required: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)
    min_weight_kg: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    max_weight_kg: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    export_icaos: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    expiry_days: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    max_landing_fpm: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    notoc_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    spawn_weight: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=10)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )


class CargoPalletTemplate(CargoBase):
    __tablename__ = "cargo_v2_pallet_templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        SmallInteger, ForeignKey("cargo_v2_product_tiers.id"), nullable=False
    )
    display_name: Mapped[str] = mapped_column(String(100), nullable=False)
    image_id: Mapped[str] = mapped_column(String(64), nullable=False)
    deck_rule: Mapped[str | None] = mapped_column(
        Enum("ANY", "MAIN_ONLY", name="cargo_template_deck_rule"),
        nullable=True,
    )
    slots_required: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    min_weight_kg: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    max_weight_kg: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    export_icaos: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    product: Mapped["CargoProductTier"] = relationship("CargoProductTier", lazy="joined")


class CargoManifest(CargoBase):
    __tablename__ = "cargo_v2_manifests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    chain_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    leg_number: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)
    schedule_id: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    fleet_id: Mapped[int] = mapped_column(Integer, ForeignKey("cargo_v2_fleet.id"), nullable=False)
    mode: Mapped[str] = mapped_column(
        Enum("LIVE", "VIRTUAL", name="cargo_manifest_mode"),
        nullable=False,
        default="VIRTUAL",
    )
    departure_pilot_id: Mapped[int] = mapped_column(Integer, nullable=False)
    arrival_pilot_id: Mapped[int] = mapped_column(Integer, nullable=False)
    origin_icao: Mapped[str] = mapped_column(CHAR(4), nullable=False)
    destination_icao: Mapped[str] = mapped_column(CHAR(4), nullable=False)
    status: Mapped[str] = mapped_column(
        Enum(
            "PLANNED",
            "LOADING",
            "IN_FLIGHT",
            "AWAITING_PIREP",
            "COMPLETED",
            "CANCELLED",
            name="cargo_manifest_status",
        ),
        nullable=False,
        default="LOADING",
    )
    total_pallets: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    total_weight_kg: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    has_notoc: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    open_for_handoff: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    landing_fpm: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    time_score: Mapped[float | None] = mapped_column(Numeric(3, 2), nullable=True)
    landing_score: Mapped[float | None] = mapped_column(Numeric(3, 2), nullable=True)
    reputation_score: Mapped[float | None] = mapped_column(Numeric(3, 2), nullable=True)
    departure_pirep_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    arrival_pirep_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    departed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    arrived_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )


class CargoPallet(CargoBase):
    __tablename__ = "cargo_v2_pallets"
    __table_args__ = (
        UniqueConstraint("current_fleet_id", "current_slot_code", name="uq_pallets_fleet_slot"),
    )

    pallet_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    product_id: Mapped[int] = mapped_column(
        SmallInteger, ForeignKey("cargo_v2_product_tiers.id"), nullable=False
    )
    template_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("cargo_v2_pallet_templates.id", ondelete="SET NULL"), nullable=True
    )
    image_id: Mapped[str] = mapped_column(String(64), nullable=False)
    origin_icao: Mapped[str] = mapped_column(CHAR(4), nullable=False)
    current_icao: Mapped[str | None] = mapped_column(CHAR(4), nullable=True)
    current_fleet_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("cargo_v2_fleet.id"), nullable=True
    )
    current_slot_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    destination_icao: Mapped[str] = mapped_column(CHAR(4), nullable=False)
    weight_kg: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    slots_required: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)
    is_q_prime: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_dangerous_goods: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(
        Enum(
            "OPEN",
            "RESERVED",
            "IN_PLANE",
            "DELIVERED",
            "EXPIRED",
            name="cargo_pallet_status",
        ),
        nullable=False,
        default="OPEN",
    )
    reserved_by_pilot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reserved_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    current_manifest_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("cargo_v2_manifests.id", ondelete="SET NULL"), nullable=True
    )
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    product: Mapped["CargoProductTier"] = relationship("CargoProductTier", lazy="joined")
    template: Mapped["CargoPalletTemplate | None"] = relationship(
        "CargoPalletTemplate", lazy="joined"
    )


class CargoManifestItem(CargoBase):
    __tablename__ = "cargo_v2_manifest_items"
    __table_args__ = (
        UniqueConstraint("manifest_id", "pallet_id", name="uq_manifest_pallet"),
        UniqueConstraint("manifest_id", "slot_code", name="uq_manifest_slot"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    manifest_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("cargo_v2_manifests.id", ondelete="CASCADE"), nullable=False
    )
    pallet_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("cargo_v2_pallets.pallet_id", ondelete="CASCADE"), nullable=False
    )
    slot_code: Mapped[str] = mapped_column(String(16), nullable=False)
    slots_required: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)
    unloaded_action: Mapped[str] = mapped_column(
        Enum(
            "ONBOARD",
            "DELIVERED",
            "DROPPED_OPEN",
            "CARRIED_OVER",
            name="cargo_unloaded_action",
        ),
        nullable=False,
        default="ONBOARD",
    )
    landing_check: Mapped[str] = mapped_column(
        Enum("PENDING", "PASS", "FAIL", "NOT_SET", name="cargo_landing_check"),
        nullable=False,
        default="NOT_SET",
    )
    time_check: Mapped[str] = mapped_column(
        Enum("PENDING", "PASS", "FAIL", "NOT_SET", name="cargo_time_check"),
        nullable=False,
        default="NOT_SET",
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())


class CargoPalletEvent(CargoBase):
    __tablename__ = "cargo_v2_pallet_events"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    pallet_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("cargo_v2_pallets.pallet_id", ondelete="CASCADE"), nullable=False
    )
    event_type: Mapped[str] = mapped_column(
        Enum(
            "GENERATED",
            "RESERVED",
            "RESERVATION_RELEASED",
            "LOADED",
            "MOVED_SLOT",
            "UNLOADED_OPEN",
            "DEPARTED",
            "DELIVERED",
            "EXPIRED",
            name="cargo_pallet_event_type",
        ),
        nullable=False,
    )
    actor_pilot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    manifest_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    from_location: Mapped[str | None] = mapped_column(String(24), nullable=True)
    to_location: Mapped[str | None] = mapped_column(String(24), nullable=True)
    note: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())


class CargoSetting(CargoBase):
    __tablename__ = "cargo_v2_settings"

    setting_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    setting_value: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(String(255), nullable=True)
    updated_by_pilot_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )
