"""Staff Operations endpoints. TASK-8.1: the Operations Board (docs/staff-operations-spec.md)."""

from __future__ import annotations

from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_staff
from app.models.live_models import Pilot
from app.services.oryxgate import OryxGateClient, OryxGateError, OryxGateTimeoutError
from app.services.staff_ops import StaffOperationsResponse, get_staff_operations

router = APIRouter(prefix="/v1/staff", tags=["staff-ops"])


async def get_oryxgate_client() -> AsyncIterator[OryxGateClient]:
    """Provide a request-scoped OryxGateClient instance."""
    async with OryxGateClient() as client:
        yield client


@router.get("/operations", response_model=StaffOperationsResponse)
async def read_staff_operations(
    _staff: Pilot = Depends(get_current_staff),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> StaffOperationsResponse:
    """Every aircraft, what it has to fly, who has booked, and today's timed legs."""
    try:
        return await get_staff_operations(db, oryxgate)
    except OryxGateTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except OryxGateError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
