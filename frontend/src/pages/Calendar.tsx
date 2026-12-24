import { useEffect, useMemo, useState, useRef, Fragment } from "react";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import {
  fetchSchedules, createSchedule, updateSchedule, deleteSchedule,
  approveSchedule, rejectSchedule, proposeSchedule, fetchWaves,
} from "../store/slices/scheduleSlice";
import { createScheduleBooking, cancelBooking } from "../store/slices/bookingSlice";
import { fetchAirframes, fetchAircraftTypes } from "../store/slices/aircraftSlice";
import { fetchMyProfile } from "../store/slices/pilotSlice";
import { api } from "../api/client";
import aircraftImages from "../assets/aircraft_images.json";
import { isFleetAircraft } from "../utils/aircraftCategories";

interface AvailableRoute { id: number; fltnum: string; dep: string; arr: string; duration: number; notes: string | null; }
interface PositionError { aircraftId: number; registration: string; scheduleId: number; expectedDep: string; actualDep: string; status: "ok" | "mismatch" | "ground_short"; }
interface FlightBlock { schedule: any; col: number; rowStart: number; rowEnd: number; isError: boolean; isGroundIssue: boolean; showGroundTime: boolean; subCol: number; maxSubCols: number; }

function getISOWeek(dateString: string) {
  const date = new Date(dateString + "T00:00:00Z");
  const tdt = new Date(date.valueOf());
  const dayn = (date.getUTCDay() + 6) % 7;
  tdt.setUTCDate(tdt.getUTCDate() - dayn + 3);
  const firstThu = tdt.valueOf();
  tdt.setUTCMonth(0, 1);
  if (tdt.getUTCDay() !== 4) {
    tdt.setUTCMonth(0, 1 + ((4 - tdt.getUTCDay() + 7) % 7));
  }
  return 1 + Math.ceil((firstThu - tdt.valueOf()) / 604800000);
}

