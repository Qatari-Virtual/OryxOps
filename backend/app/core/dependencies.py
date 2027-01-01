from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.access import (
    CARGO_FULL_ADMIN_CALLSIGNS,
    is_cargo_full_admin_pilot,
    is_global_admin_pilot,
    resolve_access,
)
from app.core.database import get_db
from app.core.security import decode_access_token

security_scheme = HTTPBearer(auto_error=False)


async def get_current_pilot(
    credentials: HTTPAuthorizationCredentials | None = Depends(security_scheme),
    db: AsyncSession = Depends(get_db),
):
    from app.models.live_models import Pilot

    if credentials is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    payload = decode_access_token(credentials.credentials)
    if payload is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

    sub_val = payload.get("sub")
    if sub_val is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

    try:
        pilot_id = int(sub_val)
    except (ValueError, TypeError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

    result = await db.execute(select(Pilot).where(Pilot.id == pilot_id))
    pilot = result.scalar_one_or_none()
    if pilot is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Pilot not found")

    return pilot


async def is_staff(db: AsyncSession, pilot) -> bool:
    """Return True if pilot is a global admin, cargo full admin, or has any `staff_roles` row."""
    if is_global_admin_pilot(pilot) or is_cargo_full_admin_pilot(pilot):
        return True
    from app.models.live_models import StaffRole

    role_res = await db.execute(
        select(StaffRole.id).where(StaffRole.user_id == pilot.id).limit(1)
    )
    return role_res.scalar_one_or_none() is not None


def is_cargo_full_admin(pilot) -> bool:
    return is_cargo_full_admin_pilot(pilot)


async def is_executive_pilot(db: AsyncSession, pilot) -> bool:
    """Return True if pilot is a global admin (QRV001-QRV004) or holds Executive staff level."""
    if is_global_admin_pilot(pilot):
        return True
    from app.models.live_models import StaffRole

    role_res = await db.execute(
        select(StaffRole.id)
        .where(
            StaffRole.user_id == pilot.id,
            StaffRole.level == "Executive",
        )
        .limit(1)
    )
    return role_res.scalar_one_or_none() is not None


async def get_current_cargo_admin(
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
):
    if is_cargo_full_admin_pilot(pilot):
        return pilot

    from app.models.live_models import StaffRole

    role_res = await db.execute(
        select(StaffRole.id)
        .where(
            StaffRole.user_id == pilot.id,
            StaffRole.level.in_(("Executive", "Manager")),
        )
        .limit(1)
    )
    if role_res.scalar_one_or_none() is not None:
        return pilot

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Cargo full admin access required (Executive, Manager, or QRV001–QRV005)",
    )


async def get_current_vip_admin(
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
):
    if is_global_admin_pilot(pilot):
        return pilot

    from app.models.live_models import StaffRole

    role_res = await db.execute(
        select(StaffRole.id)
        .where(
            StaffRole.user_id == pilot.id,
            StaffRole.level.in_(("Executive", "Manager")),
        )
        .limit(1)
    )
    if role_res.scalar_one_or_none() is not None:
        return pilot

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="VIP admin access required (Executive or Manager)",
    )


async def get_current_staff(
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
):
    if await is_staff(db, pilot):
        return pilot

    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Staff access required")


async def get_current_admin(
    pilot=Depends(get_current_pilot),
):
    if is_global_admin_pilot(pilot):
        return pilot

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Admin access required (QRV001–QRV004)",
    )


async def get_current_access(
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
):
    return await resolve_access(db, pilot)
