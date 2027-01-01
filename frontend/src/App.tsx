import { lazy, Suspense } from "react";
import { useState, useEffect } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { RiLockLine } from "@remixicon/react";
import { useAppDispatch, useAppSelector } from "./store/hooks";
import { canAccessCargoAdmin, canManageVipAdmin, hasPilotAccess, isAdmin, isExecutive, isStaff } from "./lib/access";
import { fetchMe, isRefusal, logout } from "./store/slices/authSlice";
import { fetchAircraftSpecs } from "./store/slices/aircraftSlice";

import { useOnline } from "./hooks/useOnline";
import Layout from "./components/layout/Layout";
import OfflineScreen from "./components/OfflineScreen";
import Dashboard from "./pages/Dashboard";
import MyStatistics from "./pages/MyStatistics";
import Groups from "./pages/Groups";
import GroupDetail from "./pages/GroupDetail";
import RouteDatabase from "./pages/RouteDatabase";
import Fleet from "./pages/Fleet";
import LiveFleet from "./pages/LiveFleet";
// MapLibre is large, so it loads with the page that needs it.
const CargoMap = lazy(() => import("./pages/cargo/CargoMap"));
const FleetTracker = lazy(() => import("./pages/FleetTracker"));
import FleetRegistry from "./pages/admin/FleetRegistry";
import AircraftDetail from "./pages/AircraftDetail";
import LiveTracker from "./pages/LiveTracker";
import Transfers from "./pages/Transfers";
import Admin from "./pages/Admin";
import OperationsBoard from "./pages/staff/OperationsBoard";
import SchedulePlanner from "./pages/staff/SchedulePlanner";
const RouteMapPage = lazy(() => import("./pages/staff/RouteMapPage"));
const RouteAnalytics = lazy(() => import("./pages/staff/RouteAnalytics"));
const PilotAnalytics = lazy(() => import("./pages/staff/PilotAnalytics"));
const AircraftAnalytics = lazy(() => import("./pages/staff/AircraftAnalytics"));
import CargoAdmin from "./pages/cargo/CargoAdmin";
import VipAdmin from "./pages/vip/VipAdmin";
import VipBoard from "./pages/vip/VipBoard";
import VipAssignmentCenter from "./pages/vip/VipAssignmentCenter";
import CargoFlight, { CargoDispatchRedirect } from "./pages/cargo/CargoFlight";
import CargoFleet from "./pages/cargo/CargoFleet";
import CargoFlightCenter from "./pages/cargo/CargoFlightCenter";
import Login from "./pages/Login";
import SsoCallback from "./pages/SsoCallback";
import Showcase from "./pages/Showcase";
import Handbook from "./pages/Handbook";

import AdminPilots from "./pages/admin/PilotsPage";
import AdminBidding from "./pages/admin/AdminBiddingPage";
import AdminAircraft from "./pages/admin/AircraftPage";
import AdminTransfers from "./pages/admin/TransfersPage";
import AdminWaves from "./pages/admin/WavesPage";
import AdminSettings from "./pages/admin/SettingsPage";
import PaxCabinLab from "./pages/admin/PaxCabinLab";
import IFCallback from "./pages/IFCallback";

