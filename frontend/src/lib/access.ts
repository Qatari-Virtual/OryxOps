import type { AuthUser, StaffLevel } from "@/types/auth";

type AccessLikeUser = Partial<AuthUser> | null | undefined;

const LEVEL_RANK: Record<StaffLevel, number> = {
  Staff: 1,
  Manager: 2,
  Executive: 3,
};

/** Global admins (`QRV001`–`QRV004`) as resolved by `/api/auth/me`. */
export function isAdmin(user: AccessLikeUser): boolean {
  return Boolean(user?.is_admin || user?.is_executive);
}

/** Alias for executive-level global admins (`QRV001`–`QRV004`). */
export function isExecutive(user: AccessLikeUser): boolean {
  return Boolean(user?.is_executive || user?.is_admin);
}

/** True for global admins, cargo full admins, and any pilot with a `staff_roles` row. */
export function isStaff(user: AccessLikeUser): boolean {
  if (!user) return false;
  if (isAdmin(user) || user.is_staff || user.can_manage_cargo_admin) return true;
  return Boolean(user.staff_roles && user.staff_roles.length > 0);
}

/** True for all staff (auto-granted) and pilots holding Award ID 9. */
export function hasPilotAccess(user: AccessLikeUser): boolean {
  if (!user) return false;
  return isStaff(user) || Boolean(user.has_pilot_access || user.has_award_9);
}

/** Rate Changer access (strictly `QRV001`–`QRV004`). */
export function canManageRates(user: AccessLikeUser): boolean {
  if (!user) return false;
  return Boolean(user.can_manage_rates || isAdmin(user));
}

/** Full Cargo Admin control (all 7 tabs — Executives, Managers, and `QRV001`–`QRV005`). */
export function canManageCargoAdmin(user: AccessLikeUser): boolean {
  if (!user) return false;
  return Boolean(
    user.can_manage_cargo_admin ||
      isAdmin(user) ||
      hasStaffLevel(user, "Manager"),
  );
}

/** Access to `/vip/admin` route (Executive, Manager, or global admins only). */
export function canManageVipAdmin(user: AccessLikeUser): boolean {
  if (!user) return false;
  return isAdmin(user) || hasStaffLevel(user, "Manager");
}

/** Access to `/cargo/admin` route (full cargo admins see 7 tabs; other staff see Airports & Tiers). */
export function canAccessCargoAdmin(user: AccessLikeUser): boolean {
  return canManageCargoAdmin(user) || isStaff(user);
}

/** True if the user holds at least the given `staff_roles.level`. */
export function hasStaffLevel(user: AccessLikeUser, minLevel: StaffLevel): boolean {
  if (!user) return false;
  if (isAdmin(user)) return true;
  if (!user.staff_level) return false;
  return LEVEL_RANK[user.staff_level] >= LEVEL_RANK[minLevel];
}

/** Case-insensitive check against the user's `staff_roles` titles. */
export function hasStaffRole(user: AccessLikeUser, roleName: string): boolean {
  if (!user?.staff_roles?.length) return false;
  const target = roleName.trim().toLowerCase();
  return user.staff_roles.some((r) => r.role_name.trim().toLowerCase() === target);
}

/** Case-insensitive check against the user's `permissions` names. */
export function hasPermission(user: AccessLikeUser, permissionName: string): boolean {
  if (!user?.permissions?.length) return false;
  const target = permissionName.trim().toLowerCase();
  return user.permissions.some((p) => p.trim().toLowerCase() === target);
}
