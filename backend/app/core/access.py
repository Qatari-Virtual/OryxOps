"""Single source of truth for OryxOps access control and staff roles.

Policy:
- `staff_roles` table is the single source of truth for all staff membership,
  levels (`Executive`, `Manager`, `Staff`), and titles (`role_name`).
- Only `QRV001`–`QRV004` are global admins (`is_admin`, `is_executive`, `can_manage_rates`).
- Cargo Full Admin (all 7 `/cargo/admin` tabs): `QRV001`–`QRV005`, plus any pilot whose
  `staff_roles.level` is `Executive` or `Manager`. `Staff` level can only edit Airports & Templates.
- All staff (`is_staff`) automatically receive `has_pilot_access`.
- A pilot may hold multiple `staff_roles` rows; always fetch all rows and strip `role_name`.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

StaffLevel = Literal["Executive", "Manager", "Staff"]

ADMIN_CALLSIGNS = frozenset({"QRV001", "QRV002", "QRV003", "QRV004"})
CARGO_FULL_ADMIN_CALLSIGNS = frozenset({"QRV001", "QRV002", "QRV003", "QRV004", "QRV005"})

_LEVEL_RANK: dict[str, int] = {
    "Staff": 1,
    "Manager": 2,
    "Executive": 3,
}


def normalize_callsign(pilot) -> str:
    return (getattr(pilot, "callsign", None) or "").strip().upper()


def is_global_admin_pilot(pilot) -> bool:
    return normalize_callsign(pilot) in ADMIN_CALLSIGNS


def is_cargo_full_admin_pilot(pilot) -> bool:
    return normalize_callsign(pilot) in CARGO_FULL_ADMIN_CALLSIGNS


@dataclass(frozen=True)
class StaffRoleEntry:
    level: StaffLevel
    role_name: str

    def to_dict(self) -> dict[str, str]:
        return {"level": self.level, "role_name": self.role_name}


@dataclass(frozen=True)
class AccessProfile:
    is_admin: bool
    is_executive: bool
    is_staff: bool
    can_manage_rates: bool
    can_manage_cargo_admin: bool
    has_award_9: bool
    has_pilot_access: bool
    staff_level: StaffLevel | None
    staff_roles: tuple[StaffRoleEntry, ...]
    permissions: tuple[str, ...]

    def to_auth_dict(self) -> dict[str, object]:
        return {
            "is_executive": self.is_executive,
            "is_admin": self.is_admin,
            "is_staff": self.is_staff,
            "can_manage_rates": self.can_manage_rates,
            "can_manage_cargo_admin": self.can_manage_cargo_admin,
            "has_award_9": self.has_award_9,
            "has_pilot_access": self.has_pilot_access,
            "staff_level": self.staff_level,
            "staff_roles": [r.to_dict() for r in self.staff_roles],
            "permissions": list(self.permissions),
        }


async def resolve_access(db: AsyncSession, pilot) -> AccessProfile:
    """Resolve a pilot's complete access profile from callsign policy + DB tables."""
    from app.models.live_models import AwardGranted, Permission, StaffRole

    is_admin = is_global_admin_pilot(pilot)
    can_manage_cargo_admin = is_cargo_full_admin_pilot(pilot)

    # Fetch ALL staff_roles rows (a pilot may hold multiple roles, e.g., user_id=1249)
    role_res = await db.execute(
        select(StaffRole).where(StaffRole.user_id == pilot.id)
    )
    role_rows = role_res.scalars().all()
    staff_roles = tuple(
        StaffRoleEntry(
            level=r.level,
            role_name=(r.role_name or "").strip(),
        )
        for r in role_rows
        if r.level in _LEVEL_RANK
    )

    staff_level: StaffLevel | None = None
    best_rank = 0
    for entry in staff_roles:
        rank = _LEVEL_RANK.get(entry.level, 0)
        if rank > best_rank:
            best_rank = rank
            staff_level = entry.level

    # Load fine-grained permission names (lowercased, deduplicated)
    perm_res = await db.execute(
        select(Permission.name).where(Permission.userid == pilot.id)
    )
    raw_perms = perm_res.scalars().all()
    permissions = tuple(
        sorted({str(p).strip().lower() for p in raw_perms if p and str(p).strip()})
    )

    if is_admin:
        has_award_9 = True
    else:
        award_res = await db.execute(
            select(AwardGranted.awardid)
            .where(
                AwardGranted.pilotid == pilot.id,
                AwardGranted.awardid == 9,
            )
            .limit(1)
        )
        has_award_9 = award_res.scalar_one_or_none() is not None

    is_staff = is_admin or can_manage_cargo_admin or bool(staff_roles)
    can_manage_cargo_admin = (
        is_admin
        or can_manage_cargo_admin
        or staff_level in ("Executive", "Manager")
    )
    has_pilot_access = is_staff or has_award_9

    return AccessProfile(
        is_admin=is_admin,
        is_executive=is_admin,
        is_staff=is_staff,
        can_manage_rates=is_admin,
        can_manage_cargo_admin=can_manage_cargo_admin,
        has_award_9=has_award_9,
        has_pilot_access=has_pilot_access,
        staff_level=staff_level,
        staff_roles=staff_roles,
        permissions=permissions,
    )
