"""Staff Schedule Planner endpoints (docs/staff-operations-spec.md section 5)."""

from __future__ import annotations

from collections.abc import Awaitable
from typing import TypeVar

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.staff_ops import get_oryxgate_client
from app.core.database import get_db
from app.core.dependencies import get_current_staff
from app.models.live_models import Pilot
from app.services import planner
from app.services.oryxgate import (
    OryxGateClient,
    OryxGateConflictError,
    OryxGateError,
    OryxGateNotFoundError,
    OryxGateTimeoutError,
    OryxGateValidationError,
)

router = APIRouter(prefix="/v1/staff/planner", tags=["staff-planner"])

T = TypeVar("T")

_GATEWAY_STATUS = (
    (OryxGateTimeoutError, 504),
    (OryxGateNotFoundError, 404),
    (OryxGateConflictError, 409),
    (OryxGateValidationError, 422),
    (OryxGateError, 502),
)


async def _answer(work: Awaitable[T]) -> T:
    try:
        return await work
    except planner.PlannerError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
    except OryxGateError as exc:
        code = next(code for kind, code in _GATEWAY_STATUS if isinstance(exc, kind))
        raise HTTPException(status_code=code, detail=str(exc)) from exc


@router.get("/route-aircraft")
async def read_route_aircraft(
    departure: str,
    arrival: str,
    _staff: Pilot = Depends(get_current_staff),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
):
    """Fleet aircraft whose type may fly this city pair."""
    return {"items": await _answer(planner.route_aircraft(db, oryxgate, departure, arrival))}


@router.get("/{registration}", response_model=planner.PlannerResponse)
async def read_planner(
    registration: str,
    _staff: Pilot = Depends(get_current_staff),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
):
    return await _answer(planner.get_planner(db, oryxgate, registration))


@router.post("/{registration}/legs", response_model=planner.PublishResponse)
async def publish_legs(
    registration: str,
    request: planner.PublishRequest,
    staff: Pilot = Depends(get_current_staff),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
):
    return await _answer(planner.publish(db, oryxgate, registration, request, staff.callsign))


@router.put("/{registration}/legs/{schedule_id}", status_code=status.HTTP_204_NO_CONTENT)
async def change_leg_times(
    registration: str,
    schedule_id: str,
    request: planner.TimesRequest,
    staff: Pilot = Depends(get_current_staff),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
):
    await _answer(planner.change_times(db, oryxgate, registration, schedule_id, request, staff.callsign))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{registration}/legs/{schedule_id}/move-up", status_code=status.HTTP_204_NO_CONTENT)
async def move_leg_up(
    registration: str,
    schedule_id: str,
    staff: Pilot = Depends(get_current_staff),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
):
    await _answer(planner.move_up(db, oryxgate, registration, schedule_id, staff.callsign))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/{registration}/legs/{schedule_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_leg(
    registration: str,
    schedule_id: str,
    staff: Pilot = Depends(get_current_staff),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
):
    await _answer(planner.remove_leg(db, oryxgate, registration, schedule_id, staff.callsign))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
