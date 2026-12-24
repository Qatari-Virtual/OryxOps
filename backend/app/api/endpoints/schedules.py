from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select, not_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_pilot, get_current_staff
from app.models.live_models import Pilot
from app.schemas.schedule import (
    ScheduleBulkApprove,
    ScheduleCreate,
    ScheduleOut,
    ScheduleUpdate,
    WaveCreate,
    WaveOut,
    AutoScheduleRequest,
)
from app.services.schedule_service import (
    bulk_approve_schedules,
    create_schedule,
    create_wave,
    delete_schedule,
    delete_wave,
    get_schedule,
    get_schedule_booking_count,
    get_schedules,
    get_waves,
    update_schedule,
    update_schedule_status,
    generate_auto_schedules,
)
from app.services.if_sync_service import IFScheduleSync, try_auto_sync_to_if
from app.services.if_live_client import IFTokenManager

router = APIRouter(prefix="/schedules", tags=["schedules"])


# ---- ROUTE DATABASE SEARCH - TASK 6.5 ----

def _active_route_booking_exists(Route, LiveFlightBooking, LiveFlightSchedule):
    return (
        select(1)
        .select_from(LiveFlightBooking)
        .join(
            LiveFlightSchedule,
            LiveFlightSchedule.id == LiveFlightBooking.schedule_id,
        )
        .where(
            LiveFlightSchedule.route_id == Route.id,
            LiveFlightSchedule.status != "cancelled",
            LiveFlightBooking.status.in_(("booked", "dispatched")),
            LiveFlightBooking.released_at.is_(None),
        )
        .exists()
    )


def _available_route_aircraft_exists(
    Route,
    RouteAircraft,
    LiveAircraft,
    aircraft_type_ids=None,
):
    conditions = [
        RouteAircraft.routeid == Route.id,
        LiveAircraft.status == "parked",
        LiveAircraft.current_airport == Route.dep,
    ]

    if aircraft_type_ids is not None:
        conditions.append(RouteAircraft.aircraftid.in_(aircraft_type_ids))

    return (
        select(1)
        .select_from(RouteAircraft)
        .join(
            LiveAircraft,
            LiveAircraft.aircraft_type_id == RouteAircraft.aircraftid,
        )
        .where(*conditions)
        .exists()
    )


def _format_route_duration(minutes):
    if minutes is None:
        return None
    value = max(0, int(minutes))
    return f"{value // 60:02d}:{value % 60:02d}"


def _route_search_item(route, available_aircraft_count):
    # routes.duration is stored in seconds.
    duration_minutes = None if route.duration is None else round(route.duration / 60)
    return {
        "id": route.id,
        "flight_number": route.fltnum,
        "dep_icao": route.dep,
        "arr_icao": route.arr,
        "duration_minutes": duration_minutes,
        "duration": _format_route_duration(duration_minutes),
        "multiplier": route.multiplier,
        "featured": bool(route.featured),
        "available_aircraft_count": int(available_aircraft_count or 0),
    }


