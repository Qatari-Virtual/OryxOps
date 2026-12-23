"""Route booking endpoint for the pilot operations portal (TASK-6.6)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.fleet_ops import get_oryxgate_client
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.models.live_models import Pilot
from app.services.dispatch import CreateBookingRequest, DispatchBriefing, create_route_booking
from app.services.oryxgate import OryxGateClient

router = APIRouter(prefix="/v1/bookings", tags=["bookings-v1"])


@router.post("", response_model=DispatchBriefing, status_code=status.HTTP_201_CREATED)
async def create_booking(
    body: CreateBookingRequest,
    pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> DispatchBriefing:
    """Book 1 or 2 consecutive routes on an aircraft; 2 legs start the takeoff deadline."""
    return await create_route_booking(db, oryxgate, pilot, body.aircraft_id, body.route_ids)
