import logging
from typing import Union
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

logger = logging.getLogger(__name__)

from app.api.fleet_ops import get_oryxgate_client
from app.core.database import get_db
from app.core.dependencies import get_current_pilot, get_current_staff
from app.models.live_models import (
    LiveFlightBooking,
    LiveFlightSchedule,
    LiveGroupPilot,
    Pilot,
)
from app.schemas.booking import BookingComplete, BookingCreate, BookingOut
from app.services.booking_service import (
    cancel_booking,
    complete_booking,
    create_booking,
    get_booking,
    get_bookings,
    get_takeoff_deadlines,
    mark_no_show,
    take_over_booking,
    dispatch_booking,
    reconcile_all_payouts,
    rebook_delayed,
)
from app.services.guards import release_expired_claims
from app.services.if_tracking_service import get_flight_progress
from app.services.oryxgate import OryxGateClient
from app.services.pilot_utils import get_pilot_avatar

router = APIRouter(prefix="/bookings", tags=["bookings"])

def map_booking_to_out(b: LiveFlightBooking) -> BookingOut:
    active_pirep = b.departure_pirep or b.arrival_pirep
    pirep_accepted = active_pirep.status if active_pirep else 0

    actual_time = 0
    actual_fuel = 0.0
    if b.departure_pirep:
        actual_time += int((b.departure_pirep.flighttime or 0) / 60)
        actual_fuel += float(b.departure_pirep.fuelused or 0)
    if b.arrival_pirep:
        actual_time += int((b.arrival_pirep.flighttime or 0) / 60)
        actual_fuel += float(b.arrival_pirep.fuelused or 0)

    sched_dur = None
    if b.schedule and b.schedule.scheduled_arrival and b.schedule.scheduled_departure:
        sched_dur = int((b.schedule.scheduled_arrival - b.schedule.scheduled_departure).total_seconds() / 60.0)

    actual_arrival = None
    diverted = False
    
    is_dep_only = b.departure_pilot_id is not None and b.arrival_pilot_id is None

    # Determine the actual arrival from the filed PIREP
    if b.arrival_pirep:
        actual_arrival = b.arrival_pirep.arrival
    elif b.departure_pirep and is_dep_only:
        actual_arrival = b.departure_pirep.arrival
        
    scheduled_arrival = (b.schedule.arrival or "OTHH").upper() if b.schedule else "OTHH"
    if actual_arrival and actual_arrival.strip().upper() != scheduled_arrival:
        diverted = True

    auto_dep = str(b.schedule.actual_departure) if b.schedule and b.schedule.actual_departure else None
    auto_arr = str(b.schedule.actual_arrival) if b.schedule and b.schedule.actual_arrival else None
    auto_time = None
    if b.schedule and b.schedule.actual_departure and b.schedule.actual_arrival:
        diff = (b.schedule.actual_arrival - b.schedule.actual_departure).total_seconds() / 60
        auto_time = int(diff)

    return BookingOut(
        id=b.id,
        schedule_id=b.schedule_id,
        departure_pilot_id=b.departure_pilot_id,
        departure_pilot_callsign=b.departure_pilot.callsign if b.departure_pilot else None,
        departure_pilot_avatar=get_pilot_avatar(b.departure_pilot) if b.departure_pilot else None,
        arrival_pilot_id=b.arrival_pilot_id,
        arrival_pilot_callsign=b.arrival_pilot.callsign if b.arrival_pilot else None,
        arrival_pilot_avatar=get_pilot_avatar(b.arrival_pilot) if b.arrival_pilot else None,
        departure_pirep_id=b.departure_pirep_id,
        arrival_pirep_id=b.arrival_pirep_id,
        booked_at=str(b.booked_at),
        dispatched_at=str(b.dispatched_at) if b.dispatched_at else None,
        pax_count=b.pax_count,
        landing_fpm=b.landing_fpm,
        reputation_score=b.reputation_score,
        earnings=b.earnings,
        expenses=b.expenses,
        status=b.status,
        pirep_accepted=pirep_accepted,
        flight_time_minutes=actual_time if actual_time > 0 else None,
        fuel_burned=actual_fuel if actual_fuel > 0 else None,
        scheduled_duration_minutes=sched_dur,
        flight_departure=b.schedule.departure if b.schedule else None,
        flight_arrival=b.schedule.arrival if b.schedule else None,
        flight_scheduled_dep=str(b.schedule.scheduled_departure) if b.schedule else None,
        flight_number=b.schedule.flight_number if b.schedule else None,
        aircraft_registration=b.schedule.aircraft.registration if b.schedule and b.schedule.aircraft else None,
        aircraft_icao=b.schedule.aircraft.aircraft_type.icao if b.schedule and b.schedule.aircraft and b.schedule.aircraft.aircraft_type else None,
        actual_arrival=actual_arrival,
        diverted=diverted,
        actual_departure=auto_dep,
        actual_arrival_if=auto_arr,
        auto_flight_time_minutes=auto_time,
    )