@router.get("/routes")
async def search_schedule_routes(
    dep_icao: str | None = Query(
        None, min_length=4, max_length=4, pattern=r"^[A-Za-z]{4}$"
    ),
    arr_icao: str | None = Query(
        None, min_length=4, max_length=4, pattern=r"^[A-Za-z]{4}$"
    ),
    aircraft_type: str | None = Query(
        None, min_length=4, max_length=4, pattern=r"^[A-Za-z0-9]{4}$"
    ),
    unclaimed_only: bool = Query(False),
    page: int = Query(1, ge=1),
    limit: int = Query(25, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    from app.models.live_models import (
        Aircraft,
        LiveAircraft,
        LiveFlightBooking,
        LiveFlightSchedule,
        Route,
        RouteAircraft,
    )

    available = _available_route_aircraft_exists(
        Route, RouteAircraft, LiveAircraft
    )
    conditions = [available]

    if dep_icao:
        conditions.append(Route.dep == dep_icao.upper())
    if arr_icao:
        conditions.append(Route.arr == arr_icao.upper())

    if aircraft_type:
        matching_type_available = (
            select(1)
            .select_from(RouteAircraft)
            .join(Aircraft, Aircraft.id == RouteAircraft.aircraftid)
            .join(
                LiveAircraft,
                LiveAircraft.aircraft_type_id == Aircraft.id,
            )
            .where(
                RouteAircraft.routeid == Route.id,
                Aircraft.icao == aircraft_type.upper(),
                LiveAircraft.status == "parked",
                LiveAircraft.current_airport == Route.dep,
            )
            .exists()
        )
        conditions.append(matching_type_available)

    active_booking = _active_route_booking_exists(
        Route, LiveFlightBooking, LiveFlightSchedule
    )
    if unclaimed_only:
        conditions.append(not_(active_booking))

    count_result = await db.execute(
        select(func.count(Route.id)).where(*conditions)
    )
    total = count_result.scalar_one()

    available_count = (
        select(func.count(LiveAircraft.id))
        .select_from(RouteAircraft)
        .join(
            LiveAircraft,
            LiveAircraft.aircraft_type_id == RouteAircraft.aircraftid,
        )
        .where(
            RouteAircraft.routeid == Route.id,
            LiveAircraft.status == "parked",
            LiveAircraft.current_airport == Route.dep,
        )
        .correlate(Route)
        .scalar_subquery()
    )

    result = await db.execute(
        select(Route, available_count.label("available_aircraft_count"))
        .where(*conditions)
        .order_by(Route.dep, Route.arr, Route.id)
        .offset((page - 1) * limit)
        .limit(limit)
    )

    items = [
        _route_search_item(route, aircraft_count)
        for route, aircraft_count in result.all()
    ]

    return {
        "items": items,
        "page": page,
        "limit": limit,
        "total": total,
        "pages": (total + limit - 1) // limit,
    }


@router.get("/routes/{route_id}/next-legs")
async def get_next_leg_options(
    route_id: int,
    db: AsyncSession = Depends(get_db),
):
    from app.models.live_models import (
        LiveAircraft,
        LiveFlightBooking,
        LiveFlightSchedule,
        Route,
        RouteAircraft,
    )

    first_result = await db.execute(
        select(Route).where(Route.id == route_id)
    )
    first_leg = first_result.scalar_one_or_none()

    if first_leg is None:
        raise HTTPException(status_code=404, detail="Route not found")

    first_leg_aircraft_types = (
        select(RouteAircraft.aircraftid)
        .where(RouteAircraft.routeid == first_leg.id)
    )

    same_type_available = _available_route_aircraft_exists(
        Route,
        RouteAircraft,
        LiveAircraft,
        aircraft_type_ids=first_leg_aircraft_types,
    )

    active_booking = _active_route_booking_exists(
        Route, LiveFlightBooking, LiveFlightSchedule
    )

    result = await db.execute(
        select(
            Route,
            (
                select(func.count(LiveAircraft.id))
                .select_from(RouteAircraft)
                .join(
                    LiveAircraft,
                    LiveAircraft.aircraft_type_id == RouteAircraft.aircraftid,
                )
                .where(
                    RouteAircraft.routeid == Route.id,
                    RouteAircraft.aircraftid.in_(first_leg_aircraft_types),
                    LiveAircraft.status == "parked",
                    LiveAircraft.current_airport == Route.dep,
                )
                .correlate(Route)
                .scalar_subquery()
            ).label("available_aircraft_count"),
        )
        .where(
            Route.dep == first_leg.arr,
            same_type_available,
            not_(active_booking),
        )
        .order_by(Route.arr, Route.id)
    )

    items = [
        _route_search_item(route, aircraft_count)
        for route, aircraft_count in result.all()
    ]

    return {
        "first_leg_id": first_leg.id,
        "connection_icao": first_leg.arr,
        "aircraft_type_matching": "exact",
        "items": items,
        "total": len(items),
    }


@router.get("", response_model=list[ScheduleOut])
async def list_schedules(
    group_id: int | None = Query(None),
    week_start: str | None = Query(None),
    status: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    schedules = await get_schedules(db, group_id, week_start, status)
    return [
        ScheduleOut(
            id=s.id,
            group_id=s.group_id,
            aircraft_id=s.aircraft_id,
            aircraft_registration=s.aircraft.registration if s.aircraft else None,
            route_id=s.route_id,
            departure=s.departure,
            arrival=s.arrival,
            flight_number=s.flight_number,
            scheduled_departure=str(s.scheduled_departure),
            scheduled_arrival=str(s.scheduled_arrival),
            wave_id=s.wave_id,
            wave_name=s.wave.name if s.wave else None,
            ground_time_minutes=s.ground_time_minutes or 60,
            status=s.status,
            created_by=s.created_by,
            created_by_name=s.creator.callsign if s.creator else None,
            approved_by=s.approved_by,
            week_start=str(s.week_start),
            booking_count=await get_schedule_booking_count(db, s.id),
        )
        for s in schedules
    ]


async def check_group_access(db: AsyncSession, group_id: int, pilot: Pilot):
    from app.services.group_service import get_group_members
    from app.models.live_models import StaffRole, Permission

    # Check if pilot is member of group
    members = await get_group_members(db, group_id)
    if pilot.id in [m.pilot_id for m in members]:
        return

    # Check if pilot is staff/admin via Permission table
    perm_result = await db.execute(
        select(Permission).where(
            Permission.userid == pilot.id,
            Permission.name == "admin",
        ).limit(1)
    )
    if perm_result.scalar_one_or_none() is not None:
        return

    raise HTTPException(status_code=403, detail="Not authorized for this group's operations")


@router.post("", response_model=ScheduleOut)
async def create_schedule_route(
    data: ScheduleCreate,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    schedule = await create_schedule(db, {**data.model_dump(), "created_by": pilot.id, "status": "draft"})
    full_schedule = await get_schedule(db, schedule.id)
    s = full_schedule or schedule
    return ScheduleOut(
        id=s.id,
        group_id=s.group_id,
        aircraft_id=s.aircraft_id,
        aircraft_registration=s.aircraft.registration if s.aircraft else None,
        route_id=s.route_id,
        departure=s.departure,
        arrival=s.arrival,
        flight_number=s.flight_number,
        scheduled_departure=str(s.scheduled_departure),
        scheduled_arrival=str(s.scheduled_arrival),
        wave_id=s.wave_id,
        wave_name=s.wave.name if s.wave else None,
        ground_time_minutes=s.ground_time_minutes or 60,
        status=s.status,
        created_by=s.created_by,
        created_by_name=s.creator.callsign if s.creator else pilot.callsign,
        approved_by=s.approved_by,
        week_start=str(s.week_start),
        booking_count=0,
    )


@router.patch("/{schedule_id}", response_model=ScheduleOut)
async def update_schedule_route(
    schedule_id: int,
    data: ScheduleUpdate,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    schedule = await get_schedule(db, schedule_id)
    if not schedule:
        raise HTTPException(status_code=404, detail="Schedule not found")
    schedule = await update_schedule(db, schedule_id, data.model_dump(exclude_none=True))
    if schedule.status == "approved":
        await try_auto_sync_to_if(db, schedule)
        await db.commit()
    full_schedule = await get_schedule(db, schedule.id)
    s = full_schedule or schedule
    return ScheduleOut(
        id=s.id,
        group_id=s.group_id,
        aircraft_id=s.aircraft_id,
        aircraft_registration=s.aircraft.registration if s.aircraft else None,
        route_id=s.route_id,
        departure=s.departure,
        arrival=s.arrival,
        flight_number=s.flight_number,
        scheduled_departure=str(s.scheduled_departure),
        scheduled_arrival=str(s.scheduled_arrival),
        wave_id=s.wave_id,
        wave_name=s.wave.name if s.wave else None,
        ground_time_minutes=s.ground_time_minutes or 60,
        status=s.status,
        created_by=s.created_by,
        created_by_name=s.creator.callsign if s.creator else None,
        approved_by=s.approved_by,
        week_start=str(s.week_start),
        if_schedule_id=s.if_schedule_id,
    )


@router.delete("/{schedule_id}")
async def delete_schedule_route(
    schedule_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    schedule = await get_schedule(db, schedule_id)
    if not schedule:
        raise HTTPException(status_code=404, detail="Schedule not found")

    if schedule.if_schedule_id:
        try:
            manager = IFTokenManager()
            client = await manager.get_client(db, pilot.id)
            await client.open()
            try:
                sync = IFScheduleSync(client)
                await sync.delete_if_schedule(db, schedule)
            finally:
                await client.close()
        except Exception:
            pass

    success = await delete_schedule(db, schedule_id)
    await db.commit()
    if not success:
        raise HTTPException(status_code=404, detail="Schedule not found")
    return {"detail": "Schedule deleted"}


@router.get("/proposal-quota")
async def get_proposal_quota_route(
    week_start: str = Query(...),
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    from app.services.schedule_service import get_pilot_proposal_quota
    return await get_pilot_proposal_quota(db, pilot.id, week_start)


@router.post("/{schedule_id}/propose", response_model=ScheduleOut)
async def propose_schedule(
    schedule_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    schedule = await get_schedule(db, schedule_id)
    if not schedule:
        raise HTTPException(status_code=404, detail="Schedule not found")
    try:
        schedule = await update_schedule_status(db, schedule_id, "proposed", pilot_id=pilot.id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    full_schedule = await get_schedule(db, schedule.id)
    s = full_schedule or schedule
    return ScheduleOut(
        id=s.id,
        group_id=s.group_id,
        aircraft_id=s.aircraft_id,
        aircraft_registration=s.aircraft.registration if s.aircraft else None,
        departure=s.departure,
        arrival=s.arrival,
        flight_number=s.flight_number,
        scheduled_departure=str(s.scheduled_departure),
        scheduled_arrival=str(s.scheduled_arrival),
        wave_id=s.wave_id,
        wave_name=s.wave.name if s.wave else None,
        ground_time_minutes=s.ground_time_minutes or 60,
        status=s.status,
        created_by=s.created_by,
        created_by_name=s.creator.callsign if s.creator else None,
        approved_by=s.approved_by,
        week_start=str(s.week_start),
        if_schedule_id=s.if_schedule_id,
    )


@router.post("/{schedule_id}/approve", response_model=ScheduleOut)
async def approve_schedule(
    schedule_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_staff),
):
    schedule = await update_schedule_status(db, schedule_id, "approved", approved_by=pilot.id)
    if not schedule:
        raise HTTPException(status_code=404, detail="Schedule not found")

    await try_auto_sync_to_if(db, schedule)
    await db.commit()

    full_schedule = await get_schedule(db, schedule.id)
    s = full_schedule or schedule
    return ScheduleOut(
        id=s.id,
        group_id=s.group_id,
        aircraft_id=s.aircraft_id,
        aircraft_registration=s.aircraft.registration if s.aircraft else None,
        route_id=s.route_id,
        departure=s.departure,
        arrival=s.arrival,
        flight_number=s.flight_number,
        scheduled_departure=str(s.scheduled_departure),
        scheduled_arrival=str(s.scheduled_arrival),
        wave_id=s.wave_id,
        wave_name=s.wave.name if s.wave else None,
        ground_time_minutes=s.ground_time_minutes or 60,
        status=s.status,
        created_by=s.created_by,
        created_by_name=s.creator.callsign if s.creator else None,
        approved_by=s.approved_by,
        week_start=str(s.week_start),
        if_schedule_id=s.if_schedule_id,
    )


@router.post("/{schedule_id}/reject", response_model=ScheduleOut)
async def reject_schedule(
    schedule_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_staff),
):
    schedule = await get_schedule(db, schedule_id)
    if not schedule:
        raise HTTPException(status_code=404, detail="Schedule not found")

    if schedule.if_schedule_id:
        try:
            manager = IFTokenManager()
            client = await manager.get_client(db, pilot.id)
            await client.open()
            try:
                sync = IFScheduleSync(client)
                await sync.delete_if_schedule(db, schedule)
            finally:
                await client.close()
        except Exception:
            pass

    schedule = await update_schedule_status(db, schedule_id, "draft")
    if not schedule:
        raise HTTPException(status_code=404, detail="Schedule not found")
    await db.commit()

    full_schedule = await get_schedule(db, schedule.id)
    s = full_schedule or schedule
    return ScheduleOut(
        id=s.id,
        group_id=s.group_id,
        aircraft_id=s.aircraft_id,
        aircraft_registration=s.aircraft.registration if s.aircraft else None,
        route_id=s.route_id,
        departure=s.departure,
        arrival=s.arrival,
        flight_number=s.flight_number,
        scheduled_departure=str(s.scheduled_departure),
        scheduled_arrival=str(s.scheduled_arrival),
        wave_id=s.wave_id,
        wave_name=s.wave.name if s.wave else None,
        ground_time_minutes=s.ground_time_minutes or 60,
        status=s.status,
        created_by=s.created_by,
        created_by_name=s.creator.callsign if s.creator else None,
        approved_by=s.approved_by,
        week_start=str(s.week_start),
        if_schedule_id=s.if_schedule_id,
    )


@router.post("/bulk-approve")
async def bulk_approve(
    data: ScheduleBulkApprove,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_staff),
):
    count = await bulk_approve_schedules(db, data.group_id, data.week_start, pilot.id)
    return {"detail": f"{count} schedules approved"}


# ---- WAVES ----

@router.get("/waves", response_model=list[WaveOut])
async def list_waves(
    group_id: int | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    waves = await get_waves(db, group_id)
    return [
        WaveOut(
            id=w.id,
            name=w.name,
            wave_type=w.wave_type if hasattr(w, "wave_type") else "departure",
            departure_window_start=str(w.departure_window_start),
            departure_window_end=str(w.departure_window_end),
        )
        for w in waves
    ]


@router.post("/waves", response_model=WaveOut)
async def create_wave_route(
    data: WaveCreate,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_staff),
):
    wave_data = data.model_dump()
    if wave_data.get("group_id") == 0:
        wave_data["group_id"] = None
    wave = await create_wave(db, wave_data)
    return WaveOut(
        id=wave.id,
        name=wave.name,
        wave_type=wave.wave_type if hasattr(wave, "wave_type") else "departure",
        departure_window_start=str(wave.departure_window_start),
        departure_window_end=str(wave.departure_window_end),
    )


@router.delete("/waves/{wave_id}")
async def delete_wave_route(
    wave_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_staff),
):
    success = await delete_wave(db, wave_id)
    if not success:
        raise HTTPException(status_code=404, detail="Wave not found")
    return {"detail": "Wave deleted"}


@router.post("/auto-generate")
async def auto_generate_schedules_route(
    data: AutoScheduleRequest,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    try:
        count = await generate_auto_schedules(
            db,
            group_id=data.group_id,
            aircraft_id=data.aircraft_id,
            num_roundtrips=data.num_roundtrips,
            haul_preference=data.haul_preference,
            start_time_str=data.start_time,
            creator_id=pilot.id,
            min_hours=data.min_hours,
            max_hours=data.max_hours,
        )
        return {"proposed_count": count}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Generation failed: {str(e)}")


@router.post("/buy-proposal-token")
async def buy_proposal_token(
    slot_type: str = Query(...),
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    from app.models.live_models import LiveCurrency, LiveCurrencyTransaction

    if slot_type not in ["short", "long"]:
        raise HTTPException(status_code=400, detail="Invalid slot type. Must be 'short' or 'long'.")

    cost = 1000 if slot_type == "short" else 2000
    description = f"Pre-purchased {'Short' if slot_type == 'short' else 'Long'}-Haul Slot Token"

    curr_res = await db.execute(select(LiveCurrency).where(LiveCurrency.pilot_id == pilot.id))
    currency = curr_res.scalar_one_or_none()
    if not currency or currency.balance < cost:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient balance. Purchasing a {slot_type}-haul token requires {cost:,.0f} QAR, but your balance is {currency.balance if currency else 0:,.0f} QAR."
        )

    # Deduct QAR
    currency.balance -= cost
    currency.total_spent += cost

    # Insert unused extra_proposal_slot transaction (reference_id = 0)
    tx = LiveCurrencyTransaction(
        pilot_id=pilot.id,
        amount=-cost,
        transaction_type="extra_proposal_slot",
        reference_id=0,
        description=description,
    )
    db.add(tx)
    await db.commit()

    return {"detail": f"Successfully purchased {slot_type}-haul proposal token.", "balance": currency.balance}


async def _check_pilot_is_staff(db: AsyncSession, pilot: Pilot) -> bool:
    from app.models.live_models import Permission
    clean_callsign = pilot.callsign.strip().upper() if pilot.callsign else ""
    if clean_callsign in ["QRV001", "QRV002", "QRV003", "QRV004"]:
        return True
    perm_res = await db.execute(
        select(Permission).where(
            Permission.userid == pilot.id,
            Permission.name == "admin",
        ).limit(1)
    )
    return perm_res.scalar_one_or_none() is not None


@router.get("/pending-notifications")
async def get_pending_notifications_endpoint(
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    from app.services.schedule_service import get_pending_notification_counts
    is_staff = await _check_pilot_is_staff(db, pilot)
    return get_pending_notification_counts(pilot.id, is_staff)


@router.post("/notify-staff")
async def notify_staff_endpoint(
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    from app.services.schedule_service import flush_staff_proposal_notification
    count = await flush_staff_proposal_notification(db, pilot.id)
    return {"detail": f"Notification sent to staff for {count} proposal(s).", "count": count}


@router.post("/notify-pilots")
async def notify_pilots_endpoint(
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_staff),
):
    from app.services.schedule_service import flush_pilot_approval_notifications
    count = await flush_pilot_approval_notifications(db)
    return {"detail": f"Notification sent to pilots for {count} approval(s).", "count": count}
