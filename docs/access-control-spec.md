# Unified Access Control & Roles Spec (`staff_roles` SSOT)

> **Status:** Approved & implementing (based on production `staff_roles` screenshot & leadership rule).  
> **Core Policy:**
> 1. **`staff_roles` table is the single source of truth** for all staff membership, levels (`Executive` / `Manager` / `Staff`), and role titles (`role_name`).
> 2. **A pilot may have multiple `staff_roles` rows** (e.g., `user_id = 1249` holds both `Social Media Coordinator` and `Recruiter`). All queries must fetch **all** rows (never `scalar_one_or_none()` without `.limit(1)`), and always `.strip()` `role_name`.
> 3. **Only 4 Global Admins exist: `QRV001`, `QRV002`, `QRV003`, `QRV004`.** DB rows with `staff_roles.level = 'Executive'` (e.g., CHRO / CMO) grant `is_staff = true` and `staff_level = "Executive"`, **not** global `is_admin`.
> 4. **All staff automatically get pilot access** (`has_pilot_access = is_staff or has_award_9`), fixing `QRV018` and `QRV131` seeing *"Pilot access required"*.
> 5. **Cargo Full Admin (all 7 `/cargo/admin` tabs):** granted to global admins (`QRV001`–`QRV004`), `QRV005` override, and any `staff_roles` member with `level = 'Executive'` or `'Manager'`. `Staff`-level members only see and edit **Airports** and **Tiers & Templates**.

---

## 1. Access Matrix (Single Source of Truth)

| Flag | Rule | Where Enforced |
| :--- | :--- | :--- |
| `is_admin` / `is_executive` | `callsign in {"QRV001", "QRV002", "QRV003", "QRV004"}` | `get_current_admin`, `<AdminRoute>`, `settings.py`, `Admin.tsx`, `Handbook.tsx` |
| `can_manage_rates` | Same as `is_admin` (`QRV001`–`QRV004`) | `settings.py` (`econ_*`, `repu_*`), `Admin.tsx` Rate Changer tab |
| `can_manage_cargo_admin` | `is_admin` OR `callsign in {"QRV001"–"QRV005"}` OR `staff_level in ("Executive", "Manager")` | `get_current_cargo_admin`, `CargoAdmin.tsx` (all 7 tabs) |
| `staff_roles` | All rows in `staff_roles` for `pilot.id` (trimmed `role_name`) | `resolve_access()` |
| `staff_level` | Highest `level` among `staff_roles` (`Executive > Manager > Staff`), else `None` | `resolve_access()` |
| `is_staff` | `is_admin` OR `can_manage_cargo_admin` OR `len(staff_roles) > 0` | `get_current_staff`, `<StaffRoute>`, `bidding.py`, `transfers.py`, `schedules.py`, `staff_ops.py`, `Layout.tsx`, `CargoAdmin.tsx`, `OperationsBoard.tsx` |
| `has_award_9` | Row exists in `awards_granted` with `awardid = 9` (or `is_admin`) | `resolve_access()` |
| `has_pilot_access` | `is_staff` OR `has_award_9` | `<PilotAccessRoute>`, `Layout.tsx` |
| `permissions` | Lowercased distinct `permissions.name` rows for `pilot.id` | Fine-grained helpers only (e.g., `opsmanage` on `bookings.py`) |

---

## 2. Backend Files

- **New:** `backend/app/core/access.py` — `ADMIN_CALLSIGNS`, `CARGO_FULL_ADMIN_CALLSIGNS`, `StaffRoleEntry`, `AccessProfile`, `resolve_access(db, pilot)`.
- **Refactor:** `backend/app/core/dependencies.py` — thin FastAPI wrappers calling `resolve_access()` (`get_current_staff`, `get_current_admin`, `get_current_cargo_admin`, `get_current_rate_admin`, `require_permission`).
- **Refactor:** `backend/app/api/endpoints/auth.py` — `GET /api/auth/me` serializes `resolve_access()` directly.
- **Clean up inline queries:**
  - `backend/app/api/endpoints/bidding.py` (fixes `MultipleResultsFound` crash for multi-role staff!)
  - `backend/app/api/endpoints/transfers.py` (fixes `MultipleResultsFound` crash for multi-role staff!)
  - `backend/app/api/endpoints/bookings.py`
  - `backend/app/api/endpoints/schedules.py` (`check_group_access` & `_check_pilot_is_staff`)
  - `backend/app/api/endpoints/settings.py`

## 3. Frontend Files

- **New:** `frontend/src/types/auth.ts` — typed `AuthUser` & `StaffRoleEntry`.
- **New:** `frontend/src/lib/access.ts` — `isAdmin`, `isExecutive`, `isStaff`, `hasPilotAccess`, `canManageRates`, `canManageCargoAdmin`, `canAccessCargoAdmin`, `hasStaffRole`, `hasPermission` (zero hardcoded callsigns in components).
- **Update:** `authSlice.ts`, `App.tsx` (`PilotAccessRoute`, `StaffRoute`, `AdminRoute`), `Layout.tsx`, `CargoAdmin.tsx`, `Handbook.tsx`, `Admin.tsx`, `AircraftDetail.tsx`, `FleetRegistry.tsx`.

## 4. Tests

- **New:** `backend/tests/test_access.py`
- **New:** `frontend/src/lib/__tests__/access.test.ts`
- **Update:** `backend/tests/test_cargo.py` (align with unified `resolve_access` if needed) & `frontend/src/components/layout/__tests__/Layout.test.tsx`.