@router.get("", response_model=list[BookingOut])
async def list_bookings(
    pilot_id: int | None = Query(None),
    schedule_id: int | None = Query(None),
    status: str | None = Query(None),
    group_id: int | None = Query(None),
    schedule_ids: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
):
    # Reconcile payouts globally for all pilots
    await reconcile_all_payouts(db)
    await release_expired_claims(db, oryxgate)

    bookings = await get_bookings(db, pilot_id, schedule_id, status, group_id)

    if schedule_ids:
        ids = [int(x) for x in schedule_ids.split(",") if x.strip()]
        bookings = [b for b in bookings if b.schedule_id in ids]

    deadlines = await get_takeoff_deadlines(oryxgate, bookings)
    items = [map_booking_to_out(b) for b in bookings]
    for item in items:
        if item.id in deadlines:
            item.takeoff_deadline_at = f"{deadlines[item.id].isoformat()}Z"
    return items


@router.post("", response_model=Union[BookingOut, list[BookingOut]])
async def create_booking_route(
    data: BookingCreate,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    schedule_result = await db.execute(
        select(LiveFlightSchedule)
        .where(LiveFlightSchedule.id == data.schedule_id)
        .options(selectinload(LiveFlightSchedule.aircraft))
    )
    schedule = schedule_result.scalar_one_or_none()
    if not schedule:
        raise HTTPException(status_code=404, detail="Schedule not found")

    try:
        # Create bookings atomically (with commit=False)
        bookings = await create_booking(db, data.schedule_id, pilot.id, data.booking_type, commit=False)
        if not bookings:
            raise HTTPException(status_code=400, detail="Schedule not available or already booked")

        await db.commit()
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        await db.rollback()
        raise

    # Need to load relationships for mapping
    # Just refresh or load via get_booking
    loaded_bookings = []
    for b in bookings:
        loaded = await get_booking(db, b.id)
        if loaded:
            loaded_bookings.append(loaded)

    out_list = [map_booking_to_out(b) for b in loaded_bookings]

    return out_list if data.booking_type == "both" else out_list[0]


@router.delete("/{booking_id}")
async def cancel_booking_route(
    booking_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    booking = await cancel_booking(db, booking_id, pilot.id)
    if not booking:
        raise HTTPException(status_code=400, detail="Booking not found or not cancellable")
    return {"detail": "Booking cancelled"}


@router.post("/{booking_id}/dispatch", response_model=BookingOut)
async def dispatch_booking_route(
    booking_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
):
    await release_expired_claims(db, oryxgate, booking_id=booking_id)
    booking = await dispatch_booking(db, booking_id, pilot.id)
    if not booking:
        raise HTTPException(status_code=400, detail="Cannot dispatch flight or not authorized")
    return map_booking_to_out(booking)


@router.post("/{booking_id}/announce-status")
async def announce_booking_status_route(
    booking_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    from app.services.booking_service import announce_enroute_status
    ok = await announce_enroute_status(db, booking_id, pilot.id)
    if not ok:
        raise HTTPException(status_code=400, detail="Could not send enroute webhook status. Check dispatch status or webhook configuration.")
    return {"detail": "Status announced to Discord #fleet-logs"}



@router.post("/{booking_id}/complete", response_model=BookingOut)
async def complete_booking_route(
    booking_id: int,
    data: BookingComplete,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    booking_obj = await get_booking(db, booking_id)
    if not booking_obj:
        raise HTTPException(status_code=404, detail="Booking not found")

    # Authorization check
    if booking_obj.departure_pilot_id != pilot.id and booking_obj.arrival_pilot_id != pilot.id:
        from app.core.access import resolve_access

        access = await resolve_access(db, pilot)
        if not access.is_admin and "opsmanage" not in access.permissions:
            raise HTTPException(status_code=403, detail="Not authorized to complete this booking")

    try:
        booking = await complete_booking(
            db=db,
            booking_id=booking_id,
            flight_time_minutes=data.flight_time_minutes,
            fuel_burned=data.fuel_burned,
            landing_fpm=data.landing_fpm,
            actual_arrival=data.actual_arrival
        )
        if not booking:
            raise HTTPException(status_code=400, detail="Booking not found or not in booked status")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
        
    # Get updated details
    booking_loaded = await get_booking(db, booking.id)
    return map_booking_to_out(booking_loaded)


@router.post("/{booking_id}/no-show", response_model=BookingOut)
async def no_show_booking(
    booking_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_staff),
):
    booking = await mark_no_show(db, booking_id)
    if not booking:
        raise HTTPException(status_code=400, detail="Booking not found or not in booked status")
    
    booking_loaded = await get_booking(db, booking.id)
    return map_booking_to_out(booking_loaded)


@router.post("/{booking_id}/take-over", response_model=BookingOut)
async def take_over_booking_route(
    booking_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    booking = await take_over_booking(db, booking_id, pilot.id)
    if not booking:
        raise HTTPException(status_code=400, detail="Booking not available for take-over")

    booking_loaded = await get_booking(db, booking.id)
    return map_booking_to_out(booking_loaded)


@router.get("/{booking_id}/pdf")
async def download_pay_slip_pdf(
    booking_id: int,
    pilot_id: int | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    from fastapi.responses import Response
    from app.services.pdf_service import build_pay_slip_pdf_bytes
    try:
        pdf_bytes = await build_pay_slip_pdf_bytes(db, booking_id, pilot_id=pilot_id)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f"inline; filename=PaySlip_Leg_{booking_id}.pdf"
            }
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        import traceback
        logger.error(f"Error generating PDF for booking #{booking_id}: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"PDF generation failed: {str(e)}")


@router.get("/{booking_id}/progress")
async def booking_progress(
    booking_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    progress = await get_flight_progress(db, booking_id)
    if progress is None:
        raise HTTPException(status_code=404, detail="Flight not found or not in progress")
    return progress


@router.post("/{booking_id}/rebook", response_model=BookingOut)
async def rebook_booking_route(
    booking_id: int,
    db: AsyncSession = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
):
    from app.models.live_models import LiveGroupPilot

    result = await db.execute(
        select(LiveFlightBooking)
        .where(LiveFlightBooking.id == booking_id)
        .options(selectinload(LiveFlightBooking.schedule))
    )
    booking = result.scalar_one_or_none()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")

    if booking.status not in ("no_show", "cancelled"):
        raise HTTPException(status_code=400, detail="Only released no-show or cancelled bookings can be re-booked")

    schedule = booking.schedule
    if not schedule:
        raise HTTPException(status_code=400, detail="Schedule not found")

    booking_type = "both"
    if booking.departure_pilot_id is not None and booking.arrival_pilot_id is None:
        booking_type = "arrival"
    elif booking.departure_pilot_id is None and booking.arrival_pilot_id is not None:
        booking_type = "departure"

    new_booking = await rebook_delayed(db, booking, pilot.id, booking_type)
    if new_booking is None:
        raise HTTPException(status_code=400, detail="Could not re-book this schedule")

    loaded = await get_booking(db, new_booking.id)
    return map_booking_to_out(loaded)
