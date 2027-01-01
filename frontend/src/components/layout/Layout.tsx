import { useState, useEffect } from "react";
import { Outlet, Link, NavLink, useLocation } from "react-router-dom";
import {
  RiArrowLeftDoubleLine,
  RiArrowRightDoubleLine,
  RiBox3Line,
  RiDashboard3Line,
  RiRouteLine,
  RiGridLine,
  RiTrophyLine,
  RiBarChart2Line,
  RiBarChartBoxLine,
  RiFlightTakeoffLine,
  RiGlobalLine,
  RiMap2Line,
  RiMenuLine,
  RiMoonLine,
  RiPlaneLine,
  RiRocket2Fill,
  RiShieldCheckLine,
  RiSettings3Line,
  RiEarthLine,
  RiSunLine,
  RiVipCrownLine,
  RiWifiOffLine,
  type RemixiconComponentType,
} from "@remixicon/react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useAppSelector } from "../../store/hooks";
import { canManageVipAdmin as checkCanManageVipAdmin, hasPilotAccess as checkPilotAccess, isAdmin as checkIsAdmin, isExecutive as checkIsExecutive, isStaff as checkIsStaff } from "../../lib/access";
import { signOut } from "../../lib/sso";
import { useOnline } from "../../hooks/useOnline";
import { api } from "../../api/client";

interface NavItem {
  path: string;
  label: string;
  icon: RemixiconComponentType;
}

const pilotNavItems: NavItem[] = [
  { path: "/", label: "My Scheduled Flights", icon: RiFlightTakeoffLine },
  { path: "/fleet", label: "Available Fleet", icon: RiPlaneLine },
  { path: "/live-fleet", label: "Live Fleet", icon: RiGlobalLine },
  { path: "/tracker", label: "Fleet Tracker", icon: RiMap2Line },
  { path: "/statistics", label: "My Statistics", icon: RiBarChartBoxLine },
];

const cargoNavItems: NavItem[] = [
  { path: "/cargo", label: "Cargo", icon: RiBox3Line },
  { path: "/cargo/map", label: "Cargo Map", icon: RiEarthLine },
];

// The TASK-8 staff operations pages (board, planner, analytics) join this group.
const staffOpsNavItems: NavItem[] = [
  { path: "/staff/ops", label: "Operations Board", icon: RiDashboard3Line },
  { path: "/staff/planner", label: "Schedule Planner", icon: RiRouteLine },
  { path: "/staff/route-map", label: "Route Map", icon: RiEarthLine },
  { path: "/staff/analytics/routes", label: "Route Analytics", icon: RiBarChart2Line },
  { path: "/staff/analytics/pilots", label: "Pilot Activity", icon: RiTrophyLine },
  { path: "/staff/analytics/aircraft", label: "Aircraft Utilisation", icon: RiGridLine },
];

const staffNavItems: NavItem[] = [
  { path: "/admin/track", label: "Guard Console", icon: RiShieldCheckLine },
];

const adminNavItems: NavItem[] = [
  { path: "/admin/settings", label: "Settings", icon: RiSettings3Line },
  { path: "/admin/pax-lab", label: "Pax Cabin Lab", icon: RiGridLine },
];

const cargoAdminNavItems: NavItem[] = [
  { path: "/cargo/admin", label: "Cargo Admin", icon: RiBox3Line },
];

const vipNavItems: NavItem[] = [
  { path: "/vip", label: "VIP Operations", icon: RiVipCrownLine },
];

const vipAdminNavItems: NavItem[] = [
  { path: "/vip/admin", label: "VIP Admin", icon: RiVipCrownLine },
];

// Tailwind `lg`, where the sidebar replaces the drawer.
const DESKTOP_MIN_WIDTH = 1024;

function NavLinks({ items, collapsed }: { items: NavItem[]; collapsed: boolean }) {
  return items.map(({ path, label, icon: Icon }) => (
    <NavLink
      key={path}
      to={path}
      end={path === "/" || path === "/cargo"}
      title={collapsed ? label : undefined}
      className={({ isActive }) =>
        cn(
          "flex items-center rounded-xl text-sm font-semibold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
          collapsed ? "justify-center py-2.5" : "gap-3 px-3 py-2.5",
          isActive
            ? "bg-primary text-primary-foreground"
            : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        )
      }
    >
      <Icon size={20} className="flex-shrink-0" aria-hidden="true" />
      <span className={collapsed ? "sr-only" : "truncate"}>{label}</span>
    </NavLink>
  ));
}

