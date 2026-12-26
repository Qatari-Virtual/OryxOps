import { describe, expect, it } from "vitest";
import {
  canAccessCargoAdmin,
  canManageCargoAdmin,
  canManageRates,
  hasPermission,
  hasPilotAccess,
  hasStaffRole,
  isAdmin,
  isExecutive,
  isStaff,
} from "../access";
import type { AuthUser } from "@/types/auth";

const basePilot: AuthUser = {
  id: 500,
  callsign: "QRV500",
  name: "Test Pilot",
  has_award_9: true,
  has_pilot_access: true,
  is_staff: false,
  is_admin: false,
  is_executive: false,
  can_manage_rates: false,
  can_manage_cargo_admin: false,
  staff_level: null,
  staff_roles: [],
  permissions: [],
};

describe("unified access helpers", () => {
  it("returns false for null/undefined user", () => {
    expect(isAdmin(null)).toBe(false);
    expect(isExecutive(undefined)).toBe(false);
    expect(isStaff(null)).toBe(false);
    expect(hasPilotAccess(null)).toBe(false);
    expect(canManageRates(null)).toBe(false);
    expect(canManageCargoAdmin(null)).toBe(false);
    expect(canAccessCargoAdmin(null)).toBe(false);
  });

  it("grants global admin flags strictly to admins", () => {
    const admin: AuthUser = {
      ...basePilot,
      callsign: "QRV001",
      is_admin: true,
      is_executive: true,
      is_staff: true,
      can_manage_rates: true,
      can_manage_cargo_admin: true,
    };
    expect(isAdmin(admin)).toBe(true);
    expect(isExecutive(admin)).toBe(true);
    expect(isStaff(admin)).toBe(true);
    expect(hasPilotAccess(admin)).toBe(true);
    expect(canManageRates(admin)).toBe(true);
    expect(canManageCargoAdmin(admin)).toBe(true);
    expect(canAccessCargoAdmin(admin)).toBe(true);
  });

  it("treats staff_roles members as staff with pilot access even without Award 9", () => {
    const staff: AuthUser = {
      ...basePilot,
      callsign: "QRV018",
      has_award_9: false,
      has_pilot_access: true,
      is_staff: true,
      staff_level: "Staff",
      staff_roles: [{ level: "Staff", role_name: "Route Coordinator" }],
    };
    expect(isStaff(staff)).toBe(true);
    expect(hasPilotAccess(staff)).toBe(true);
    expect(isAdmin(staff)).toBe(false);
    expect(canManageRates(staff)).toBe(false);
    expect(canManageCargoAdmin(staff)).toBe(false);
    expect(canAccessCargoAdmin(staff)).toBe(true);
    expect(hasStaffRole(staff, "route coordinator")).toBe(true);
  });

  it("grants full Cargo Admin to Executive and Manager staff_roles levels", () => {
    const manager: AuthUser = {
      ...basePilot,
      callsign: "QRV029",
      is_staff: true,
      staff_level: "Manager",
      staff_roles: [{ level: "Manager", role_name: "Fleet Manager" }],
    };
    const executive: AuthUser = {
      ...basePilot,
      callsign: "QRV735",
      is_staff: true,
      staff_level: "Executive",
      staff_roles: [{ level: "Executive", role_name: "Chief Human Resources Officer" }],
    };
    expect(isAdmin(manager)).toBe(false);
    expect(canManageCargoAdmin(manager)).toBe(true);
    expect(canAccessCargoAdmin(manager)).toBe(true);
    expect(isAdmin(executive)).toBe(false);
    expect(canManageCargoAdmin(executive)).toBe(true);
    expect(canAccessCargoAdmin(executive)).toBe(true);
  });

  it("treats QRV005 cargo full admin properly without global admin", () => {
    const cargoAdmin: AuthUser = {
      ...basePilot,
      callsign: "QRV005",
      is_staff: true,
      can_manage_cargo_admin: true,
    };
    expect(isAdmin(cargoAdmin)).toBe(false);
    expect(canManageRates(cargoAdmin)).toBe(false);
    expect(isStaff(cargoAdmin)).toBe(true);
    expect(canManageCargoAdmin(cargoAdmin)).toBe(true);
    expect(canAccessCargoAdmin(cargoAdmin)).toBe(true);
  });

  it("checks permissions case-insensitively", () => {
    const user: AuthUser = { ...basePilot, permissions: ["opsmanage"] };
    expect(hasPermission(user, "OpsManage")).toBe(true);
    expect(hasPermission(user, "admin")).toBe(false);
  });

  it("denies regular pilots without Award 9", () => {
    const trainee: AuthUser = {
      ...basePilot,
      has_award_9: false,
      has_pilot_access: false,
    };
    expect(hasPilotAccess(trainee)).toBe(false);
    expect(isStaff(trainee)).toBe(false);
    expect(canAccessCargoAdmin(trainee)).toBe(false);
  });
});
