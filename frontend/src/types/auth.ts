export type StaffLevel = "Executive" | "Manager" | "Staff";

export interface StaffRoleEntry {
  level: StaffLevel;
  role_name: string;
}

export interface AuthUser {
  id: number;
  callsign: string;
  name: string;
  email?: string | null;
  username?: string | null;
  grade?: string | number | null;
  token_balance?: number;
  transhours?: number | null;
  transflights?: number | null;
  discordid?: string | null;
  status?: number | string | null;
  joined?: string | null;
  avatar?: string | null;
  simbrief_id?: string | null;
  is_executive?: boolean;
  is_admin?: boolean;
  is_staff?: boolean;
  can_manage_rates?: boolean;
  can_manage_cargo_admin?: boolean;
  has_award_9?: boolean;
  has_pilot_access?: boolean;
  staff_level?: StaffLevel | null;
  staff_roles?: StaffRoleEntry[];
  permissions?: string[];
}
