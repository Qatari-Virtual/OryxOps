"""The signed-in pilot's own statistics (docs/my-statistics-spec.md)."""

from __future__ import annotations

from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_access, get_current_pilot
from app.services.my_statistics import my_statistics

router = APIRouter(prefix="/v1/me", tags=["my-statistics"])


def _utc_today() -> date:
    return datetime.now(timezone.utc).date()


@router.get("/statistics")
async def read_my_statistics(
    period: str = Query("all"),
    pilot=Depends(get_current_pilot),
    access=Depends(get_current_access),
    db: AsyncSession = Depends(get_db),
):
    if not access.has_pilot_access:
        raise HTTPException(403, "Pilot access required")
    try:
        return await my_statistics(db, pilot.id, period, _utc_today())
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
