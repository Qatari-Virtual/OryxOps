from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_pilot, is_staff_pilot
from app.models.live_models import Pilot
from app.services.pilot_utils import get_pilot_avatar

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/me")
@router.get("/me/")
async def get_me(
    pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
):
    from app.models.live_models import Permission, AwardGranted

    clean_callsign = pilot.callsign.strip().upper() if pilot.callsign else ""
    is_executive = clean_callsign in ["QRV001", "QRV002", "QRV003", "QRV004"]

    # Executive priority check: full access to everything automatically
    if is_executive:
        is_admin = True
        has_award_9 = True
        has_pilot_access = True
    else:
        # Check Admin permission in permissions table
        perm_res = await db.execute(
            select(Permission).where(
                Permission.userid == pilot.id,
                Permission.name == "admin",
            ).limit(1)
        )
        is_admin = perm_res.scalar_one_or_none() is not None

        # Check Award 9 in awards_granted table
        award_res = await db.execute(
            select(AwardGranted).where(
                AwardGranted.pilotid == pilot.id,
                AwardGranted.awardid == 9,
            ).limit(1)
        )
        has_award_9 = award_res.scalar_one_or_none() is not None
        has_pilot_access = has_award_9 or is_admin

    return {
        "id": pilot.id,
        "callsign": pilot.callsign.strip() if pilot.callsign else "",
        "name": pilot.name.strip() if pilot.name else "",
        "email": pilot.email,
        "grade": pilot.grade,
        "transhours": pilot.transhours,
        "transflights": pilot.transflights,
        "discordid": pilot.discordid,
        "status": pilot.status,
        "joined": str(pilot.joined) if pilot.joined else None,
        "avatar": get_pilot_avatar(pilot),
        "is_executive": is_executive,
        "is_admin": is_admin,
        "is_staff": await is_staff_pilot(db, pilot),
        "has_award_9": has_award_9,
        "has_pilot_access": has_pilot_access,
        "simbrief_id": pilot.simbrief_id,
    }