function AuthInitializer({ children }: { children: React.ReactNode }) {
  const dispatch = useAppDispatch();
  const location = useLocation();
  const token = useAppSelector((state) => state.auth.token);
  const user = useAppSelector((state) => state.auth.user);
  const [initializing, setInitializing] = useState(true);
  const [unreachable, setUnreachable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const online = useOnline();

  useEffect(() => {
    const checkAuth = async () => {
      if (location.pathname === "/showcase" || location.pathname === "/design-system") {
  setInitializing(false);
  return;
}
      // The SSO landing page replaces any stored token itself.
      if (location.pathname === "/auth/sso") {
        setInitializing(false);
        return;
      }
      if (!token) {
        setInitializing(false);
        return;
      }
      try {
        const result = await dispatch(fetchMe());
        setUnreachable(false);
        if (fetchMe.rejected.match(result)) {
          if (isRefusal(result.error)) dispatch(logout());
          else setUnreachable(true);
        } else {
          dispatch(fetchAircraftSpecs());
        }
      } catch (err) {
        console.error("Auth check failed:", err);
        dispatch(logout());
      } finally {
        setInitializing(false);
      }
    };
    checkAuth();
}, [token, dispatch, location.pathname, online, attempt]);

  if (initializing) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-brand-dark text-white">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-brand-light mb-4"></div>
        <p className="text-sm text-gray-400">Loading OryxOps...</p>
      </div>
    );
  }

  // Once signed in the page stays, so nothing typed is lost.
  if (unreachable && token && !user) {
    return <OfflineScreen onRetry={() => setAttempt((count) => count + 1)} />;
  }

  return <>{children}</>;
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, token } = useAppSelector((state) => state.auth);

  if (!token) {
    return <Navigate to="/login" replace />;
  }

  if (!user) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-brand-dark text-white">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-brand-light mb-4"></div>
        <p className="text-sm text-gray-400">Loading profile...</p>
      </div>
    );
  }

  return <>{children}</>;
}

function PilotAccessRequired() {
  return (
    <div className="mx-auto max-w-md px-6 py-16 text-center">
      <RiLockLine size={32} className="mx-auto mb-4 text-primary" aria-hidden="true" />
      <h1 className="text-2xl font-extrabold text-foreground">Pilot access required</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Your account does not have OryxOps pilot access yet. Contact Qatari Virtual staff to
        request it.
      </p>
    </div>
  );
}

function PilotAccessRoute({ children }: { children: React.ReactNode }) {
  const { user } = useAppSelector((state) => state.auth);

  // Rendered in place: "/" is itself guarded, so redirecting there would loop.
  if (!hasPilotAccess(user)) {
    return <PilotAccessRequired />;
  }

  return <>{children}</>;
}