interface SidebarContentProps {
  user: any;
  theme: string;
  navLabel: string;
  collapsed?: boolean;
}

function SidebarContent({ user, theme, navLabel, collapsed = false }: SidebarContentProps) {
  const isStaff = checkIsStaff(user);
  const canManageVipAdmin = checkCanManageVipAdmin(user);
  const hasPilotAccess = checkPilotAccess(user);
  const logoTone = theme === "dark" ? "white" : "colored";

  return (
    <>
      <div
        className={cn(
          "h-14 flex items-center justify-center border-b border-border flex-shrink-0",
          collapsed ? "px-2" : "px-5",
        )}
      >
        <Link to="/" className="flex items-center justify-center h-12">
          <img
            src={collapsed ? `/logo_only_${logoTone}.webp` : `/oryxops_logo_${logoTone}.webp`}
            alt="OryxOps"
            className={cn("w-auto object-contain", collapsed ? "max-h-10" : "max-h-12")}
          />
        </Link>
      </div>

      <nav
        aria-label={navLabel}
        className={cn(
          "flex-1 overflow-y-auto py-3 space-y-1",
          collapsed ? "px-1.5 no-scrollbar" : "px-3",
        )}
      >
        {hasPilotAccess && <NavLinks items={pilotNavItems} collapsed={collapsed} />}
        {hasPilotAccess && (
          <div className="pt-3 mt-3 border-t border-border space-y-1">
            {!collapsed && (
              <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Cargo
              </p>
            )}
            <NavLinks items={cargoNavItems} collapsed={collapsed} />
            {isStaff && <NavLinks items={cargoAdminNavItems} collapsed={collapsed} />}
          </div>
        )}
        {canManageVipAdmin && (
          <div className="pt-3 mt-3 border-t border-border space-y-1">
            {!collapsed && (
              <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                VIP
              </p>
            )}
            <NavLinks items={vipNavItems} collapsed={collapsed} />
            <NavLinks items={vipAdminNavItems} collapsed={collapsed} />
          </div>
        )}
        {isStaff && (
          <div className="pt-3 mt-3 border-t border-border space-y-1">
            {!collapsed && (
              <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Staff Operations
              </p>
            )}
            <NavLinks items={staffOpsNavItems} collapsed={collapsed} />
          </div>
        )}
        {isStaff && (
          <div className="pt-3 mt-3 border-t border-border space-y-1">
            <NavLinks items={staffNavItems} collapsed={collapsed} />
            {checkIsAdmin(user) && <NavLinks items={adminNavItems} collapsed={collapsed} />}
          </div>
        )}
      </nav>

      <div
        className={cn(
          "border-t border-border p-4 flex items-center",
          collapsed ? "justify-center" : "gap-3",
        )}
      >
        <img
          src={
            user?.avatar ||
            `https://api.dicebear.com/7.x/bottts/svg?seed=${user?.callsign || "default"}`
          }
          alt=""
          className="w-9 h-9 rounded-full flex-shrink-0 bg-brand"
        />
        {!collapsed && (
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground truncate">
              {user?.name || user?.callsign || "Pilot"}
            </p>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <p className="truncate">{user?.callsign}</p>
              <button
                onClick={() => void signOut()}
                className="hover:text-primary transition-colors"
              >
                · Sign out
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

export default function Layout() {
  const location = useLocation();
  const online = useOnline();
  const { user } = useAppSelector((s) => s.auth);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [pendingApprovals, setPendingApprovals] = useState<number>(0);
  const [notifyingPilots, setNotifyingPilots] = useState<boolean>(false);

  const fetchNotificationCounts = async () => {
    try {
      const res = await api.get<{ pending_approvals: number }>("/schedules/pending-notifications");
      if (res) {
        setPendingApprovals(res.pending_approvals || 0);
      }
    } catch {
      // ignore background errors
    }
  };

  useEffect(() => {
    fetchNotificationCounts();
    const interval = setInterval(fetchNotificationCounts, 8000);
    const handleRefresh = () => fetchNotificationCounts();
    window.addEventListener("refresh_notifications", handleRefresh);
    return () => {
      clearInterval(interval);
      window.removeEventListener("refresh_notifications", handleRefresh);
    };
  }, []);

  const handleNotifyPilots = async () => {
    setNotifyingPilots(true);
    try {
      const res = await api.post<{ detail: string; count: number }>("/schedules/notify-pilots");
      alert(res.detail || "Notifications sent to Pilots on Discord!");
      setPendingApprovals(0);
    } catch (err: any) {
      alert("Failed to notify pilots: " + (err?.response?.data?.detail || err.message));
    } finally {
      setNotifyingPilots(false);
    }
  };

  const isExecutive = checkIsExecutive(user);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    return localStorage.getItem("sidebar_collapsed") === "true";
  });

  const [theme, setTheme] = useState(() => {
    return localStorage.getItem("theme") || "light";
  });

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

  useEffect(() => {
    setDrawerOpen(false);
  }, [location]);

  // The drawer is modal, so it must not stay open behind the desktop sidebar.
  useEffect(() => {
    if (!drawerOpen) return;
    const closeOnDesktop = () => {
      if (window.innerWidth >= DESKTOP_MIN_WIDTH) setDrawerOpen(false);
    };
    window.addEventListener("resize", closeOnDesktop);
    return () => window.removeEventListener("resize", closeOnDesktop);
  }, [drawerOpen]);

  const toggleSidebarCollapsed = () => {
    const nextVal = !sidebarCollapsed;
    setSidebarCollapsed(nextVal);
    localStorage.setItem("sidebar_collapsed", String(nextVal));
  };

  const themeLabel = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  const collapseLabel = sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar";

  return (
    <div className="flex h-dvh overflow-hidden pt-(--safe-top) pr-(--safe-right) pb-(--safe-bottom) pl-(--safe-left)">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "hidden lg:flex sticky top-0 h-full flex-shrink-0 flex-col border-r border-border bg-card transition-[width] duration-300",
          sidebarCollapsed ? "w-20" : "w-64",
        )}
      >
        <SidebarContent
          user={user}
          theme={theme}
          navLabel="Primary"
          collapsed={sidebarCollapsed}
        />
      </aside>

      {/* Main area */}
      {/* `relative` keeps absolutely positioned content, such as screen-reader text, from scrolling the page too. */}
      <div className="relative flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Top bar */}
        <header className="h-14 border-b border-border bg-card flex items-center px-3 sm:px-4 gap-2 sm:gap-4 flex-shrink-0 sticky top-0 z-20">
          {/* Mobile drawer */}
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <button
                className="lg:hidden p-1 rounded-lg text-muted-foreground hover:text-primary transition-colors"
                aria-label="Open navigation"
              >
                <RiMenuLine size={24} aria-hidden="true" />
              </button>
            </SheetTrigger>
            <SheetContent
              side="left"
              aria-describedby={undefined}
              className="flex w-72 flex-col gap-0 p-0"
            >
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <SidebarContent user={user} theme={theme} navLabel="Mobile" />
            </SheetContent>
          </Sheet>

          <button
            onClick={toggleSidebarCollapsed}
            className="hidden lg:block text-muted-foreground hover:text-primary transition-colors p-1 rounded-lg hover:bg-accent"
            aria-label={collapseLabel}
            title={collapseLabel}
          >
            {sidebarCollapsed ? (
              <RiArrowRightDoubleLine size={20} aria-hidden="true" />
            ) : (
              <RiArrowLeftDoubleLine size={20} aria-hidden="true" />
            )}
          </button>

          <div className="flex-1" />
          <div className="flex items-center gap-1.5 sm:gap-3">
            {pendingApprovals > 0 && isExecutive && (
              <button
                onClick={handleNotifyPilots}
                disabled={notifyingPilots}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs px-3.5 py-1.5 rounded-full shadow-md transition-all flex items-center gap-1.5 cursor-pointer animate-pulse"
                title="Click to notify Pilots on Discord about approved schedules"
              >
                <RiRocket2Fill size={14} aria-hidden="true" />
                <span className="hidden lg:inline">{notifyingPilots ? "Sending..." : `Notify Pilots (${pendingApprovals} Approved)`}</span>
              </button>
            )}

            {!online && (
              <p
                role="status"
                className="flex items-center gap-1.5 text-sm font-semibold text-amber-600 dark:text-amber-400"
              >
                <RiWifiOffLine size={16} aria-hidden="true" />
                You are offline
              </p>
            )}

            <button
              onClick={toggleTheme}
              className="text-muted-foreground hover:text-primary transition-colors p-2 rounded-xl hover:bg-accent flex items-center justify-center cursor-pointer"
              aria-label={themeLabel}
              title={themeLabel}
            >
              {theme === "dark" ? (
                <RiSunLine size={20} aria-hidden="true" />
              ) : (
                <RiMoonLine size={20} aria-hidden="true" />
              )}
            </button>
            <span className="text-sm font-semibold text-muted-foreground hidden sm:block">
              {user?.callsign}
            </span>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 min-w-0 w-full">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