export default function Calendar() {
  const dispatch = useAppDispatch();
  const { schedules, waves, loading } = useAppSelector((s) => s.schedule);
  const { airframes, types } = useAppSelector((s) => s.aircraft);
  const { currentPilot } = useAppSelector((s) => s.pilot);
  const user = useAppSelector((s: any) => s.auth.user);

  const [weekStart, setWeekStart] = useState(getWeekStart);
  const [filterAircraftId, setFilterAircraftId] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string | null>("active");
  const [viewMode, setViewMode] = useState<"calendar" | "list">("list");

  const [popup, setPopup] = useState<{ day: number; hour: number; position: string } | null>(null);
  const [createStep, setCreateStep] = useState<1 | 2>(1);
  const [selAircraftId, setSelAircraftId] = useState(0);
  const [selRouteId, setSelRouteId] = useState(0);
  const [selTime, setSelTime] = useState("00:00");
  const [selGroundTime, setSelGroundTime] = useState(60);
  const [selOverrideDep, setSelOverrideDep] = useState("");
  const [availableRoutes, setAvailableRoutes] = useState<AvailableRoute[]>([]);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<any | null>(null);
  const [editDepTime, setEditDepTime] = useState("");
  const [editArrTime, setEditArrTime] = useState("");
  const [updatingTime, setUpdatingTime] = useState(false);
  const [bookings, setBookings] = useState<Record<number, any[]>>({});
  const [myBookingsFilter, setMyBookingsFilter] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [dismissedWarnings, setDismissedWarnings] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem("dismissed_warnings");
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });
  const [quota, setQuota] = useState<any>(null);


  // Filter airframes to strictly the 25 specified aircraft
  const fleetAirframes = useMemo(() => {
    return airframes.filter(a => isFleetAircraft(a.registration));
  }, [airframes]);

  const [fleetSortOrder, setFleetSortOrder] = useState<"least_flights" | "most_flights" | "registration">("least_flights");

  // Flight count scheduled for each aircraft in current week (excluding cancelled & deleted)
  const aircraftFlightCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const s of schedules) {
      const st = s.status?.toLowerCase();
      if (st !== "cancelled" && st !== "deleted") {
        counts[s.aircraft_id] = (counts[s.aircraft_id] || 0) + 1;
      }
    }
    return counts;
  }, [schedules]);

  const sortedFleetAirframes = useMemo(() => {
    const list = [...fleetAirframes];
    if (fleetSortOrder === "least_flights") {
      return list.sort((a, b) => {
        const countA = aircraftFlightCounts[a.id] || 0;
        const countB = aircraftFlightCounts[b.id] || 0;
        if (countA !== countB) return countA - countB;
        return (a.registration || "").localeCompare(b.registration || "");
      });
    }
    if (fleetSortOrder === "most_flights") {
      return list.sort((a, b) => {
        const countA = aircraftFlightCounts[a.id] || 0;
        const countB = aircraftFlightCounts[b.id] || 0;
        if (countA !== countB) return countB - countA;
        return (a.registration || "").localeCompare(b.registration || "");
      });
    }
    return list.sort((a, b) => (a.registration || "").localeCompare(b.registration || ""));
  }, [fleetAirframes, aircraftFlightCounts, fleetSortOrder]);



  const fetchQuota = async () => {
    try {
      const data = await api.get<any>(`/schedules/proposal-quota?week_start=${weekStart}`);
      if (data) setQuota(data);
    } catch (e) {
      console.error("Failed to load quota", e);
    }
  };

  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const HOUR_HEIGHT = 40;
  const HEADER_HEIGHT = 36;

  useEffect(() => {
    dispatch(fetchAircraftTypes());
    dispatch(fetchAirframes());
    if (!currentPilot) {
      dispatch(fetchMyProfile());
    }
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape") { setPopup(null); setEditingSchedule(null); } };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dispatch, currentPilot]);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    dispatch(fetchSchedules({ week_start: weekStart, status: "all" }));
    dispatch(fetchWaves({}));
    dispatch(fetchAirframes());
    fetchQuota();
  }, [weekStart, dispatch]);

  // Fetch bookings for displayed schedules
  useEffect(() => {
    if (schedules.length === 0) { setBookings({}); return; }
    const ids = schedules.map(s => s.id).join(",");
    api.get<any[]>(`/bookings?schedule_ids=${ids}`).then(bs => {
      const map: Record<number, any[]> = {};
      for (const b of bs) { if (!map[b.schedule_id]) map[b.schedule_id] = []; map[b.schedule_id].push(b); }
      setBookings(map);
    }).catch(() => setBookings({}));
  }, [schedules]);

  useEffect(() => {
    if (editingSchedule) {
      setEditDepTime(editingSchedule.scheduled_departure);
      setEditArrTime(editingSchedule.scheduled_arrival);
    }
  }, [editingSchedule]);

  function getWeekStart() { const d = new Date(); d.setUTCDate(d.getUTCDate() - d.getUTCDay() + 1); return d.toISOString().split("T")[0]; }
  function getSlotDate(day: number, hour: number): Date { const d = new Date(weekStart + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + day); d.setUTCHours(hour, 0, 0, 0); return d; }

  const baseSchedules = useMemo(() => {
    let bs = schedules;
    if (statusFilter === "cancelled") {
      bs = schedules.filter(s => s.status?.toLowerCase() === "cancelled");
    } else if (statusFilter && statusFilter !== "all" && statusFilter !== "active") {
      bs = schedules.filter(s => s.status?.toLowerCase() === statusFilter.toLowerCase());
    } else {
      // Default / "all" / "active": exclude cancelled and deleted flights
      bs = schedules.filter(s => s.status?.toLowerCase() !== "cancelled" && s.status?.toLowerCase() !== "deleted");
    }
    if (myBookingsFilter && user) {
      const myBkdIds = new Set(Object.entries(bookings).filter(([_, bs]) => 
        bs.some((b: any) => b.departure_pilot_id === user.id || b.arrival_pilot_id === user.id)).map(([sid]) => Number(sid)));
      bs = bs.filter(s => myBkdIds.has(s.id));
    }
    return bs;
  }, [schedules, statusFilter, myBookingsFilter, bookings, user]);

  const filteredSchedules = useMemo(() => {
    let bs = baseSchedules;
    if (filterAircraftId) {
      bs = bs.filter(s => Number(s.aircraft_id) === Number(filterAircraftId));
    }
    return bs;
  }, [baseSchedules, filterAircraftId]);

  // Calendar View single-aircraft focus: defaults to the active airframe
  const activeCalendarAircraftId = useMemo(() => {
    if (filterAircraftId > 0) return filterAircraftId;
    return sortedFleetAirframes[0]?.id || fleetAirframes[0]?.id || 0;
  }, [filterAircraftId, sortedFleetAirframes, fleetAirframes]);

  const activeCalendarAircraft = useMemo(() => {
    return sortedFleetAirframes.find(a => a.id === activeCalendarAircraftId) ||
           fleetAirframes.find(a => a.id === activeCalendarAircraftId) ||
           airframes.find(a => a.id === activeCalendarAircraftId);
  }, [activeCalendarAircraftId, sortedFleetAirframes, fleetAirframes, airframes]);

  const activeCalendarAircraftType = useMemo(() => {
    if (!activeCalendarAircraft) return null;
    return types.find(t => t.id === activeCalendarAircraft.aircraft_type_id);
  }, [activeCalendarAircraft, types]);

  const handlePrevAircraft = () => {
    if (sortedFleetAirframes.length === 0) return;
    const currentId = activeCalendarAircraftId;
    const idx = sortedFleetAirframes.findIndex(a => a.id === currentId);
    if (idx <= 0) {
      setFilterAircraftId(sortedFleetAirframes[sortedFleetAirframes.length - 1].id);
    } else {
      setFilterAircraftId(sortedFleetAirframes[idx - 1].id);
    }
  };

  const handleNextAircraft = () => {
    if (sortedFleetAirframes.length === 0) return;
    const currentId = activeCalendarAircraftId;
    const idx = sortedFleetAirframes.findIndex(a => a.id === currentId);
    if (idx === -1 || idx >= sortedFleetAirframes.length - 1) {
      setFilterAircraftId(sortedFleetAirframes[0].id);
    } else {
      setFilterAircraftId(sortedFleetAirframes[idx + 1].id);
    }
  };

  // Calendar View schedules: strictly scoped to the active single aircraft
  const calendarSchedules = useMemo(() => {
    let bs = baseSchedules;
    if (activeCalendarAircraftId > 0) {
      bs = bs.filter(s => Number(s.aircraft_id) === Number(activeCalendarAircraftId));
    }
    return bs;
  }, [baseSchedules, activeCalendarAircraftId]);

  const sortedListSchedules = useMemo(() => {
    return [...filteredSchedules].sort((a, b) => {
      const depA = new Date(a.scheduled_departure + "Z").getTime();
      const depB = new Date(b.scheduled_departure + "Z").getTime();
      return depA - depB;
    });
  }, [filteredSchedules]);

  const weekNumber = useMemo(() => getISOWeek(weekStart), [weekStart]);
  const weekDateRange = useMemo(() => {
    const start = new Date(weekStart + "T00:00:00Z");
    const end = new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000);
    const startStr = start.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const endStr = end.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    return `${startStr} - ${endStr}`;
  }, [weekStart]);

  const weekStatus = useMemo(() => {
    const today = new Date();
    const currentStart = new Date();
    currentStart.setUTCDate(currentStart.getUTCDate() - ((currentStart.getUTCDay() + 6) % 7));
    const currentStartStr = currentStart.toISOString().split("T")[0];

    const nextStart = new Date(currentStart.getTime() + 7 * 24 * 60 * 60 * 1000);
    const nextStartStr = nextStart.toISOString().split("T")[0];

    if (weekStart === currentStartStr) {
      return { label: "Current Week", statusKey: "approved" };
    } else if (weekStart === nextStartStr) {
      const day = today.getUTCDay();
      const isWeekend = day === 6 || day === 0;
      if (isWeekend) {
        return { label: "Scheduling Week", statusKey: "proposed" };
      }
      return { label: "Next Week", statusKey: "draft" };
    } else if (weekStart < currentStartStr) {
      return { label: "Past Week", statusKey: "cancelled" };
    } else {
      return { label: "Future Week", statusKey: "warn" };
    }
  }, [weekStart]);

  const isCurrentWeek = useMemo(() => {
    const currentStart = new Date();
    currentStart.setUTCDate(currentStart.getUTCDate() - ((currentStart.getUTCDay() + 6) % 7));
    const currentStartStr = currentStart.toISOString().split("T")[0];
    return weekStart === currentStartStr;
  }, [weekStart]);

  const liveUTCInfo = useMemo(() => {
    const day = currentTime.getUTCDay();
    const col = day === 0 ? 6 : day - 1;
    const hr = currentTime.getUTCHours() + currentTime.getUTCMinutes() / 60;
    return { col, hr };
  }, [currentTime]);

  const handlePrevWeek = () => {
    const d = new Date(weekStart + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - 7);
    setWeekStart(d.toISOString().split("T")[0]);
  };

  const handleNextWeek = () => {
    const d = new Date(weekStart + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + 7);
    setWeekStart(d.toISOString().split("T")[0]);
  };

  const handleCurrentWeek = () => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    setWeekStart(d.toISOString().split("T")[0]);
  };

  function getAircraftPosition(aircraftId: number, day: number, hour: number): string {
    const ac = fleetAirframes.find(a => a.id === aircraftId) || airframes.find(a => a.id === aircraftId);
    let pos = ac?.current_airport || "OTHH";
    const flights = schedules.filter(s => {
      const st = s.status?.toLowerCase();
      return (st === "draft" || st === "proposed" || st === "approved") && s.aircraft_id === aircraftId;
    }).sort((a, b) => new Date(a.scheduled_arrival + "Z").getTime() - new Date(b.scheduled_arrival + "Z").getTime());
    const slot = getSlotDate(day, hour);
    for (const f of flights) { if (new Date(f.scheduled_arrival + "Z").getTime() <= slot.getTime()) pos = f.arrival; }
    return pos;
  }

  // Position validation runs ONLY on draft, proposed, and approved flights (ignores cancelled & deleted)
  const positionErrors = useMemo((): PositionError[] => {
    const errors: PositionError[] = []; const byAircraft: Record<number, any[]> = {};
    const validationSchedules = schedules.filter(s => {
      const st = s.status?.toLowerCase();
      return st === "draft" || st === "proposed" || st === "approved";
    });
    for (const s of validationSchedules) { if (!byAircraft[s.aircraft_id]) byAircraft[s.aircraft_id] = []; byAircraft[s.aircraft_id].push(s); }
    for (const [acId, flights] of Object.entries(byAircraft)) {
      const sorted = flights.sort((a, b) => new Date(a.scheduled_departure + "Z").getTime() - new Date(b.scheduled_departure + "Z").getTime());
      const ac = fleetAirframes.find(a => a.id === Number(acId)) || airframes.find(a => a.id === Number(acId));
      for (let i = 0; i < sorted.length; i++) {
        const f = sorted[i]; const expected = i === 0 ? (ac?.current_airport || null) : sorted[i - 1].arrival;
        if (expected && expected !== f.departure) errors.push({ aircraftId: Number(acId), registration: f.aircraft_registration || ac?.registration || `#${acId}`, scheduleId: f.id, expectedDep: expected, actualDep: f.departure, status: "mismatch" });
        if (i > 0) { const prev = sorted[i - 1]; const gap = (new Date(f.scheduled_departure + "Z").getTime() - new Date(prev.scheduled_arrival + "Z").getTime()) / 60000; const min = f.ground_time_minutes || 60; if (gap < min) errors.push({ aircraftId: Number(acId), registration: f.aircraft_registration || ac?.registration || `#${acId}`, scheduleId: f.id, expectedDep: `gap:${Math.round(gap)}min`, actualDep: `need:${min}min`, status: "ground_short" }); }
      }
    }
    return errors;
  }, [schedules, fleetAirframes, airframes]);

  const getWarningKey = (e: PositionError) => `${e.scheduleId}-${e.status}-${e.expectedDep}-${e.actualDep}`;

  const activeErrors = useMemo(() => {
    return positionErrors.filter(e => !dismissedWarnings.has(getWarningKey(e)));
  }, [positionErrors, dismissedWarnings]);

  const errorSet = useMemo(() => new Set(activeErrors.filter(e => e.status === "mismatch").map(e => e.scheduleId)), [activeErrors]);
  const groundSet = useMemo(() => new Set(activeErrors.filter(e => e.status === "ground_short").map(e => e.scheduleId)), [activeErrors]);

  // Flight blocks with overlap detection (scoped to active single aircraft in calendar mode)
  const flightBlocks = useMemo((): FlightBlock[] => {
    const blocks: FlightBlock[] = [];
    for (const s of calendarSchedules) {
      const dep = new Date(s.scheduled_departure + "Z"); const arr = new Date(s.scheduled_arrival + "Z");
      const dCol = dep.getUTCDay() === 0 ? 6 : dep.getUTCDay() - 1; const aCol = arr.getUTCDay() === 0 ? 6 : arr.getUTCDay() - 1;
      const sh = dep.getUTCHours() + dep.getUTCMinutes() / 60; const eh = arr.getUTCHours() + arr.getUTCMinutes() / 60;
      const b = { schedule: s, isError: errorSet.has(s.id), isGroundIssue: groundSet.has(s.id), subCol: 0, maxSubCols: 1 };
      if (dCol === aCol) blocks.push({ ...b, col: dCol, rowStart: Math.max(0, sh), rowEnd: Math.min(24, Math.max(eh, sh + 0.5)), showGroundTime: true });
      else { blocks.push({ ...b, col: dCol, rowStart: Math.max(0, sh), rowEnd: 24, showGroundTime: false }); blocks.push({ ...b, col: aCol, rowStart: 0, rowEnd: Math.max(eh, 0.5), showGroundTime: true }); }
    }
    for (let col = 0; col < 7; col++) {
      const cbs = blocks.filter(b => b.col === col).sort((a, b) => a.rowStart - b.rowStart);
      const groups: FlightBlock[][] = [];
      for (const bl of cbs) { let placed = false; for (const g of groups) { if (g.some(gb => gb.rowStart < bl.rowEnd && gb.rowEnd > bl.rowStart)) { g.push(bl); placed = true; break; } } if (!placed) groups.push([bl]); }
      for (const g of groups) { const slots: (FlightBlock | null)[] = []; for (const bl of g.sort((a, b) => a.rowStart - b.rowStart)) { let i = 0; while (slots[i] && slots[i]!.rowEnd > bl.rowStart) i++; slots[i] = bl; bl.subCol = i; } const max = slots.length; for (const bl of g) bl.maxSubCols = max; }
    }
    return blocks;
  }, [calendarSchedules, errorSet, groundSet]);

  const isPastDay = (colIdx: number) => {
    const dt = new Date(weekStart + "T00:00:00Z");
    dt.setUTCDate(dt.getUTCDate() + colIdx);
    const today = new Date();
    const todayStr = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, "0")}-${String(today.getUTCDate()).padStart(2, "0")}`;
    const cellStr = dt.toISOString().split("T")[0];
    return cellStr < todayStr;
  };

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isCurrentWeek && scrollContainerRef.current) {
      const today = new Date();
      const utcDayIndex = today.getUTCDay() === 0 ? 6 : today.getUTCDay() - 1;
      const targetDayIndex = Math.max(0, utcDayIndex - 1);
      const targetElem = scrollContainerRef.current.querySelector(`[data-day-col="${targetDayIndex}"]`) as HTMLElement;
      if (targetElem) {
        const yAxisWidth = window.innerWidth >= 768 ? 220 : 100;
        const scrollPos = Math.max(0, targetElem.offsetLeft - yAxisWidth);
        scrollContainerRef.current.scrollLeft = scrollPos;
      }
    }
  }, [weekStart, isCurrentWeek, loading, viewMode]);

  function refreshSchedules() {
    dispatch(fetchSchedules({ week_start: weekStart, status: "all" }));
    window.dispatchEvent(new Event("refresh_notifications"));
  }

  async function openPopup(day: number, hour: number, preselectedAcId?: number) {
    if (isPastDay(day)) {
      alert("Cannot schedule flights for past dates.");
      return;
    }
    const pid = preselectedAcId ?? (viewMode === "calendar" ? activeCalendarAircraftId : (filterAircraftId > 0 ? filterAircraftId : 0));

    setSelAircraftId(pid); setSelRouteId(0); setSelTime(`${String(hour).padStart(2, "0")}:00`); setSelGroundTime(60); setSelOverrideDep(""); setAvailableRoutes([]); setEditingSchedule(null);
    if (pid > 0) {
      setCreateStep(2);
    } else {
      setCreateStep(1);
    }
    setPopup({ day, hour, position: "" });
    if (pid > 0) loadRoutesForAircraft(pid, day, hour);
  }

  async function loadRoutesForAircraft(acId: number, day?: number, hour?: number, overrideDepStr?: string) {
    setSelAircraftId(acId); setSelRouteId(0); setAvailableRoutes([]); if (!acId) return;
    const d = day ?? popup?.day ?? 0; const h = hour ?? popup?.hour ?? 0;
    const depVal = overrideDepStr !== undefined ? overrideDepStr : selOverrideDep;
    const validOverride = depVal && depVal.trim().length === 4 ? depVal.trim().toUpperCase() : "";
    const pos = validOverride || getAircraftPosition(acId, d, h);
    setPopup(p => p ? { ...p, position: pos } : p);
    const ac = fleetAirframes.find(a => a.id === acId) || airframes.find(a => a.id === acId); if (!ac) return;
    setLoadingRoutes(true);
    try { const all = await api.get<AvailableRoute[]>(`/routes/available?aircraft_type_id=${ac.aircraft_type_id}&departure=${pos}`); setAvailableRoutes(all); } catch { setAvailableRoutes([]); }
    setLoadingRoutes(false);
  }

  const selectedRoute = availableRoutes.find(r => r.id === selRouteId);

  async function doCreate() {
    if (!selAircraftId || !selRouteId || !popup) return;
    if (isPastDay(popup.day)) {
      alert("Cannot schedule flights for past dates.");
      return;
    }
    if (selOverrideDep && selOverrideDep.trim().length !== 4) {
      alert("Override Dep ICAO must be a 4-letter uppercase code (e.g. EGLL).");
      return;
    }
    const r = selectedRoute; if (!r) return;
    const depIcao = (selOverrideDep && selOverrideDep.trim().length === 4 ? selOverrideDep.trim().toUpperCase() : "") || popup.position || r.dep;
    const ws = new Date(weekStart + "T00:00:00Z"); ws.setUTCDate(ws.getUTCDate() + popup.day);
    const dd = new Date(`${ws.toISOString().split("T")[0]}T${selTime}:00Z`);
    const ad = new Date(dd.getTime() + r.duration * 1000);

    const res = await dispatch(createSchedule({
      aircraft_id: selAircraftId,
      route_id: r.id,
      departure: depIcao,
      arrival: r.arr,
      flight_number: r.fltnum?.split(",")[0]?.trim() || null,
      scheduled_departure: dd.toISOString().slice(0, 19),
      scheduled_arrival: ad.toISOString().slice(0, 19),
      week_start: weekStart,
      ground_time_minutes: selGroundTime
    }));

    if (createSchedule.fulfilled.match(res)) {
      setPopup(null);
      setSelOverrideDep("");
      refreshSchedules();
    } else {
      const errMsg = (res.payload as string) || res.error?.message || "Failed to create schedule";
      alert("Schedule Creation Failed:\n\n" + errMsg);
    }
  }

  function handleDragStart(e: React.DragEvent, id: number) { e.dataTransfer.setData("scheduleId", String(id)); e.dataTransfer.effectAllowed = "move"; const el = e.currentTarget as HTMLElement; el.style.opacity = "0.15"; requestAnimationFrame(() => { el.style.pointerEvents = "none"; }); }
  function handleDragEnd(e: React.DragEvent) { const el = e.currentTarget as HTMLElement; el.style.opacity = ""; el.style.pointerEvents = ""; }
  function handleDragOver(e: React.DragEvent) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }
  async function handleDrop(e: React.DragEvent, day: number, hour: number) {
    e.preventDefault(); const id = Number(e.dataTransfer.getData("scheduleId")); if (!id) return;
    const s = schedules.find(sch => sch.id === id); if (!s) return;
    const ws = new Date(weekStart + "T00:00:00Z"); ws.setUTCDate(ws.getUTCDate() + day);
    const nd = new Date(`${ws.toISOString().split("T")[0]}T${String(hour).padStart(2, "0")}:00Z`);
    const dur = (new Date(s.scheduled_arrival + "Z").getTime() - new Date(s.scheduled_departure + "Z").getTime()) / 1000;
    await dispatch(updateSchedule({ id, data: { scheduled_departure: nd.toISOString().slice(0, 19), scheduled_arrival: new Date(nd.getTime() + dur * 1000).toISOString().slice(0, 19), week_start: weekStart } }));
    refreshSchedules();
  }

  return (
    <div className="w-full px-2 md:px-6 py-3 md:py-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl md:text-5xl font-bold text-brand">Schedule Calendar</h1>
          <p className="text-xs text-gray-500 font-medium mt-1">View, draft, and manage flight schedules for Qatar Virtual fleet</p>
        </div>
      </div>

      {/* BOX 1: Navigation & Control Box */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-4 bg-white border border-brand-border rounded-2xl p-4 shadow-sm">
        {/* Left: Week Controls */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Week Navigation */}
          <div className="flex items-center border border-brand-border rounded-xl bg-gray-50 overflow-hidden">
            <button
              onClick={handlePrevWeek}
              className="px-3 py-2 hover:bg-gray-100 border-r border-brand-border text-gray-600 transition-colors text-xs font-bold cursor-pointer"
              title="Previous Week"
            >
              ←
            </button>
            <div className="px-3 py-2 flex items-center gap-2 select-none">
              <span className="text-xs font-black text-brand uppercase">
                Week {weekNumber}
              </span>
              <span className="text-[10px] text-gray-500 font-semibold hidden sm:inline">
                ({weekDateRange})
              </span>
              <span
                className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full border"
                style={{
                  background: `var(--status-${weekStatus.statusKey}-bg)`,
                  color: `var(--status-${weekStatus.statusKey}-text)`,
                  borderColor: `var(--status-${weekStatus.statusKey}-border)`,
                }}
              >
                {weekStatus.label}
              </span>
            </div>
            <button
              onClick={handleNextWeek}
              className="px-3 py-2 hover:bg-gray-100 border-l border-brand-border text-gray-600 transition-colors text-xs font-bold cursor-pointer"
              title="Next Week"
            >
              →
            </button>
          </div>

          <button
            onClick={handleCurrentWeek}
            className={`border border-brand-border hover:bg-brand-hover-bg rounded-xl px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
              isCurrentWeek ? "bg-brand text-white border-brand hover:bg-brand" : "bg-white text-gray-600"
            }`}
          >
            Today
          </button>
        </div>

        {/* Right: Fleet Registration Filter, Status Filter Dropdown, My Bookings, View Switcher */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Fleet Registration Filter */}
          <select
            value={filterAircraftId}
            onChange={e => setFilterAircraftId(Number(e.target.value))}
            className="border border-brand-border rounded-xl px-3 py-2 bg-white text-xs font-semibold text-gray-600 focus:outline-none cursor-pointer"
          >
            <option value={0}>Fleet: All Registrations</option>
            {sortedFleetAirframes.map(a => {
              const t = types.find(ty => ty.id === a.aircraft_type_id);
              const count = aircraftFlightCounts[a.id] || 0;
              return <option key={a.id} value={a.id}>{a.registration} ({t?.name || "?"}{t?.liveryname ? ` ${t.liveryname}` : ""}) — {count} {count === 1 ? "flt" : "flts"}</option>;
            })}
          </select>

          {/* Status Filter Dropdown */}
          <select
            value={statusFilter ?? "all"}
            onChange={e => {
              const val = e.target.value;
              setStatusFilter(val === "all" ? null : val);
            }}
            className="border border-brand-border rounded-xl px-3 py-2 bg-white text-xs font-semibold text-gray-600 focus:outline-none cursor-pointer"
          >
            <option value="active">Status: Active Flights</option>
            <option value="all">Status: All Statuses</option>
            <option value="draft">Status: Drafts</option>
            <option value="proposed">Status: Proposed</option>
            <option value="approved">Status: Approved</option>
            <option value="cancelled">Status: Cancelled</option>
          </select>

          {user && (
            <button
              onClick={() => setMyBookingsFilter(!myBookingsFilter)}
              className={`rounded-xl text-xs font-bold border px-3 py-2 transition-colors cursor-pointer ${
                myBookingsFilter ? "bg-blue-500 text-white border-blue-500" : "border-brand-border text-gray-600 bg-white hover:bg-brand-hover-bg"
              }`}
            >
              My Bookings
            </button>
          )}

          {/* View Switcher Toggle */}
          <div
            className="flex items-center border border-brand-border rounded-xl p-0.5"
            style={{ background: "var(--bg-muted)" }}
          >
            <button
              onClick={() => setViewMode("calendar")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === "calendar" ? "bg-brand text-white shadow-sm" : "text-gray-600 hover:text-brand"
              }`}
            >
              Calendar
            </button>
            <button
              onClick={() => setViewMode("list")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === "list" ? "bg-brand text-white shadow-sm" : "text-gray-600 hover:text-brand"
              }`}
            >
              List View
            </button>
          </div>
        </div>
      </div>

      {/* Airframe Fast-Filter Bar (Sticky Horizontal Badges) & Sort Controls */}
      <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="overflow-x-auto pb-1 flex items-center gap-1.5 flex-1 min-w-0">
          <button
            onClick={() => {
              if (viewMode === "calendar") {
                setViewMode("list");
              }
              setFilterAircraftId(0);
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all shrink-0 cursor-pointer shadow-2xs ${
              (viewMode === "list" && filterAircraftId === 0)
                ? "bg-brand text-white shadow-sm"
                : "bg-white border border-brand-border text-gray-600 hover:border-brand hover:text-brand"
            }`}
          >
            All Fleet ({fleetAirframes.length})
          </button>
          {sortedFleetAirframes.map(ac => {
            const isSelected = (viewMode === "calendar" ? activeCalendarAircraftId : filterAircraftId) === ac.id;
            const acType = types.find(t => t.id === ac.aircraft_type_id);
            const acTypeName = ac.aircraft_type_name || acType?.name || "";
            const count = aircraftFlightCounts[ac.id] || 0;
            return (
              <button
                key={`pill-${ac.id}`}
                onClick={() => setFilterAircraftId(viewMode === "calendar" ? ac.id : (isSelected ? 0 : ac.id))}
                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all shrink-0 cursor-pointer flex items-center gap-1.5 shadow-2xs ${
                  isSelected
                    ? "bg-brand text-white shadow-sm ring-2 ring-brand/30"
                    : "bg-white border border-brand-border text-gray-700 hover:border-brand hover:text-brand"
                }`}
              >
                <span>{ac.registration}</span>
                {acTypeName && (
                  <span className={`text-[9px] font-medium ${isSelected ? "text-white/80" : "text-gray-400"}`}>
                    {acTypeName}
                  </span>
                )}
                <span
                  className={`text-[9px] font-extrabold px-1.5 py-0.2 rounded-full ${
                    isSelected
                      ? "bg-white/20 text-white"
                      : count === 0
                      ? "bg-amber-100 text-amber-800 border border-amber-200"
                      : "bg-brand-pale text-brand"
                  }`}
                  title={`${count} flight${count === 1 ? "" : "s"} scheduled this week`}
                >
                  {count} {count === 1 ? "flt" : "flts"}
                </span>
              </button>
            );
          })}
        </div>

        {/* Fleet Sort Controls */}
        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider hidden sm:inline flex items-center gap-1">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h13M3 8h9m-9 4h6m4 0l4-4m0 0l4 4m-4-4v12" />
            </svg>
            Sort:
          </span>
          <select
            value={fleetSortOrder}
            onChange={(e) => setFleetSortOrder(e.target.value as "least_flights" | "most_flights" | "registration")}
            className="border border-brand-border rounded-xl px-2.5 py-1.5 bg-white text-xs font-bold text-gray-700 focus:outline-none cursor-pointer shadow-2xs hover:border-brand transition-colors"
            title="Sort fleet airframes"
          >
            <option value="least_flights">Fewest Flights First</option>
            <option value="most_flights">Most Flights First</option>
            <option value="registration">Registration (A-Z)</option>
          </select>
        </div>
      </div>

      {/* Warnings & Errors */}
      <div className="mb-4">
        {activeErrors.filter(e => e.status === "mismatch").map(e => {
          const key = getWarningKey(e);
          return (
            <div
              key={`e-${e.scheduleId}`}
              className="rounded-xl px-3 py-2 text-xs font-semibold mb-1.5 shadow-sm flex items-center justify-between gap-3 hover:shadow-md transition-all duration-200"
              style={{
                background: "var(--status-error-bg)",
                color: "var(--status-error-text)",
                border: "1px solid var(--status-error-border)",
              }}
            >
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4 shrink-0 opacity-80" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <span>Mismatch: <strong className="font-black">{e.registration}</strong>: Expected {e.expectedDep} but flight departs {e.actualDep}</span>
              </div>
              <button
                onClick={() => {
                  const next = new Set(dismissedWarnings);
                  next.add(key);
                  setDismissedWarnings(next);
                  localStorage.setItem("dismissed_warnings", JSON.stringify(Array.from(next)));
                }}
                className="hover:bg-red-500/10 active:bg-red-500/20 p-1 rounded-lg transition-colors cursor-pointer flex items-center justify-center"
                title="Dismiss warning"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          );
        })}
        {activeErrors.filter(e => e.status === "ground_short").map(e => {
          const key = getWarningKey(e);
          return (
            <div
              key={`g-${e.scheduleId}`}
              className="rounded-xl px-3 py-2 text-xs font-semibold mb-1.5 shadow-sm flex items-center justify-between gap-3 hover:shadow-md transition-all duration-200"
              style={{
                background: "var(--status-warn-bg)",
                color: "var(--status-warn-text)",
                border: "1px solid var(--status-warn-border)",
              }}
            >
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4 shrink-0 opacity-80" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <span>Ground warning: <strong className="font-black">{e.registration}</strong>: Ground {e.expectedDep.replace("gap:", "")} vs req {e.actualDep.replace("need:", "")}</span>
              </div>
              <button
                onClick={() => {
                  const next = new Set(dismissedWarnings);
                  next.add(key);
                  setDismissedWarnings(next);
                  localStorage.setItem("dismissed_warnings", JSON.stringify(Array.from(next)));
                }}
                className="hover:bg-amber-500/10 active:bg-amber-500/20 p-1 rounded-lg transition-colors cursor-pointer flex items-center justify-center"
                title="Dismiss warning"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          );
        })}
        {positionErrors.length > activeErrors.length && (
          <div className="flex justify-end mt-1.5 px-1">
            <button
              onClick={() => {
                setDismissedWarnings(new Set());
                localStorage.removeItem("dismissed_warnings");
              }}
              className="text-[11px] font-bold text-gray-500 hover:text-brand hover:underline cursor-pointer flex items-center gap-1 transition-colors"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
              </svg>
              Restore {positionErrors.length - activeErrors.length} dismissed warning{positionErrors.length - activeErrors.length !== 1 ? "s" : ""}
            </button>
          </div>
        )}
      </div>

      {/* Main Page Content */}
      <div className="relative">
        {loading && (
          <div className="absolute inset-0 z-50 bg-white/70 backdrop-blur-xs flex flex-col items-center justify-center gap-3 transition-all duration-300 min-h-[400px] rounded-xl md:rounded-2xl">
            <div className="w-10 h-10 border-4 border-brand-border border-t-brand rounded-full animate-spin"></div>
            <p className="text-xs font-black text-brand animate-pulse uppercase tracking-wider">Loading schedules...</p>
          </div>
        )}
        {viewMode === "calendar" ? (
          /* CALENDAR GRID VIEW — Focused on Single Active Aircraft */
          <div className="flex flex-col gap-3">
            {/* Active Aircraft Header for Calendar View */}
            {activeCalendarAircraft && (
              <div className="bg-gradient-to-r from-brand/10 via-brand-pale to-brand/5 border border-brand-border rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-brand text-white flex items-center justify-center font-black text-sm shadow-xs">
                    ✈
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-brand uppercase tracking-wider">Single Aircraft Timeline</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand/10 text-brand">
                        {aircraftFlightCounts[activeCalendarAircraft.id] || 0} flight{(aircraftFlightCounts[activeCalendarAircraft.id] || 0) === 1 ? "" : "s"} this week
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <h3 className="text-base font-black text-gray-900">{activeCalendarAircraft.registration}</h3>
                      <span className="text-xs font-bold text-gray-500">
                        {activeCalendarAircraft.aircraft_type_name || activeCalendarAircraftType?.name || "Aircraft"}
                        {activeCalendarAircraftType?.liveryname ? ` (${activeCalendarAircraftType.liveryname})` : ""}
                      </span>
                      <span className="text-[10px] font-bold text-gray-400 bg-white border border-brand-border px-1.5 py-0.5 rounded">
                        Parked: {activeCalendarAircraft.current_airport || "OTHH"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Prev / Next Navigation Controls */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={handlePrevAircraft}
                    className="px-3 py-1.5 rounded-xl border border-brand-border bg-white text-xs font-bold text-gray-700 hover:bg-brand hover:text-white transition-all shadow-2xs flex items-center gap-1 cursor-pointer"
                    title="Switch to previous aircraft"
                  >
                    <span>←</span>
                    <span className="hidden sm:inline">Prev Aircraft</span>
                  </button>
                  <button
                    onClick={handleNextAircraft}
                    className="px-3 py-1.5 rounded-xl border border-brand-border bg-white text-xs font-bold text-gray-700 hover:bg-brand hover:text-white transition-all shadow-2xs flex items-center gap-1 cursor-pointer"
                    title="Switch to next aircraft"
                  >
                    <span className="hidden sm:inline">Next Aircraft</span>
                    <span>→</span>
                  </button>
                </div>
              </div>
            )}

            <div className="bg-white rounded-xl md:rounded-2xl border border-brand-border shadow-sm overflow-auto max-h-[75vh] -mx-2 md:mx-0" ref={scrollContainerRef}>
              <div className="grid grid-cols-[45px_repeat(7,minmax(85px,1fr))] md:grid-cols-[70px_repeat(7,minmax(120px,1fr))] relative z-0 min-w-[700px] md:min-w-[900px]" style={{ minHeight: HEADER_HEIGHT + 24 * HOUR_HEIGHT }}>
                {/* UTC Top-Left Corner Cell */}
                <div className="border-b border-r border-brand-border bg-brand-pale p-2 text-[10px] font-bold text-gray-500 text-center sticky left-0 top-0 z-40 flex items-center justify-center" style={{ height: HEADER_HEIGHT }}>UTC</div>
                
                {/* Day Headers */}
                {days.map((d, i) => {
                  const dt = new Date(weekStart + "T00:00:00Z");
                  dt.setUTCDate(dt.getUTCDate() + i);
                  return (
                    <div key={`h-${d}`} data-day-col={i} className="border-b border-r border-brand-border bg-brand-pale p-2 text-[10px] font-bold text-gray-500 text-center sticky top-0 z-30 flex items-center justify-center" style={{ height: HEADER_HEIGHT }}>
                      {d} {dt.getUTCDate()}/{dt.getUTCMonth() + 1}
                    </div>
                  );
                })}
                
                {/* Grid Body Cells */}
                {Array.from({ length: 24 }, (_, h) => (
                  <Fragment key={`row-${h}`}>
                    <div className="border-b border-r border-brand-border p-1 text-[9px] text-gray-500 text-center font-mono bg-brand-pale flex items-center justify-center sticky left-0 z-20" style={{ height: HOUR_HEIGHT }}>
                      {String(h).padStart(2, "0")}:00
                    </div>
                    {days.map((_, di) => {
                      const isPast = isPastDay(di);
                      return (
                        <div
                          key={`cell-${di}-${h}`}
                          onClick={() => {
                            if (isPast) {
                              alert("Cannot schedule flights for past dates.");
                              return;
                            }
                            openPopup(di, h);
                          }}
                          onDragOver={isPast ? undefined : handleDragOver}
                          onDrop={isPast ? undefined : (e => handleDrop(e, di, h))}
                          className={`border-b border-r border-brand-border transition-colors ${
                            isPast ? "bg-gray-100/30 cursor-not-allowed" : "cursor-pointer hover:bg-brand-hover-bg/40"
                          }`}
                          style={{ height: HOUR_HEIGHT }}
                        />
                      );
                    })}
                  </Fragment>
                ))}

                {/* Waves background blocks */}
                {waves.map(w => {
                  const sh = Number(w.departure_window_start.split(":")[0]) + Number(w.departure_window_start.split(":")[1]) / 60;
                  const eh = Number(w.departure_window_end.split(":")[0]) + Number(w.departure_window_end.split(":")[1]) / 60;
                  const ia = w.wave_type === "arrival";
                  return (
                    <Fragment key={`wv-container-${w.id}`}>
                      <div 
                        className={`absolute left-0 right-0 pointer-events-none z-[-1] border-y-2 border-dashed ${ia ? "bg-blue-100/40 border-blue-300" : "bg-green-100/40 border-green-300"}`} 
                        style={{ 
                          top: HEADER_HEIGHT + sh * HOUR_HEIGHT, 
                          height: Math.max((eh - sh) * HOUR_HEIGHT, 8),
                          gridColumnStart: 1,
                          gridColumnEnd: 9,
                        }}
                      />
                      <div 
                        className="absolute left-0 right-0 pointer-events-none z-22" 
                        style={{ 
                          top: HEADER_HEIGHT + sh * HOUR_HEIGHT, 
                          height: Math.max((eh - sh) * HOUR_HEIGHT, 8),
                          gridColumnStart: 1,
                          gridColumnEnd: 2,
                        }}
                      >
                        <span className={`text-[7px] md:text-[8px] font-black px-1 py-0.5 rounded shadow-sm border ${ia ? "bg-blue-500 text-white border-blue-600" : "bg-green-500 text-white border-green-600"} w-[38px] md:w-[62px] text-center inline-block ml-1 mt-1 select-none`}>
                          {ia ? "ARR" : "DEP"}
                        </span>
                      </div>
                    </Fragment>
                  );
                })}

                {/* Live UTC Hour Tracker Line */}
                {isCurrentWeek && (
                  <div
                    className="absolute pointer-events-none z-25 border-t-2 border-red-500 flex items-center h-0"
                    style={{
                      top: `${HEADER_HEIGHT + liveUTCInfo.hr * HOUR_HEIGHT}px`,
                      gridColumnStart: liveUTCInfo.col + 2,
                      gridColumnEnd: liveUTCInfo.col + 3,
                      left: 0,
                      width: '100%'
                    }}
                  >
                    <div className="w-2.5 h-2.5 rounded-full bg-red-500 -ml-[5px] shadow-md ring-2 ring-white" />
                    <span className="bg-red-500 text-white text-[8px] px-1 py-0.5 rounded ml-1 font-mono font-bold shadow-sm select-none">
                      {currentTime.getUTCHours().toString().padStart(2, "0")}:{currentTime.getUTCMinutes().toString().padStart(2, "0")}
                    </span>
                  </div>
                )}

                {/* Flight Blocks */}
                {flightBlocks.map((fb, idx) => {
                  const s = fb.schedule;
                  const top = HEADER_HEIGHT + fb.rowStart * HOUR_HEIGHT;
                  const height = Math.max((fb.rowEnd - fb.rowStart) * HOUR_HEIGHT, 22);
                  const isPast = isPastDay(fb.col);
                  const dur = Math.round((new Date(s.scheduled_arrival + "Z").getTime() - new Date(s.scheduled_departure + "Z").getTime()) / 360000) / 10;
                  const gt = s.ground_time_minutes || 60;
                  const gtH = (gt / 60) * HOUR_HEIGHT;

                  const bkd = bookings[s.id] || [];
                  const activeBooking = bkd.find((b: any) => b.status === "booked" || b.status === "completed" || b.status === "dispatched" || b.status === "no_show");
                  const hasBooking = Boolean(activeBooking);
                  const bookedBy = activeBooking ? activeBooking.departure_pilot_callsign || activeBooking.arrival_pilot_callsign || "Booked" : "";
                  const isCompleted = activeBooking?.status === "completed";
                  const isDispatched = activeBooking?.status === "dispatched";
                  const isNoShow = activeBooking?.status === "no_show";

                  const statusKey =
                    fb.isError ? "error" :
                    s.status === "cancelled" ? "cancelled" :
                    isCompleted ? "completed" :
                    isNoShow ? "error" :
                    hasBooking ? "booked" :
                    s.status === "approved" ? "approved" :
                    s.status === "proposed" ? "proposed" :
                    "draft";

                  const colWidthPercent = 100 / fb.maxSubCols;
                  const leftPercent = fb.subCol * colWidthPercent;

                  return (
                    <div
                      key={`fb-${s.id}-${idx}`}
                      draggable={!isPast}
                      onDragStart={isPast ? undefined : (e => handleDragStart(e, s.id))}
                      onDragEnd={isPast ? undefined : handleDragEnd}
                      onClick={(e) => { e.stopPropagation(); setEditingSchedule(s); }}
                      className={`absolute z-10 transition-all select-none p-1 flex flex-col justify-between ${
                        isPast ? "cursor-pointer opacity-80" : "cursor-pointer hover:z-30 hover:scale-[1.01]"
                      }`}
                      style={{
                        top: `${top}px`,
                        height: `${height + (fb.showGroundTime ? gtH : 0)}px`,
                        gridColumnStart: fb.col + 2,
                        gridColumnEnd: fb.col + 3,
                        left: `${leftPercent}%`,
                        width: `${colWidthPercent}%`,
                      }}
                    >
                      {/* Borderless modern flight card */}
                      <div
                        className="w-full rounded-xl shadow-xs hover:shadow-md transition-shadow p-1.5 md:p-2 flex flex-col justify-between overflow-hidden text-[10px] md:text-[11px]"
                        style={{
                          height: `${height}px`,
                          background: `var(--status-${statusKey}-bg)`,
                          color: `var(--status-${statusKey}-text)`,
                        }}
                        title={`${s.departure}→${s.arrival} | ${s.flight_number || `#${s.id}`} | ${s.aircraft_registration} | ${dur}h | ${isDispatched ? "In flight" : isNoShow ? "No show" : s.status}\nBy: ${s.created_by_name || "?"}${s.approved_by ? ` | Appr: #${s.approved_by}` : ""}${hasBooking ? `\n${isDispatched ? 'In flight' : isNoShow ? 'No show' : isCompleted ? 'Completed' : 'Booked'}: ${bookedBy}` : ""}${fb.isError ? '\n⚠ Mismatch' : ''}${fb.isGroundIssue ? '\n⚠ GT short' : ''}\nClick to edit · Drag to move`}
                      >
                        {/* Top row: Departure -> Arrival & Duration */}
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1 font-black tracking-tight truncate text-xs md:text-[12.5px]">
                            <span>{s.departure}</span>
                            <span className="opacity-60 text-[10px]">➔</span>
                            <span>{s.arrival}</span>
                            {s.approved_by && (
                              <span title="Approved" className="text-[9px] font-black text-emerald-800 bg-emerald-200/70 px-1 py-0.2 rounded ml-0.5">✓</span>
                            )}
                          </div>
                          <span className="text-[10px] font-extrabold opacity-80 shrink-0 font-mono">
                            {dur}h
                          </span>
                        </div>

                        {/* Middle row: Flight Number & Status / Pilot Badges */}
                        <div className="flex items-center justify-between gap-1 my-0.5">
                          <span className="font-bold text-[10px] md:text-[11px] truncate opacity-90">
                            {s.flight_number || `#${s.id}`}
                          </span>
                          
                          {/* Pilots or Status Tag */}
                          <div className="flex items-center gap-1 shrink-0">
                            {(() => {
                              const activeBooking = bkd.find((b: any) => b.status === "booked" || b.status === "completed" || b.status === "dispatched" || b.status === "no_show");
                              if (!activeBooking) {
                                return (
                                  <span className="text-[8.5px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-black/10">
                                    {s.status}
                                  </span>
                                );
                              }
                              const pilotsToShow = [];
                              if (activeBooking.departure_pilot_id) {
                                pilotsToShow.push({
                                  id: activeBooking.id,
                                  pilot_id: activeBooking.departure_pilot_id,
                                  pilot_callsign: activeBooking.departure_pilot_callsign,
                                  pilot_avatar: activeBooking.departure_pilot_avatar,
                                  type: "dep",
                                  label: "DEP"
                                });
                              }
                              if (activeBooking.arrival_pilot_id && activeBooking.arrival_pilot_id !== activeBooking.departure_pilot_id) {
                                pilotsToShow.push({
                                  id: activeBooking.id,
                                  pilot_id: activeBooking.arrival_pilot_id,
                                  pilot_callsign: activeBooking.arrival_pilot_callsign,
                                  pilot_avatar: activeBooking.arrival_pilot_avatar,
                                  type: "arr",
                                  label: "ARR"
                                });
                              }
                              return (
                                <div className="flex -space-x-1.5 items-center">
                                  {pilotsToShow.map((p) => {
                                    const callsign = p.pilot_callsign || "?";
                                    const letter = callsign[0]?.toUpperCase() || "?";
                                    const typeLabel = p.label === "DEP" ? "DEP Only" : p.label === "ARR" ? "ARR Only" : "Full Flight";
                                    return (
                                      <span 
                                        key={`${p.id}-${p.type}`}
                                        className="relative flex-shrink-0 ml-0.5 w-5 h-5 inline-flex select-none" 
                                        title={`Booked by ${callsign} (${typeLabel})`}
                                      >
                                        {p.pilot_avatar ? (
                                          <img 
                                            src={p.pilot_avatar} 
                                            alt={callsign} 
                                            className="w-full h-full rounded-full object-cover border border-blue-400 bg-blue-100 shadow-2xs"
                                            onError={(e) => {
                                              e.currentTarget.style.display = "none";
                                              const fallbackEl = e.currentTarget.parentElement?.querySelector(".avatar-fallback") as HTMLElement;
                                              if (fallbackEl) fallbackEl.style.display = "inline-flex";
                                            }}
                                          />
                                        ) : null}
                                        <span 
                                          className="avatar-fallback w-full h-full rounded-full bg-blue-150 border border-blue-400 text-blue-900 text-[8px] font-black inline-flex items-center justify-center"
                                          style={{ display: p.pilot_avatar ? "none" : "inline-flex" }}
                                        >
                                          {letter}
                                        </span>
                                      </span>
                                    );
                                  })}
                                </div>
                              );
                            })()}
                          </div>
                        </div>

                        {/* Bottom row: Time & Booking status */}
                        {height >= 50 && (
                          <div className="flex items-center justify-between text-[9px] font-medium opacity-75 truncate pt-0.5 border-t border-black/5">
                            <span>{s.scheduled_departure ? new Date(s.scheduled_departure + "Z").toISOString().substring(11, 16) : ""}Z</span>
                            <span>{isDispatched ? "In flight" : isNoShow ? "No show" : isCompleted ? "Completed" : activeBooking ? (bookedBy || "Booked") : s.status}</span>
                          </div>
                        )}
                      </div>

                      {/* Clean borderless ground time connector */}
                      {fb.showGroundTime && (
                        <div
                          className="w-full rounded-lg flex items-center justify-center text-[8px] font-bold overflow-hidden mt-0.5 shadow-2xs"
                          style={{
                            height: `${gtH}px`,
                            background: fb.isGroundIssue ? "var(--status-ground-err-bg)" : "var(--status-ground-ok-bg)",
                            color: fb.isGroundIssue ? "var(--status-ground-err-text)" : "var(--status-ground-ok-text)",
                          }}
                        >
                          {gtH >= 12 ? `GT ${gt}m` : ""}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          /* LIST VIEW: Aircraft Matrix Grid (Y-axis: Fleet Airframe | X-axis: Dates Mon-Sun) */
          <div className="bg-white rounded-xl md:rounded-2xl border border-brand-border shadow-sm overflow-auto max-h-[75vh] -mx-2 md:mx-0" ref={scrollContainerRef}>
            {(() => {
              const listAirframes = filterAircraftId > 0
                ? sortedFleetAirframes.filter(a => Number(a.id) === Number(filterAircraftId))
                : sortedFleetAirframes;

              if (listAirframes.length === 0) {
                return (
                  <div className="text-center py-12 text-gray-400 font-semibold bg-white rounded-2xl border border-dashed border-gray-200 m-4">
                    No fleet aircraft found.
                  </div>
                );
              }

              const isDarkTheme = typeof document !== "undefined" && document.documentElement.classList.contains("dark");

              // Compute maximum flights per day across all aircraft to dynamically set column widths
              const flightsPerDay = days.map((_, colIdx) => {
                let maxCount = 0;
                for (const ac of listAirframes) {
                  const count = filteredSchedules.filter(s => {
                    if (Number(s.aircraft_id) !== Number(ac.id)) return false;
                    const dep = new Date(s.scheduled_departure + "Z");
                    const depCol = dep.getUTCDay() === 0 ? 6 : dep.getUTCDay() - 1;
                    return depCol === colIdx;
                  }).length;
                  if (count > maxCount) maxCount = count;
                }
                return Math.max(maxCount, 1);
              });

              // Dynamic grid column widths: Y-axis (responsive var(--y-axis-width)) + Day columns (width based on flight count)
              const gridTemplateCols = "var(--y-axis-width, 220px) " + flightsPerDay.map(c => `minmax(${c * 230 + (c > 1 ? 16 : 0)}px, ${c}fr)`).join(" ");
              const dayWidthSum = flightsPerDay.reduce((acc, c) => acc + (c * 230 + (c > 1 ? 16 : 0)), 0);

              return (
                <div
                  className="grid relative z-0 border-collapse"
                  style={{
                    gridTemplateColumns: gridTemplateCols,
                    minWidth: `calc(var(--y-axis-width, 220px) + ${dayWidthSum}px)`
                  }}
                >
                  {/* Top-Left Corner Cell: Sticky Header + Sticky Left */}
                  <div className="border-b border-r border-brand-border bg-brand-pale p-3 text-[10px] md:text-xs font-black text-brand uppercase text-center sticky left-0 top-0 z-40 flex items-center justify-center shadow-xs">
                    <span className="hidden md:inline">Fleet Airframe</span>
                    <span className="md:hidden">Fleet</span>
                  </div>

                  {/* Top Row: X-axis Day Headers with single + ADD FLIGHT button per day */}
                  {days.map((d, colIdx) => {
                    const dt = new Date(weekStart + "T00:00:00Z");
                    dt.setUTCDate(dt.getUTCDate() + colIdx);
                    const isToday = dt.toISOString().split("T")[0] === new Date().toISOString().split("T")[0];
                    const dayFlightCount = filteredSchedules.filter(s => {
                      const dep = new Date(s.scheduled_departure + "Z");
                      const depCol = dep.getUTCDay() === 0 ? 6 : dep.getUTCDay() - 1;
                      return depCol === colIdx;
                    }).length;

                    return (
                      <div
                        key={`listh-${d}`}
                        data-day-col={colIdx}
                        className={`border-b border-r border-brand-border p-2.5 text-center sticky top-0 z-30 flex flex-col items-center justify-between gap-1.5 transition-colors ${
                          isToday ? "bg-brand/10 text-brand" : "bg-brand-pale text-gray-600"
                        }`}
                      >
                        <div className="flex flex-col items-center">
                          <span className="text-xs font-black uppercase tracking-wider">{d}</span>
                          <span className="text-[10px] font-bold text-gray-400 font-mono">
                            {dt.getUTCDate()}/{dt.getUTCMonth() + 1}
                          </span>
                          {dayFlightCount > 0 && (
                            <span className="mt-0.5 text-[8px] font-extrabold text-brand bg-brand/10 rounded-full px-2 py-0.5">
                              {dayFlightCount} flight{dayFlightCount !== 1 ? "s" : ""}
                            </span>
                          )}
                        </div>

                        {/* Single + ADD FLIGHT Button or Locked Badge for Past Dates */}
                        {isPastDay(colIdx) ? (
                          <div
                            className="flex items-center justify-center gap-1 py-0.5 px-2 rounded-md text-gray-400 text-[9px] font-extrabold uppercase tracking-wider cursor-not-allowed select-none bg-black/5"
                            title="Cannot schedule flights for past dates"
                          >
                            <span>🔒</span>
                            <span>LOCKED</span>
                          </div>
                        ) : (
                          <button
                            onClick={() => openPopup(colIdx, 12)}
                            className="flex items-center justify-center gap-1 text-[9px] font-black uppercase tracking-wider text-brand/70 hover:text-brand hover:underline transition-all cursor-pointer py-0.5 px-1"
                          >
                            <span>+ ADD FLIGHT</span>
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {/* Rows for each Aircraft */}
                  {listAirframes.map((ac) => {
                    const acType = types.find(t => t.id === ac.aircraft_type_id);
                    const acTypeName = ac.aircraft_type_name || acType?.name || "Aircraft";
                    const imgMap = aircraftImages as Record<string, { url: string; source: string; objectPosition?: string }>;
                    const imgMeta = imgMap[ac.registration] ||
                                    imgMap[ac.registration?.replace("-", "")] ||
                                    imgMap[String(ac.aircraft_type_id)];

                    const imgUrl = imgMeta?.url || (isDarkTheme ? "/oryxops_logo_white.webp" : "/oryxops_logo_colored.webp");
                    const imgSource = imgMeta?.source || null;
                    const isFallback = !imgMeta?.url;

                    return (
                      <Fragment key={`acrow-${ac.id}`}>
                        {/* Sticky Left Y-axis Cell: Aircraft Card */}
                        <div className="border-b border-r border-brand-border bg-white p-1.5 sticky left-0 z-20 flex flex-col justify-between shadow-xs min-h-[220px] h-[220px]">
                          <div className="w-full text-left rounded-xl border border-brand-border bg-white shadow-2xs overflow-hidden flex flex-col h-full">
                            {/* Photo container */}
                            <div className="relative w-full h-[110px] md:h-[135px] bg-brand-pale overflow-hidden shrink-0 flex items-center justify-center p-0.5">
                              <img
                                src={imgUrl}
                                alt={ac.registration}
                                className={isFallback ? "max-h-14 w-auto object-contain p-1" : "w-full h-full object-cover rounded-md"}
                                style={{ objectPosition: imgMeta?.objectPosition || "center 35%" }}
                                onError={(e) => {
                                  const fallbackUrl = isDarkTheme ? "/oryxops_logo_white.webp" : "/oryxops_logo_colored.webp";
                                  e.currentTarget.src = fallbackUrl;
                                  e.currentTarget.className = "max-h-14 w-auto object-contain p-1";
                                }}
                              />
                              {imgSource && !isFallback && (
                                <span className="absolute bottom-1 right-1 text-[7.5px] font-extrabold text-white bg-black/70 backdrop-blur-xs px-1.5 py-0.5 rounded select-none shadow-sm hidden md:block">
                                  © {imgSource}
                                </span>
                              )}
                            </div>

                            {/* Bottom: Registration & Model & Week Flight Count */}
                            <div className="p-1 md:p-2 bg-brand-pale/50 border-t border-brand-border/60 flex flex-col md:flex-row md:items-center md:justify-between gap-0.5 md:gap-1 text-[10px] md:text-[11px] min-w-0 flex-1 justify-center items-center">
                              <div className="flex flex-col min-w-0 text-center md:text-left">
                                <span className="font-black text-brand tracking-wide truncate">{ac.registration}</span>
                                <span className="font-bold text-gray-500 text-[9px] md:text-[10px] truncate">{acTypeName}</span>
                              </div>
                              <span
                                className={`text-[9px] font-black px-1.5 py-0.5 rounded-full shrink-0 ${
                                  (aircraftFlightCounts[ac.id] || 0) === 0
                                    ? "bg-amber-100 text-amber-800 border border-amber-200"
                                    : "bg-brand/10 text-brand"
                                }`}
                                title={`${aircraftFlightCounts[ac.id] || 0} flights scheduled this week`}
                              >
                                {aircraftFlightCounts[ac.id] || 0} {(aircraftFlightCounts[ac.id] || 0) === 1 ? "flt" : "flts"}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* 7 Intersection Cells (one per day) */}
                        {days.map((d, colIdx) => {
                          const dt = new Date(weekStart + "T00:00:00Z");
                          dt.setUTCDate(dt.getUTCDate() + colIdx);
                          const isToday = dt.toISOString().split("T")[0] === new Date().toISOString().split("T")[0];

                          // Flights for this aircraft departing on this day
                          const cellFlights = filteredSchedules
                            .filter((s) => {
                              if (Number(s.aircraft_id) !== Number(ac.id)) return false;
                              const dep = new Date(s.scheduled_departure + "Z");
                              const depCol = dep.getUTCDay() === 0 ? 6 : dep.getUTCDay() - 1;
                              return depCol === colIdx;
                            })
                            .sort((a, b) =>
                              new Date(a.scheduled_departure + "Z").getTime() -
                              new Date(b.scheduled_departure + "Z").getTime()
                            );

                          return (
                            <div
                              key={`cell-${ac.id}-${colIdx}`}
                              className={`border-b border-r border-brand-border p-2 flex flex-row gap-2 items-stretch min-h-[220px] h-[220px] transition-colors relative overflow-hidden ${
                                isToday ? "bg-brand/[0.015]" : "bg-white"
                              }`}
                            >
                              {cellFlights.length === 0 ? (
                                <div className="flex-1" />
                              ) : (
                                cellFlights.map((s) => {
                                  const depDate = new Date(s.scheduled_departure + "Z");
                                  const arrDate = new Date(s.scheduled_arrival + "Z");
                                  const dur = Math.round((arrDate.getTime() - depDate.getTime()) / 360000) / 10;
                                  const bkd = bookings[s.id] || [];
                                  const activeBooking = bkd.find((b: any) => b.status === "booked" || b.status === "completed" || b.status === "dispatched" || b.status === "no_show");
                                  const isCompleted = activeBooking?.status === "completed";
                                  const isDispatched = activeBooking?.status === "dispatched";
                                  const isNoShow = activeBooking?.status === "no_show";
                                  const isBooked = activeBooking && !isCompleted && !isDispatched && !isNoShow;
                                  const hasError = errorSet.has(s.id);
                                  const hasGroundIssue = groundSet.has(s.id);

                                  const pilotsToShow: { pilot_id: number; callsign: string; avatar: string | null; label: string }[] = [];
                                  if (activeBooking) {
                                    if (activeBooking.departure_pilot_id) {
                                      pilotsToShow.push({ pilot_id: activeBooking.departure_pilot_id, callsign: activeBooking.departure_pilot_callsign || "?", avatar: activeBooking.departure_pilot_avatar || null, label: activeBooking.departure_pilot_id === activeBooking.arrival_pilot_id ? "Full" : "DEP" });
                                    }
                                    if (activeBooking.arrival_pilot_id && activeBooking.arrival_pilot_id !== activeBooking.departure_pilot_id) {
                                      pilotsToShow.push({ pilot_id: activeBooking.arrival_pilot_id, callsign: activeBooking.arrival_pilot_callsign || "?", avatar: activeBooking.arrival_pilot_avatar || null, label: "ARR" });
                                    }
                                  }
                                  const depStr = `${String(depDate.getUTCHours()).padStart(2, "0")}:${String(depDate.getUTCMinutes()).padStart(2, "0")} UTC`;
                                  const arrStr = `${String(arrDate.getUTCHours()).padStart(2, "0")}:${String(arrDate.getUTCMinutes()).padStart(2, "0")} UTC`;

                                  return (
                                    <button
                                      key={s.id}
                                      onClick={() => setEditingSchedule(s)}
                                      className={`w-[220px] shrink-0 text-left rounded-2xl border-2 shadow-xs hover:shadow-md transition-all cursor-pointer overflow-hidden p-3.5 flex flex-col justify-between h-full min-h-0 space-y-2 ${
                                        hasError ? "bg-rose-50/70 border-rose-300" :
                                        s.status === "cancelled" ? "bg-slate-50 border-slate-300 opacity-60" :
                                        isCompleted ? "bg-[#eef2ff] border-[#c7d2fe]" :
                                        isDispatched ? "bg-[#f5f3ff] border-[#ddd6fe]" :
                                        isNoShow ? "bg-rose-50/70 border-rose-300" :
                                        isBooked || s.status === "approved" ? "bg-[#f0fdf4] border-[#86efac]" :
                                        s.status === "proposed" ? "bg-[#fefce8] border-[#fde047]" :
                                        "bg-[#f0f9ff] border-[#bae6fd]"
                                      }`}
                                      title={`${s.departure}→${s.arrival} | ${s.aircraft_registration} | ${isDispatched ? "In flight" : isNoShow ? "No show" : s.status} | ${dur}h\nBy: ${s.created_by_name || "?"}${s.approved_by ? ` | Appr: #${s.approved_by}` : ""}\nClick to view/manage`}
                                    >
                                      {/* Top Row: Flight Number (Left) & Status Badge (Right) */}
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="font-extrabold text-base text-[#0f2942] tracking-tight truncate">
                                          {s.flight_number || `#${s.id}`}
                                        </span>
                                        <span
                                          className={`text-[9.5px] font-black uppercase px-2.5 py-0.5 rounded-full border shadow-2xs tracking-wider shrink-0 ${
                                            hasError ? "border-rose-400 text-rose-600 bg-white" :
                                            s.status === "cancelled" ? "border-slate-400 text-slate-500 bg-white" :
                                            isCompleted ? "border-[#bfdbfe] text-[#2563eb] bg-[#dbeafe]" :
                                            isDispatched ? "border-purple-400 text-purple-700 bg-purple-50" :
                                            isNoShow ? "border-rose-400 text-rose-700 bg-rose-50" :
                                            isBooked ? "border-[#fcd34d] text-[#d97706] bg-[#fef3c7]" :
                                            s.status === "approved" ? "border-[#86efac] text-[#15803d] bg-[#dcfce7]" :
                                            s.status === "proposed" ? "border-[#fde047] text-[#ca8a04] bg-[#fef9c3]" :
                                            "border-[#7dd3fc] text-[#0284c7] bg-[#e0f2fe]"
                                          }`}
                                        >
                                          {isDispatched ? "IN FLIGHT" : isNoShow ? "NO SHOW" : isCompleted ? "COMPLETED" : isBooked ? "Booked" : s.status.toUpperCase()}
                                        </span>
                                      </div>

                                      {/* Route & Duration */}
                                      <div className="space-y-1">
                                        <div className="text-xl font-black text-[#1b2b3a] tracking-tight flex items-center gap-2">
                                          <span>{s.departure}</span>
                                          <span className="text-[#800020] text-lg select-none">✈</span>
                                          <span>{s.arrival}</span>
                                        </div>
                                        <div className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                                          <span className="w-3.5 h-3.5 text-gray-500 shrink-0">🕒</span>
                                          <span>{dur}h</span>
                                        </div>
                                      </div>

                                      {/* Warnings badge */}
                                      {(hasError || hasGroundIssue) && (
                                        <div className="text-[8.5px] font-black text-rose-600 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 flex items-center gap-1">
                                          <span>⚠️</span>
                                          <span className="truncate">{hasError ? "Airport Mismatch" : "Short Turnaround"}</span>
                                        </div>
                                      )}

                                      {/* Divider */}
                                      <div className="border-t border-brand-border/40" />

                                      {/* Times: DEP & ARR (UTC) */}
                                      <div className="space-y-1 text-xs">
                                        <div className="flex items-center justify-between">
                                          <span className="font-bold text-gray-400 uppercase text-[11px] tracking-wider">DEP</span>
                                          <span className="font-mono font-bold text-[#1b2b3a] text-xs">{depStr}</span>
                                        </div>
                                        <div className="flex items-center justify-between">
                                          <span className="font-bold text-gray-400 uppercase text-[11px] tracking-wider">ARR</span>
                                          <span className="font-mono font-bold text-[#1b2b3a] text-xs">{arrStr}</span>
                                        </div>
                                      </div>

                                      {/* Divider */}
                                      <div className="border-t border-brand-border/40" />

                                      {/* Pilot Booking Info */}
                                      <div className="shrink-0">
                                        {activeBooking && !isNoShow ? (
                                          <div className="flex items-center justify-between gap-1 min-w-0">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              {pilotsToShow.map((p, idx) => (
                                                <div key={idx} className="flex items-center gap-1.5 min-w-0" title={`Booked by ${p.callsign} (${p.label})`}>
                                                  <span className="relative flex-shrink-0 w-4 h-4 inline-flex select-none">
                                                    {p.avatar ? (
                                                      <img src={p.avatar} alt={p.callsign} className="w-full h-full rounded-full object-cover border border-blue-400" />
                                                    ) : (
                                                      <span className="w-full h-full rounded-full bg-blue-100 border border-blue-400 text-blue-900 text-[7px] font-black inline-flex items-center justify-center">
                                                        {p.callsign[0]?.toUpperCase() || "?"}
                                                      </span>
                                                    )}
                                                  </span>
                                                  <span className="text-[10px] font-black text-[#0284c7] truncate">{p.callsign}</span>
                                                  {pilotsToShow.length > 1 && (
                                                    <span className="text-[7.5px] font-extrabold text-blue-600 bg-blue-50 px-1 py-0.2 rounded border border-blue-200 uppercase">
                                                      {p.label}
                                                    </span>
                                                  )}
                                                </div>
                                              ))}
                                            </div>
                                            <span className="text-[8.5px] font-black text-[#0284c7] bg-[#e0f2fe] px-1.5 py-0.5 rounded uppercase shrink-0 border border-[#bae6fd]">
                                              {pilotsToShow.length > 1 ? "DUAL" : (pilotsToShow[0]?.label || "FULL").toUpperCase()}
                                            </span>
                                          </div>
                                        ) : isNoShow ? (
                                          <div className="flex items-center justify-between gap-1 min-w-0">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              {pilotsToShow.map((p, idx) => (
                                                <div key={idx} className="flex items-center gap-1.5 min-w-0" title={`No Show: ${p.callsign} (${p.label})`}>
                                                  <span className="relative flex-shrink-0 w-4 h-4 inline-flex select-none">
                                                    {p.avatar ? (
                                                      <img src={p.avatar} alt={p.callsign} className="w-full h-full rounded-full object-cover border border-rose-400" />
                                                    ) : (
                                                      <span className="w-full h-full rounded-full bg-rose-100 border border-rose-400 text-rose-900 text-[7px] font-black inline-flex items-center justify-center">
                                                        {p.callsign[0]?.toUpperCase() || "?"}
                                                      </span>
                                                    )}
                                                  </span>
                                                  <span className="text-[10px] font-black text-rose-700 truncate">{p.callsign}</span>
                                                </div>
                                              ))}
                                              {pilotsToShow.length === 0 && (
                                                <span className="text-xs font-bold text-rose-600">No Show</span>
                                              )}
                                            </div>
                                            <span className="text-[8.5px] font-black text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded uppercase shrink-0 border border-rose-300">
                                              RELEASED
                                            </span>
                                          </div>
                                        ) : (
                                          <div className="flex items-center justify-between text-gray-400 text-xs">
                                            <span className="text-xs italic font-medium text-gray-400">Unbooked</span>
                                            <span className="text-[9px] font-bold uppercase bg-gray-100 px-2 py-0.5 rounded text-gray-400 border border-gray-200 tracking-wider">OPEN</span>
                                          </div>
                                        )}
                                      </div>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          );
                        })}
                      </Fragment>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* EDIT POPUP */}
      {editingSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setEditingSchedule(null)}>
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-brand mb-3">{editingSchedule.flight_number || `#${editingSchedule.id}`}</h3>
            <div className="space-y-1 text-sm text-gray-600 mb-4">
              <p>{editingSchedule.departure} → {editingSchedule.arrival} <span className="text-xs opacity-60">({Math.round((new Date(editingSchedule.scheduled_arrival + "Z").getTime() - new Date(editingSchedule.scheduled_departure + "Z").getTime()) / 360000) / 10}h)</span></p>
              <p>Aircraft: {editingSchedule.aircraft_registration}</p>
              <p>Status: <span className="font-semibold">{editingSchedule.status}</span> · By: {editingSchedule.created_by_name || "?"}{editingSchedule.approved_by ? ` · Appr: #${editingSchedule.approved_by}` : ""}</p>
              <p className="text-xs text-gray-400">Dep: {new Date(editingSchedule.scheduled_departure + "Z").toISOString().replace("T", " ").slice(0, 16)}</p>
              <p className="text-xs text-gray-400">Arr: {new Date(editingSchedule.scheduled_arrival + "Z").toISOString().replace("T", " ").slice(0, 16)}</p>
              {(() => { 
                const bkd = bookings[editingSchedule.id] || []; 
                const activeBooking = bkd.find((b: any) => b.status === "booked" || b.status === "completed" || b.status === "dispatched" || b.status === "no_show");
                if (!activeBooking) return null;
                const isCompleted = activeBooking.status === "completed";
                const isDispatched = activeBooking.status === "dispatched";
                const isNoShow = activeBooking.status === "no_show";
                const label = isCompleted ? "Completed" : isDispatched ? "In Flight" : isNoShow ? "No Show" : "Booked";
                const colorClass = isCompleted ? "text-indigo-600" : isDispatched ? "text-emerald-600" : isNoShow ? "text-red-600" : "text-blue-600";
                const bgClass = isNoShow ? "bg-error/10 border border-error/20 rounded-lg p-2" : "";
                return (
                  <div className={`text-xs ${colorClass} font-semibold space-y-1 border-t border-brand-border/40 pt-2 mt-2 ${bgClass}`}>
                    {activeBooking.departure_pilot_id === activeBooking.arrival_pilot_id ? (
                      <p>{label} (Full Flight): {activeBooking.departure_pilot_callsign}</p>
                    ) : (
                      <>
                        {activeBooking.departure_pilot_id && <p>{label} (Departure): {activeBooking.departure_pilot_callsign}</p>}
                        {activeBooking.arrival_pilot_id && <p>{label} (Arrival): {activeBooking.arrival_pilot_callsign}</p>}
                      </>
                    )}
                    {isNoShow && (
                      <div className="mt-1">
                        <span className="badge badge-error badge-xs">Released for re-booking</span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
            
            {/* Shift/Edit Times Form */}
            <div className="border-t border-brand-border/40 pt-3.5 mt-3.5 mb-4 space-y-3">
              <h4 className="text-[11px] font-bold text-brand uppercase tracking-wider">Shift Flight Times (UTC)</h4>
              <div>
                <label className="block text-[9px] font-bold text-gray-500 mb-1">Departure</label>
                <input
                  type="datetime-local"
                  value={editDepTime ? editDepTime.slice(0, 16) : ""}
                  onChange={(e) => setEditDepTime(e.target.value)}
                  className="w-full border border-brand-border rounded-xl px-3 py-1.5 text-xs font-semibold focus:outline-none focus:border-brand bg-white text-gray-700"
                />
              </div>
              <div>
                <label className="block text-[9px] font-bold text-gray-500 mb-1">Arrival</label>
                <input
                  type="datetime-local"
                  value={editArrTime ? editArrTime.slice(0, 16) : ""}
                  onChange={(e) => setEditArrTime(e.target.value)}
                  className="w-full border border-brand-border rounded-xl px-3 py-1.5 text-xs font-semibold focus:outline-none focus:border-brand bg-white text-gray-700"
                />
              </div>
              <button
                type="button"
                disabled={updatingTime}
                onClick={async () => {
                  if (!editDepTime || !editArrTime) return;
                  setUpdatingTime(true);
                  try {
                    const formatDt = (s: string) => s.slice(0, 19).replace("T", " ");
                    const res = await dispatch(updateSchedule({
                      id: editingSchedule.id,
                      data: {
                        scheduled_departure: formatDt(editDepTime),
                        scheduled_arrival: formatDt(editArrTime)
                      }
                    }));
                    if (updateSchedule.fulfilled.match(res)) {
                      alert("Schedule times shifted successfully!");
                      refreshSchedules();
                      setEditingSchedule(null);
                    } else {
                      alert("Failed to shift schedule times: " + ((res.payload as string) || res.error?.message || "Unknown error"));
                    }
                  } catch (err: any) {
                    alert("Error: " + err.message);
                  } finally {
                    setUpdatingTime(false);
                  }
                }}
                className="w-full rounded-full bg-brand text-white py-1.5 hover:bg-brand-dark text-[10px] font-black transition-colors cursor-pointer text-center"
              >
                {updatingTime ? "Saving..." : "Save Shifted Times"}
              </button>
            </div>
            <div className="flex flex-col gap-3 text-xs font-bold">
              {editingSchedule.status === "approved" && (() => {
                const bkd = bookings[editingSchedule.id] || [];
                const activeBooking = bkd.find((b: any) => b.status === "booked" || b.status === "completed");
                if (activeBooking?.status === "completed") return null;
                const depBooked = activeBooking ? activeBooking.departure_pilot_id !== null : false;
                const arrBooked = activeBooking ? activeBooking.arrival_pilot_id !== null : false;
                
                return (
                  <div className="flex flex-col gap-2 w-full">
                    {!depBooked && (
                      <button 
                        onClick={async () => { 
                          const res = await dispatch(createScheduleBooking({ scheduleId: editingSchedule.id, bookingType: "departure" })); 
                          if (createScheduleBooking.fulfilled.match(res)) {
                            alert("Departure leg booked successfully!");
                            refreshSchedules(); 
                            setEditingSchedule(null); 
                          } else {
                            alert("Booking failed: " + ((res.payload as string) || res.error?.message || "Unknown error"));
                          }
                        }} 
                        className="w-full rounded-full bg-blue-600 text-white py-2 hover:bg-blue-700 cursor-pointer text-center font-bold"
                      >
                        Book Departure
                      </button>
                    )}
                    {!arrBooked && (
                      <button 
                        onClick={async () => { 
                          const res = await dispatch(createScheduleBooking({ scheduleId: editingSchedule.id, bookingType: "arrival" })); 
                          if (createScheduleBooking.fulfilled.match(res)) {
                            alert("Arrival leg booked successfully!");
                            refreshSchedules(); 
                            setEditingSchedule(null); 
                          } else {
                            alert("Booking failed: " + ((res.payload as string) || res.error?.message || "Unknown error"));
                          }
                        }} 
                        className="w-full rounded-full bg-indigo-600 text-white py-2 hover:bg-indigo-700 cursor-pointer text-center font-bold"
                      >
                        Book Arrival
                      </button>
                    )}
                    {!depBooked && !arrBooked && (
                      <button 
                        onClick={async () => { 
                          const res = await dispatch(createScheduleBooking({ scheduleId: editingSchedule.id, bookingType: "both" })); 
                          if (createScheduleBooking.fulfilled.match(res)) {
                            alert("Full flight booked successfully!");
                            refreshSchedules(); 
                            setEditingSchedule(null); 
                          } else {
                            alert("Booking failed: " + ((res.payload as string) || res.error?.message || "Unknown error"));
                          }
                        }} 
                        className="w-full rounded-full bg-brand text-white py-2 hover:bg-brand-dark cursor-pointer text-center font-bold"
                      >
                        Book Full Flight
                      </button>
                    )}
                  </div>
                );
              })()}

              {editingSchedule.status === "draft" && (
                (() => {
                  const depDate = new Date(editingSchedule.scheduled_departure + "Z");
                  const arrDate = new Date(editingSchedule.scheduled_arrival + "Z");
                  const durHrs = (arrDate.getTime() - depDate.getTime()) / 3600000;
                  const isShort = durHrs < 8.0;
                  const tokenCount = isShort ? (quota?.purchased_short_slots ?? 0) : (quota?.purchased_long_slots ?? 0);
                  const tokenLabel = isShort ? "Short-Haul" : "Long-Haul";
                  const isBlocked = quota && quota.remaining_free_slots === 0 && tokenCount === 0;

                  return (
                    <div className="w-full text-[11px] bg-brand-pale border border-brand-border rounded-xl p-2.5 space-y-1 mb-2">
                      <p className="font-bold text-brand-dark flex justify-between">
                        <span>Proposal Quota:</span>
                        <a href="/shop" className="text-brand hover:underline font-extrabold">Shop &rarr;</a>
                      </p>
                      {quota ? (
                        <div className="text-gray-600 space-y-0.5">
                          <div className="flex justify-between">
                            <span>Weekly Free Limit:</span>
                            <span className="font-bold">{quota.proposals_used} / {quota.weekly_limit}</span>
                          </div>
                          {quota.remaining_free_slots > 0 ? (
                            <p className="text-emerald-700 font-bold mt-1">✓ Proposing this flight is FREE (uses weekly slot)</p>
                          ) : (
                            <div className="space-y-1 border-t border-brand-border/40 pt-1 mt-1 font-semibold">
                              {isBlocked ? (
                                <p className="text-rose-600 font-bold">❌ Weekly free slots exhausted. No {tokenLabel} token available. Buy one in the Shop to propose.</p>
                              ) : (
                                <>
                                  <p className="text-amber-800 text-[10px]">Weekly quota reached! Proposing will consume 1x {tokenLabel} token.</p>
                                  <div className="grid grid-cols-2 gap-1 text-[9px] text-gray-500 font-bold uppercase tracking-wider text-center">
                                    <div className={`p-1 rounded border ${isShort ? "bg-brand/10 border-brand text-brand" : "bg-white/60 border-brand-border/40"}`}>
                                      <div>Short Token</div>
                                      <div className="text-xs font-black">{quota.purchased_short_slots} left</div>
                                    </div>
                                    <div className={`p-1 rounded border ${!isShort ? "bg-brand/10 border-brand text-brand" : "bg-white/60 border-brand-border/40"}`}>
                                      <div>Long Token</div>
                                      <div className="text-xs font-black">{quota.purchased_long_slots} left</div>
                                    </div>
                                  </div>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-gray-400">Loading quota details...</p>
                      )}
                    </div>
                  );
                })()
              )}

              <div className="flex gap-2 flex-wrap w-full">
                {editingSchedule.status === "draft" && (
                  (() => {
                    const depDate = new Date(editingSchedule.scheduled_departure + "Z");
                    const arrDate = new Date(editingSchedule.scheduled_arrival + "Z");
                    const durHrs = (arrDate.getTime() - depDate.getTime()) / 3600000;
                    const isShort = durHrs < 8.0;
                    const tokenCount = isShort ? (quota?.purchased_short_slots ?? 0) : (quota?.purchased_long_slots ?? 0);
                    const isBlocked = quota && quota.remaining_free_slots === 0 && tokenCount === 0;

                    return (
                      <button 
                        onClick={async () => { 
                          const res = await dispatch(proposeSchedule(editingSchedule.id)); 
                          if (proposeSchedule.fulfilled.match(res)) {
                            alert("Schedule proposed successfully!");
                            refreshSchedules(); 
                            setEditingSchedule(null); 
                          } else {
                            alert("Failed to propose schedule: " + ((res.payload as string) || res.error?.message || "Unknown error"));
                          }
                        }} 
                        disabled={Boolean(isBlocked)}
                        className="flex-1 rounded-full bg-blue-500 hover:bg-blue-600 disabled:bg-gray-200 disabled:text-gray-400 text-white py-2 cursor-pointer font-bold disabled:cursor-not-allowed text-center"
                      >
                        Propose
                      </button>
                    );
                  })()
                )}
                {editingSchedule.status === "proposed" && (
                  <>
                    <button 
                      onClick={async () => { 
                        const res = await dispatch(approveSchedule(editingSchedule.id)); 
                        if (approveSchedule.fulfilled.match(res)) {
                          alert("Schedule approved successfully!");
                          refreshSchedules(); 
                          setEditingSchedule(null); 
                        } else {
                          alert("Failed to approve schedule: " + ((res.payload as string) || res.error?.message || "Unknown error"));
                        }
                      }} 
                      className="flex-1 rounded-full bg-green-600 text-white py-2 hover:bg-green-700 cursor-pointer"
                    >
                      Approve
                    </button>
                    <button 
                      onClick={async () => { 
                        const res = await dispatch(rejectSchedule(editingSchedule.id)); 
                        if (rejectSchedule.fulfilled.match(res)) {
                          alert("Schedule rejected successfully!");
                          refreshSchedules(); 
                          setEditingSchedule(null); 
                        } else {
                          alert("Failed to reject schedule: " + ((res.payload as string) || res.error?.message || "Unknown error"));
                        }
                      }} 
                      className="flex-1 rounded-full bg-yellow-500 text-white py-2 hover:bg-yellow-600 cursor-pointer"
                    >
                      Reject
                    </button>
                  </>
                )}
                
                {(() => {
                  const bkd = bookings[editingSchedule.id] || [];
                  const activeBooking = bkd.find((b: any) => b.status === "booked");
                  if (!activeBooking) return null;
                  
                  const myDepBooking = activeBooking.departure_pilot_id === user?.id && activeBooking.arrival_pilot_id !== user?.id ? activeBooking : null;
                  const myArrBooking = activeBooking.arrival_pilot_id === user?.id && activeBooking.departure_pilot_id !== user?.id ? activeBooking : null;
                  const myBothBooking = activeBooking.departure_pilot_id === user?.id && activeBooking.arrival_pilot_id === user?.id ? activeBooking : null;
                  
                  return (
                    <>
                      {myDepBooking && (
                        <button 
                          onClick={async () => { 
                            if (confirm("Cancel your departure booking?")) {
                              const res = await dispatch(cancelBooking(myDepBooking.id)); 
                              if (cancelBooking.fulfilled.match(res)) {
                                alert("Departure booking cancelled!");
                                refreshSchedules(); 
                                setEditingSchedule(null); 
                              } else {
                                alert("Failed to cancel booking: " + ((res.payload as string) || res.error?.message || "Unknown error"));
                              }
                            }
                          }} 
                          className="flex-1 rounded-full bg-red-600 text-white py-2 hover:bg-red-700 cursor-pointer"
                        >
                          Cancel Departure
                        </button>
                      )}
                      {myArrBooking && (
                        <button 
                          onClick={async () => { 
                            if (confirm("Cancel your arrival booking?")) {
                              const res = await dispatch(cancelBooking(myArrBooking.id)); 
                              if (cancelBooking.fulfilled.match(res)) {
                                alert("Arrival booking cancelled!");
                                refreshSchedules(); 
                                setEditingSchedule(null); 
                              } else {
                                alert("Failed to cancel booking: " + ((res.payload as string) || res.error?.message || "Unknown error"));
                              }
                            }
                          }} 
                          className="flex-1 rounded-full bg-red-600 text-white py-2 hover:bg-red-700 cursor-pointer"
                        >
                          Cancel Arrival
                        </button>
                      )}
                      {myBothBooking && (
                        <button 
                          onClick={async () => { 
                            if (confirm("Cancel your booking?")) {
                              const res = await dispatch(cancelBooking(myBothBooking.id)); 
                              if (cancelBooking.fulfilled.match(res)) {
                                alert("Booking cancelled!");
                                refreshSchedules(); 
                                setEditingSchedule(null); 
                              } else {
                                alert("Failed to cancel booking: " + ((res.payload as string) || res.error?.message || "Unknown error"));
                              }
                            }
                          }} 
                          className="flex-1 rounded-full bg-red-600 text-white py-2 hover:bg-red-700 cursor-pointer"
                        >
                          Cancel Booking
                        </button>
                      )}
                    </>
                  );
                })()}

                <button 
                  onClick={async () => { 
                    if (confirm("Cancel this flight?")) { 
                      const res = await dispatch(deleteSchedule(editingSchedule.id)); 
                      if (deleteSchedule.fulfilled.match(res)) {
                        alert("Schedule deleted successfully!");
                        refreshSchedules(); 
                        setEditingSchedule(null); 
                      } else {
                        alert("Failed to delete schedule: " + ((res.payload as string) || res.error?.message || "Unknown error"));
                      }
                    } 
                  }} 
                  className="flex-1 rounded-full bg-red-500 text-white py-2 hover:bg-red-600 cursor-pointer"
                >
                  Delete
                </button>
                <button onClick={() => setEditingSchedule(null)} className="flex-1 rounded-full bg-gray-200 text-gray-600 py-2 hover:bg-gray-300 cursor-pointer">Close</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CREATE POPUP — 2-Step: Step 1: Aircraft Picker Slider | Step 2: Route & Time */}
      {popup && (() => {
        const filteredFrames = sortedFleetAirframes;
        const selectedAc = filteredFrames.find(a => a.id === selAircraftId);
        const selectedAcType = selectedAc ? types.find(t => t.id === selectedAc.aircraft_type_id) : null;
        const selectedAcImg = selectedAc ? (aircraftImages as any)[String(selectedAc.aircraft_type_id)] : null;

        const dayDate = new Date(weekStart + "T00:00:00Z");
        dayDate.setUTCDate(dayDate.getUTCDate() + popup.day);
        const dayLabel = `${days[popup.day]} ${dayDate.getUTCDate()}/${dayDate.getUTCMonth() + 1}`;

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
            onClick={() => setPopup(null)}
          >
            <div
              className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl mx-4 overflow-hidden"
              onClick={e => e.stopPropagation()}
              style={{ maxHeight: "90vh" }}
            >
              {/* Modal Header */}
              <div className="bg-gradient-to-r from-brand-dark to-brand px-6 py-4 flex items-center justify-between">
                <div>
                  <p className="text-white/70 text-[10px] font-black uppercase tracking-widest">New Flight · {dayLabel}</p>
                  <h3 className="text-white text-lg font-black mt-0.5">
                    {createStep === 1 ? "Select Aircraft" : "Configure Flight"}
                  </h3>
                </div>
                <div className="flex items-center gap-3">
                  {/* Step indicator */}
                  <div className="flex gap-1.5">
                    <div className={`w-2 h-2 rounded-full transition-all ${createStep === 1 ? "bg-white scale-110" : "bg-white/40"}`} />
                    <div className={`w-2 h-2 rounded-full transition-all ${createStep === 2 ? "bg-white scale-110" : "bg-white/40"}`} />
                  </div>
                  <button
                    onClick={() => setPopup(null)}
                    className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-white text-lg transition-all cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              </div>

              {createStep === 1 ? (
                /* ── STEP 1: Aircraft Slider ── */
                <div className="p-6" style={{ overflowY: "auto", maxHeight: "calc(90vh - 82px)" }}>
                  <p className="text-xs text-gray-500 font-semibold mb-4">
                    Choose the airframe you want to schedule. Swipe or scroll horizontally.
                  </p>
                  {filteredFrames.length === 0 ? (
                    <div className="text-center py-10">
                      <p className="text-gray-400 font-semibold text-sm">No qualified aircraft available.</p>
                      <p className="text-gray-300 text-xs mt-1">Contact staff to configure your aircraft types.</p>
                    </div>
                  ) : (
                    <div
                      className="flex gap-4 overflow-x-auto pb-3"
                      style={{ scrollSnapType: "x mandatory", WebkitOverflowScrolling: "touch" }}
                    >
                      {filteredFrames.map(ac => {
                        const t = types.find(ty => ty.id === ac.aircraft_type_id);
                        const img = (aircraftImages as any)[String(ac.aircraft_type_id)];
                        const isSelected = ac.id === selAircraftId;
                        return (
                          <button
                            key={ac.id}
                            onClick={() => setSelAircraftId(isSelected ? 0 : ac.id)}
                            className={`flex-shrink-0 w-52 rounded-2xl border-2 overflow-hidden transition-all cursor-pointer text-left shadow-sm hover:shadow-lg ${
                              isSelected
                                ? "border-brand shadow-brand/20 scale-[1.02]"
                                : "border-brand-border hover:border-brand/40"
                            }`}
                            style={{ scrollSnapAlign: "start" }}
                          >
                            {/* Aircraft Image */}
                            <div className="h-28 bg-gray-100 relative overflow-hidden">
                              {img ? (
                                <img
                                  src={img.url}
                                  alt={t?.name || ac.registration}
                                  className="w-full h-full object-cover"
                                  style={{ objectPosition: img.objectPosition || "center 40%" }}
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <svg className="w-12 h-12 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                                  </svg>
                                </div>
                              )}
                              {isSelected && (
                                <div className="absolute inset-0 bg-brand/10 flex items-center justify-center">
                                  <div className="w-8 h-8 rounded-full bg-brand flex items-center justify-center shadow-lg">
                                    <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3">
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                    </svg>
                                  </div>
                                </div>
                              )}
                            </div>
                            {/* Aircraft Info */}
                            <div className="p-3 bg-white">
                              <div className="flex items-center justify-between gap-1">
                                <p className="text-xs font-black text-gray-900 truncate">{ac.registration}</p>
                                <span
                                  className={`text-[9px] font-black px-1.5 py-0.2 rounded-full shrink-0 ${
                                    (aircraftFlightCounts[ac.id] || 0) === 0
                                      ? "bg-amber-100 text-amber-800 border border-amber-200"
                                      : "bg-brand-pale text-brand"
                                  }`}
                                  title={`${aircraftFlightCounts[ac.id] || 0} flights scheduled this week`}
                                >
                                  {aircraftFlightCounts[ac.id] || 0} {(aircraftFlightCounts[ac.id] || 0) === 1 ? "flt" : "flts"}
                                </span>
                              </div>
                              <p className="text-[10px] font-bold text-brand truncate mt-0.5">{t?.name || "Unknown"}{t?.liveryname ? ` · ${t.liveryname}` : ""}</p>
                              <div className="flex items-center gap-1.5 mt-2">
                                <span className="text-[9px] font-black text-gray-400 uppercase bg-gray-100 px-1.5 py-0.5 rounded">{ac.current_airport}</span>
                                <span className="text-[9px] text-gray-300 font-bold">parked at</span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Step 1 → Step 2 CTA */}
                  <div className="mt-6 flex gap-3">
                    <button
                      onClick={() => setPopup(null)}
                      className="flex-1 py-3 rounded-2xl border border-brand-border text-gray-500 font-bold text-sm hover:bg-gray-50 transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      disabled={!selAircraftId}
                      onClick={() => {
                        if (selAircraftId > 0) {
                          setCreateStep(2);
                          loadRoutesForAircraft(selAircraftId, popup.day, popup.hour);
                        }
                      }}
                      className="flex-[2] py-3 rounded-2xl bg-gradient-to-r from-brand-dark to-brand text-white font-bold text-sm hover:shadow-lg hover:-translate-y-0.5 transition-all disabled:opacity-40 cursor-pointer"
                    >
                      Next — Configure Route →
                    </button>
                  </div>
                </div>
              ) : (
                /* ── STEP 2: Route & Time Form ── */
                <div className="p-6" style={{ overflowY: "auto", maxHeight: "calc(90vh - 82px)" }}>
                  {/* Selected aircraft preview */}
                  {selectedAc && (
                    <div className="flex items-center gap-3 mb-5 p-3 rounded-2xl bg-brand-pale border border-brand/20">
                      <div className="w-16 h-10 rounded-xl overflow-hidden shrink-0 bg-gray-100">
                        {selectedAcImg ? (
                          <img
                            src={selectedAcImg.url}
                            alt={selectedAcType?.name || selectedAc.registration}
                            className="w-full h-full object-cover"
                            style={{ objectPosition: selectedAcImg.objectPosition || "center 40%" }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <svg className="w-6 h-6 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                            </svg>
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-brand">{selectedAc.registration}</p>
                        <p className="text-[10px] text-gray-500 font-semibold truncate">{selectedAcType?.name || "?"}{selectedAcType?.liveryname ? ` · ${selectedAcType.liveryname}` : ""}</p>
                        {popup.position && <p className="text-[10px] text-gray-400 mt-0.5 font-semibold">Current position: <span className="font-black text-brand">{popup.position}</span></p>}
                      </div>
                      <button
                        onClick={() => { setCreateStep(1); setSelRouteId(0); setAvailableRoutes([]); }}
                        className="ml-auto text-[10px] font-black text-brand/60 hover:text-brand border border-brand/20 px-2 py-1 rounded-lg transition-all cursor-pointer shrink-0"
                      >
                        ← Change
                      </button>
                    </div>
                  )}

                  <div className="space-y-4">
                    {/* Day of Week */}
                    <div>
                      <label className="block text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5">Day of Week</label>
                      <select
                        value={popup.day}
                        onChange={e => {
                          const newDay = Number(e.target.value);
                          setPopup(p => p ? { ...p, day: newDay } : p);
                          if (selAircraftId > 0) loadRoutesForAircraft(selAircraftId, newDay);
                        }}
                        className="w-full border border-brand-border rounded-xl px-3 py-2 text-xs font-semibold bg-white text-gray-700 focus:outline-none focus:border-brand cursor-pointer"
                      >
                        {days.map((d, di) => {
                          const dd = new Date(weekStart + "T00:00:00Z");
                          dd.setUTCDate(dd.getUTCDate() + di);
                          return (
                            <option key={di} value={di}>
                              {d} ({dd.getUTCDate()}/{dd.getUTCMonth() + 1})
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    {/* Time & Ground Time row */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5">Dep Time (UTC)</label>
                        <input
                          type="time"
                          value={selTime}
                          onChange={e => {
                            setSelTime(e.target.value);
                            const h = parseInt(e.target.value.split(":")[0] || "0", 10);
                            if (selAircraftId > 0) loadRoutesForAircraft(selAircraftId, popup.day, h);
                          }}
                          className="w-full border border-brand-border rounded-xl px-3 py-2 text-xs font-semibold bg-white text-gray-700 focus:outline-none focus:border-brand cursor-pointer"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5">Ground Time (min)</label>
                        <input
                          type="number"
                          min={30}
                          max={360}
                          step={15}
                          value={selGroundTime}
                          onChange={e => setSelGroundTime(Number(e.target.value))}
                          className="w-full border border-brand-border rounded-xl px-3 py-2 text-xs font-semibold bg-white text-gray-700 focus:outline-none focus:border-brand"
                        />
                      </div>
                    </div>

                    {/* Override Departure Airport */}
                    <div>
                      <label className="block text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5">
                        Override Dep ICAO <span className="text-gray-400 font-normal lowercase">(optional)</span>
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          maxLength={4}
                          value={selOverrideDep}
                          onChange={e => setSelOverrideDep(e.target.value.toUpperCase())}
                          placeholder={popup.position || "e.g. OTHH"}
                          className="flex-1 border border-brand-border rounded-xl px-3 py-2 text-xs font-mono font-bold uppercase focus:outline-none focus:border-brand bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (selAircraftId > 0) loadRoutesForAircraft(selAircraftId, popup.day, popup.hour, selOverrideDep);
                          }}
                          disabled={!selOverrideDep || selOverrideDep.trim().length !== 4}
                          className="px-4 py-2 bg-brand text-white rounded-xl text-xs font-bold hover:bg-brand-dark transition-all disabled:opacity-40 cursor-pointer"
                        >
                          Query DB
                        </button>
                      </div>
                    </div>

                    {/* Route Selection */}
                    <div>
                      <label className="block text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5">
                        Route from {popup.position || "OTHH"}
                      </label>
                      {loadingRoutes ? (
                        <div className="py-6 text-center text-xs text-gray-400 font-semibold animate-pulse">Loading certified routes…</div>
                      ) : availableRoutes.length === 0 ? (
                        <div className="py-4 px-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-semibold">
                          No certified routes found from {popup.position || "OTHH"} for this aircraft type.
                        </div>
                      ) : (
                        <select
                          value={selRouteId}
                          onChange={e => setSelRouteId(Number(e.target.value))}
                          className="w-full border border-brand-border rounded-xl px-3 py-2.5 text-xs font-semibold bg-white text-gray-700 focus:outline-none focus:border-brand cursor-pointer"
                        >
                          <option value={0}>Choose a route…</option>
                          {availableRoutes.map(r => (
                            <option key={r.id} value={r.id}>
                              {r.dep} → {r.arr} {r.fltnum ? `[${r.fltnum}]` : ""} ({Math.round(r.duration / 360) / 10}h)
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {/* Route Preview Card */}
                    {selectedRoute && (
                      <div className="p-3 bg-brand-pale/60 rounded-xl border border-brand-border/40 text-xs">
                        <div className="flex items-center justify-between font-bold text-brand">
                          <span>{selectedRoute.dep}</span>
                          <span className="text-gray-400 font-normal">──────✈──────</span>
                          <span>{selectedRoute.arr}</span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-gray-500 mt-1">
                          <span>{selectedRoute.fltnum || "Standard"}</span>
                          <span>{Math.round(selectedRoute.duration / 360) / 10} hours flight</span>
                        </div>
                      </div>
                    )}

                    {/* Modal Footer CTA */}
                    <div className="pt-2 flex gap-3">
                      <button
                        onClick={() => setCreateStep(1)}
                        className="flex-1 py-3 rounded-2xl border border-brand-border text-gray-500 font-bold text-sm hover:bg-gray-50 transition-all cursor-pointer"
                      >
                        ← Back
                      </button>
                      <button
                        onClick={doCreate}
                        disabled={!selAircraftId || !selRouteId}
                        className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-brand-dark to-brand text-white font-bold text-sm hover:shadow-lg hover:-translate-y-0.5 transition-all disabled:opacity-40 cursor-pointer"
                      >
                        Save as Draft
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

    </div>
  );
}