function StaffRoute({ children }: { children: React.ReactNode }) {
  const { user } = useAppSelector((state) => state.auth);

  if (!isStaff(user)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

function CargoAdminRoute({ children }: { children: React.ReactNode }) {
  const { user } = useAppSelector((state) => state.auth);

  if (!canAccessCargoAdmin(user)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

function VipAdminRoute({ children }: { children: React.ReactNode }) {
  const { user } = useAppSelector((state) => state.auth);
  if (!canManageVipAdmin(user)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const { user } = useAppSelector((state) => state.auth);

  if (!isAdmin(user)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

function ExecutiveRoute({ children }: { children: React.ReactNode }) {
  const { user } = useAppSelector((state) => state.auth);

  if (!isExecutive(user)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}


export default function App() {
  return (
    <AuthInitializer>
      <Routes>
        <Route path="/showcase" element={<Showcase />} />
        <Route path="/design-system" element={<Showcase />} />
        <Route path="/login" element={<Login />} />
        <Route path="/auth/sso" element={<SsoCallback />} />
        <Route path="/oauth/if-callback" element={<IFCallback />} />
        {/* Legacy EFB links: the flight HUD and ACARS panel live on "/" */}
        <Route path="/efb/*" element={<Navigate to="/" replace />} />
        {/* The Shop only sold proposal tokens, which no longer exist */}
        <Route path="/shop" element={<Navigate to="/" replace />} />
        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          {/* Full Pilot Routes - Requires Award ID 9 or Admin */}
          <Route path="/" element={<PilotAccessRoute><Dashboard /></PilotAccessRoute>} />
          <Route path="/fleet" element={<PilotAccessRoute><Fleet /></PilotAccessRoute>} />
          <Route path="/live-fleet" element={<PilotAccessRoute><LiveFleet /></PilotAccessRoute>} />
          <Route path="/tracker" element={<PilotAccessRoute><Suspense fallback={null}><FleetTracker /></Suspense></PilotAccessRoute>} />
          <Route path="/fleet/:id" element={<PilotAccessRoute><AircraftDetail /></PilotAccessRoute>} />
          <Route path="/statistics" element={<PilotAccessRoute><MyStatistics /></PilotAccessRoute>} />
          <Route path="/route-database" element={<PilotAccessRoute><RouteDatabase /></PilotAccessRoute>} />
          <Route path="/transfers" element={<PilotAccessRoute><Transfers /></PilotAccessRoute>} />
          <Route path="/handbook" element={<Handbook />} />
          <Route path="/handbook/:sectionId" element={<Handbook />} />

          {/* Admin Routes - Requires Admin Permission or Executive Callsign */}
          <Route path="/admin" element={<AdminRoute><Admin /></AdminRoute>} />
          <Route path="/admin/infinite-flight" element={<Navigate to="/admin/settings" replace />} />
          <Route path="/admin/track" element={<StaffRoute><LiveTracker /></StaffRoute>} />
          <Route path="/staff/ops" element={<StaffRoute><OperationsBoard /></StaffRoute>} />
          <Route path="/staff/planner" element={<StaffRoute><SchedulePlanner /></StaffRoute>} />
          <Route path="/staff/route-map" element={<StaffRoute><Suspense fallback={null}><RouteMapPage /></Suspense></StaffRoute>} />
          <Route path="/staff/analytics/routes" element={<StaffRoute><Suspense fallback={null}><RouteAnalytics /></Suspense></StaffRoute>} />
          <Route path="/staff/analytics/pilots" element={<StaffRoute><Suspense fallback={null}><PilotAnalytics /></Suspense></StaffRoute>} />
          <Route path="/staff/analytics/aircraft" element={<StaffRoute><Suspense fallback={null}><AircraftAnalytics /></Suspense></StaffRoute>} />
          <Route path="/admin/pilots" element={<AdminRoute><AdminPilots /></AdminRoute>} />
          <Route path="/admin/crew-roster" element={<Navigate to="/admin/pilots" replace />} />
          <Route path="/admin/aircraft" element={<AdminRoute><AdminAircraft /></AdminRoute>} />
          <Route path="/admin/transfers" element={<AdminRoute><AdminTransfers /></AdminRoute>} />
          <Route path="/admin/waves" element={<AdminRoute><AdminWaves /></AdminRoute>} />
          <Route path="/admin/settings" element={<AdminRoute><AdminSettings /></AdminRoute>} />
          <Route path="/admin/fleet" element={<AdminRoute><FleetRegistry /></AdminRoute>} />
          <Route path="/admin/pax-lab" element={<ExecutiveRoute><PaxCabinLab /></ExecutiveRoute>} />
          <Route path="/cargo" element={<PilotAccessRoute><CargoFleet /></PilotAccessRoute>} />
          <Route path="/cargo/map" element={<PilotAccessRoute><Suspense fallback={null}><CargoMap /></Suspense></PilotAccessRoute>} />
          <Route path="/cargo/warehouse" element={<Navigate replace to="/cargo/map" />} />
          <Route path="/cargo/flight/:fleetId" element={<PilotAccessRoute><CargoFlight /></PilotAccessRoute>} />
          <Route path="/cargo/dispatch/:fleetId" element={<CargoDispatchRedirect />} />
          <Route path="/cargo/flights/:manifestId" element={<PilotAccessRoute><CargoFlightCenter /></PilotAccessRoute>} />
          <Route path="/cargo/admin" element={<CargoAdminRoute><CargoAdmin /></CargoAdminRoute>} />
          <Route path="/vip" element={<VipAdminRoute><VipBoard /></VipAdminRoute>} />
          <Route path="/vip/assignments/:assignmentId" element={<VipAdminRoute><VipAssignmentCenter /></VipAdminRoute>} />
          <Route path="/vip/admin" element={<VipAdminRoute><VipAdmin /></VipAdminRoute>} />
          {/* Old links, such as the removed /calendar, land on the home page */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AuthInitializer>
  );
}
