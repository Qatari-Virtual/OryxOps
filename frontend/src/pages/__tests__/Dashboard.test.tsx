import { configureStore } from "@reduxjs/toolkit";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { MotionGlobalConfig } from "framer-motion";
import { afterEach, describe, expect, it, vi } from "vitest";

import Dashboard from "../Dashboard";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import authReducer from "@/store/slices/authSlice";

MotionGlobalConfig.skipAnimations = true;

const PILOT = { id: 123, callsign: "QRV123", name: "Test Pilot", grade: 4 };

/** Legs as `GET /api/v1/fleet/my-assignment` returns them. */
const outbound = { schedule_id: "s-1", callsign: "QTR001", origin_icao: "OTHH", destination_icao: "EGLL" };
const inbound = { schedule_id: "s-2", callsign: "QTR002", origin_icao: "EGLL", destination_icao: "OTHH" };
const detailed = {
  ...outbound,
  origin_city: "Doha",
  origin_country: "QA",
  destination_icao: "LOWW",
  destination_city: "Vienna",
  destination_country: "AT",
  duration_seconds: 20400,
};

function assigned(...legs: unknown[]) {
  return {
    linked: true,
    assignments: [{ aircraft_id: "if-a7-ann", registration: "A7-ANN", legs }],
  };
}

const unassigned = { linked: true, assignments: [] };

function guardAlert(overrides: Record<string, unknown> = {}) {
  return {
    alert_id: "tod:101",
    alert_type: "stopped_at_tod",
    aircraft_id: "if-a7-ann",
    registration: "A7-ANN",
    pilot_id: PILOT.id,
    pilot_callsign: PILOT.callsign,
    status: "StoppedAlert",
    escalates_at: "2027-01-15T14:30:00Z",
    seconds_remaining: 720,
    last_reminded_at: null,
    ...overrides,
  };
}

interface Backend {
  /** Response body, or an HTTP error status. */
  mine?: object | number;
  alerts?: unknown[];
  flights?: unknown[];
  pireps?: unknown[];
}

function mockBackend({ mine = unassigned, alerts = [], flights = [], pireps = [] }: Backend = {}) {
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname === "/api/v1/fleet/my-assignment") {
      return typeof mine === "number" ? respond({ detail: "boom" }, mine) : respond(mine);
    }
    if (url.pathname === "/api/v1/fleet/pireps") {
      return respond({ linked: true, flights: pireps });
    }
    if (url.pathname === "/api/v1/guards/alerts") {
      return respond({ count: alerts.length, alerts });
    }
    if (url.pathname === "/api/v1/telemetry/live") {
      return respond({ active_flights_count: 7, flights });
    }
    if (url.pathname === "/api/v1/fleet/live") {
      return respond({ count: 12, aircraft: [] });
    }
    return respond({ detail: "not found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderDashboard() {
  const store = configureStore({
    reducer: { auth: authReducer, [oryxOpsApi.reducerPath]: oryxOpsApi.reducer },
    middleware: (getDefault) => getDefault().concat(oryxOpsApi.middleware),
    preloadedState: {
      auth: { user: PILOT, token: "test-token", loading: false, error: null },
    },
  });

  return render(
    <Provider store={store}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </Provider>,
  );
}


describe("Dashboard (My Scheduled Flights)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("shows an empty state with a CTA to the fleet when unassigned", async () => {
    mockBackend();
    renderDashboard();

    expect(await screen.findByText(/our oryx is heartbroken/i)).toBeInTheDocument();
    expect(screen.getByTestId("sad-oryx")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /find available aircraft/i })).toHaveAttribute(
      "href",
      "/fleet",
    );
    // No pilot header on the card: the app shell already identifies the pilot.
    expect(screen.queryByText(/pilot self-assignment/i)).not.toBeInTheDocument();
    expect(screen.queryByText("QRV123")).not.toBeInTheDocument();
    expect(screen.queryByText("Captain")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders a 1-leg assignment from Infinite Flight without invented times", async () => {
    mockBackend({ mine: assigned(outbound) });
    renderDashboard();

    expect(await screen.findByText("A7-ANN")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Leg 1" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Leg 2" })).not.toBeInTheDocument();
    expect(screen.getByText("QTR001")).toBeInTheDocument();
    expect(screen.queryByText(/UTC/)).not.toBeInTheDocument();
    // The page title already says these are scheduled; only changes of state are shown.
    expect(screen.queryByText("Scheduled")).not.toBeInTheDocument();
    // The mock card's confirm action must not appear on live data.
    expect(screen.queryByRole("button", { name: /confirm assignment/i })).not.toBeInTheDocument();
  });

  it("shows airframe facts, cities, flags, duration and Oryxie's links", async () => {
    mockBackend({
      mine: {
        linked: true,
        assignments: [{
          registration: "A7-AJH",
          aircraft_icao: "A21N",
          aircraft_name: "Airbus A321 NEO",
          livery_name: "Generic",
          legs: [detailed],
        }],
      },
    });
    renderDashboard();

    expect(await screen.findByRole("heading", { name: "A7-AJH" })).toBeInTheDocument();
    expect(screen.queryByText(/^hub /i)).not.toBeInTheDocument();
    // The registration is shown once, and the type code not at all.
    expect(screen.getAllByText("A7-AJH")).toHaveLength(1);
    expect(screen.queryByText("A21N")).not.toBeInTheDocument();
    // The screen-reader label is absolutely positioned; unanchored it adds a second scrollbar.
    expect(screen.getByRole("group", { name: "Leg 1" })).toHaveClass("relative");
    expect(screen.getByRole("img", { name: "Airbus A321 NEO" })).toHaveAttribute(
      "src",
      expect.stringContaining("A21N"),
    );
    expect(screen.getByText("Doha")).toBeInTheDocument();
    expect(screen.getByText("Vienna")).toBeInTheDocument();
    expect(screen.getByTitle("Qatar")).toBeInTheDocument();
    expect(screen.getByTitle("Austria")).toBeInTheDocument();
    expect(screen.getByText("5h 40m")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "My Scheduled Flights" })).toBeInTheDocument();
    const phases = within(screen.getByRole("list", { name: "Flight timeline" })).getAllByRole("listitem");
    expect(phases.map((phase) => phase.textContent)).toEqual(["Climb25m", "AP+4h 45m", "TODat 5h 10m"]);
    expect(screen.queryByText(/phases estimated/i)).not.toBeInTheDocument();
    const bar = [...screen.getByTestId("timeline-bar").querySelectorAll<HTMLElement>("[data-phase]")];
    expect(bar.map((segment) => segment.style.flexGrow)).toEqual(["25", "285", "30"]);
    expect(screen.getByRole("link", { name: /QTR001/ })).toHaveAttribute(
      "href",
      "https://crew.qatarivirtual.com/routes/search?dep=OTHH&arr=LOWW&fltnum=&aircraft=&duration=&sortby=fltnum_asc",
    );
    expect(screen.getByTitle("Austria").closest("svg")).toHaveClass("h-5", "w-[30px]");
    // No aircraft name or livery text; only the registration and the photo.
    expect(screen.queryByText(/Airbus A321/)).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Airbus A321 NEO" }).parentElement).toHaveClass(
      "animate-fly-in",
    );
    expect(screen.getByRole("link", { name: /simbrief/i })).toHaveAttribute(
      "href",
      "https://www.simbrief.com/system/dispatch.php?orig=OTHH&dest=LOWW&type=A21N&callsign=QRV123&airline=QRV",
    );
    expect(screen.getByRole("link", { name: /flightaware/i })).toHaveAttribute(
      "href",
      "https://www.flightaware.com/live/findflight?origin=OTHH&destination=LOWW",
    );
    expect(screen.queryByText(/^leg 1$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/assigned airframe|selected schedule/i)).not.toBeInTheDocument();
  });

  it.each([
    ["A332", "Qatar", "A332"],
    ["A332", "Qatar Cargo", "A332F"],
    ["B789", "Qatar", "B789"],
    ["A321", "Qatar", "A321"],
  ])("shows the %s in %s paint with the %s picture", async (icao, livery, picture) => {
    mockBackend({
      mine: {
        linked: true,
        assignments: [{
          registration: "A7-AAA",
          aircraft_icao: icao,
          aircraft_name: "Test aircraft",
          livery_name: livery,
          legs: [outbound],
        }],
      },
    });
    renderDashboard();

    expect(await screen.findByRole("img", { name: "Test aircraft" })).toHaveAttribute(
      "src",
      expect.stringMatching(new RegExp(`/${picture}\\.webp`)),
    );
  });

  it("shows every aircraft the pilot has booked, each with its own release", async () => {
    const second = { aircraft_id: "if-a7-bbb", registration: "A7-BBB", legs: [inbound] };
    mockBackend({ mine: { linked: true, assignments: [...assigned(outbound).assignments, second] } });
    renderDashboard();

    await screen.findByRole("heading", { name: "A7-ANN" });
    expect(screen.getByRole("heading", { name: "A7-BBB" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /hold to unassign/i })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: /book more flights/i })).toHaveLength(1);
  });

  it("renders both legs of a 2-leg assignment", async () => {
    mockBackend({ mine: assigned(outbound, inbound) });
    renderDashboard();

    const leg1 = await screen.findByRole("group", { name: "Leg 1" });
    const leg2 = screen.getByRole("group", { name: "Leg 2" });
    expect(within(leg1).getByText("QTR001")).toBeInTheDocument();
    expect(within(leg2).getByText("QTR002")).toBeInTheDocument();
  });

  const in90 = () => new Date(Date.now() + 90 * 60_000 - 1000).toISOString();
  const withDeadline = (deadline: string, legs = [outbound, inbound]) => ({
    linked: true,
    assignments: [{ ...assigned(...legs).assignments[0], takeoff_deadline_at: deadline }],
  });

  it.each([
    ["one leg", [outbound]],
    ["two legs", [outbound, inbound]],
  ])("counts down to the takeoff deadline of %s", async (_, legs) => {
    mockBackend({ mine: withDeadline(in90(), legs) });
    renderDashboard();

    const timer = await screen.findByRole("timer");
    expect(timer).toHaveTextContent("Takeoff required within 01h 30m");
    expect(timer).toHaveClass("text-amber-600");
  });

  it("turns rose in the last 30 minutes and says when the deadline has passed", async () => {
    mockBackend({ mine: withDeadline(new Date(Date.now() - 1000).toISOString()) });
    renderDashboard();

    const timer = await screen.findByRole("timer");
    expect(timer).toHaveTextContent("Takeoff deadline passed");
    expect(timer).toHaveClass("text-destructive");
  });

  it("hides the countdown and unassign once airborne", async () => {
    mockBackend({
      mine: withDeadline(in90()),
      flights: [
        { registration: "A7-ANN", destination_icao: "EGLL", is_actively_flying: true },
      ],
    });
    renderDashboard();

    expect(await screen.findByRole("status", { name: "Airborne" })).toBeInTheDocument();
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /hold to unassign/i })).not.toBeInTheDocument();
  });

  const releases = (fetchMock: ReturnType<typeof mockBackend>) =>
    fetchMock.mock.calls.filter(([input]) =>
      (input instanceof Request ? input.url : String(input)).includes("/release"),
    );

  async function holdRelease(milliseconds: number) {
    const button = await screen.findByRole("button", { name: /hold to unassign flights/i });
    // Real time: RTK Query batches its updates on timers that fake ones would swallow.
    fireEvent.pointerDown(button);
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));
    fireEvent.pointerUp(button);
  }

  it("does not release when the button is let go early", async () => {
    const fetchMock = mockBackend({ mine: assigned(outbound) });
    renderDashboard();

    await holdRelease(1200);

    expect(releases(fetchMock)).toHaveLength(0);
  });

  it("releases after a 1.5 s hold and shows why when it fails", async () => {
    const fetchMock = mockBackend({ mine: assigned(outbound) });
    renderDashboard();

    await holdRelease(1600);

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be unassigned. not found/i);
    const [request] = releases(fetchMock)[0] as [Request];
    expect(request.method).toBe("POST");
    expect(new URL(request.url).pathname).toBe("/api/v1/fleet/A7-ANN/release");
  });

  it("explains when the account is not linked to Infinite Flight", async () => {
    mockBackend({ mine: { linked: false, assignments: [] } });
    renderDashboard();

    expect(await screen.findByText(/not linked to infinite flight/i)).toBeInTheDocument();
    expect(screen.queryByText(/no active airframe assigned/i)).not.toBeInTheDocument();
  });

  it("marks a leg the assignment reports as stopped, with no guard alert", async () => {
    mockBackend({
      mine: assigned({ ...detailed, stopped: true }),
      alerts: [],
    });
    renderDashboard();

    expect(await screen.findByRole("status", { name: "Stopped at TOD" })).toBeInTheDocument();
    expect(screen.getByText(/to land$/)).toBeInTheDocument();
  });

  it("marks a stopped leg without showing a guard banner", async () => {
    mockBackend({ mine: assigned(outbound), alerts: [guardAlert()] });
    renderDashboard();

    expect(await screen.findByRole("status", { name: "Stopped at TOD" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/operational guard alert/i)).not.toBeInTheDocument();
  });

  it("ignores alerts that belong to another pilot", async () => {
    const fetchMock = mockBackend({
      mine: assigned(outbound),
      alerts: [guardAlert({ pilot_id: 999 })],
    });
    renderDashboard();

    await screen.findByText("A7-ANN");
    await waitFor(() =>
      expect(fetchMock.mock.calls.map(([input]) => (input as Request).url).join()).toContain(
        "/guards/alerts",
      ),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole("status", { name: "Stopped at TOD" })).not.toBeInTheDocument();
  });

  it("shows no summary cards and reads neither the fleet list nor OryxOps bookings", async () => {
    const fetchMock = mockBackend({ mine: assigned(outbound) });
    renderDashboard();

    await screen.findByText("A7-ANN");
    expect(screen.queryByText(/active va flights|available fleet|total flight time/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Book more flights" })).toHaveAttribute("href", "/fleet");
    const paths = fetchMock.mock.calls.map(([input]) => new URL((input as Request).url).pathname);
    expect(paths).not.toContain("/api/v1/fleet/live");
    expect(paths).not.toContain("/api/bookings");
  });

  it("places a plane on the timeline at the live route progress", async () => {
    mockBackend({
      mine: assigned({ ...outbound, duration_seconds: 20400 }, inbound),
      flights: [
        {
          registration: "A7-ANN",
          destination_icao: "EGLL",
          is_actively_flying: true,
          route_progress_percent: 40,
        },
      ],
    });
    renderDashboard();

    const marker = await screen.findByRole("img", { name: "40% of the route flown" });
    expect(screen.getByTestId("timeline-flown")).toHaveStyle({ width: "40%" });
    expect(marker).toHaveStyle({ left: "40%" });
    expect(screen.getAllByRole("img", { name: /of the route flown/ })).toHaveLength(1);
  });

  it("marks a leg airborne when the airframe is flying to its arrival", async () => {
    mockBackend({
      mine: assigned(outbound),
      flights: [{ registration: "A7-ANN", destination_icao: "EGLL", is_actively_flying: true }],
    });
    renderDashboard();

    expect(await screen.findByRole("status", { name: "Airborne" })).toBeInTheDocument();
    // No progress reported, so nothing is coloured as flown.
    expect(screen.queryByTestId("timeline-flown")).not.toBeInTheDocument();
  });

  const flying = (extra: object = {}) => ({
    registration: "A7-ANN",
    destination_icao: "EGLL",
    is_actively_flying: true,
    ...extra,
  });

  it("shows departure, TOD and arrival clock times while in flight", async () => {
    mockBackend({
      mine: assigned({ ...outbound, duration_seconds: 20400, takeoff_at: "2027-01-15T08:12:00Z" }),
      flights: [flying()],
    });
    renderDashboard();

    const times = await screen.findByRole("list", { name: "Flight times" });
    expect(within(times).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Departed08:12z",
      "TOD13:22z",
      "Arrival13:52z",
    ]);
    expect(screen.getByText(/^now \d\d:\d\dz/i)).toBeInTheDocument();
  });

  it("estimates the times from route progress when the takeoff time is unknown", async () => {
    mockBackend({
      mine: assigned({ ...outbound, duration_seconds: 20400 }),
      flights: [flying({ route_progress_percent: 40 })],
    });
    renderDashboard();

    const times = await screen.findByRole("list", { name: "Flight times" });
    expect(within(times).getAllByRole("listitem")[0]).toHaveTextContent(/^Departed\d\d:\d\dz$/);
  });

  it("draws contrails behind the aircraft only while airborne", async () => {
    const mine = assigned(outbound);
    Object.assign(mine.assignments[0], { aircraft_icao: "A359", livery_name: "Qatar Airways" });
    mockBackend({
      mine,
      flights: [{ registration: "A7-ANN", destination_icao: "EGLL", is_actively_flying: true }],
    });
    const { unmount } = renderDashboard();
    expect(await screen.findByTestId("contrails")).toBeInTheDocument();
    unmount();

    mockBackend({ mine });
    renderDashboard();
    await screen.findByText("A7-ANN");
    expect(screen.queryByTestId("contrails")).not.toBeInTheDocument();
  });

  it("reports a failed assignment request instead of claiming the pilot is unassigned", async () => {
    const fetchMock = mockBackend({ mine: 500 });
    renderDashboard();

    const retry = await screen.findByRole("button", { name: /retry/i });
    expect(screen.queryByText(/no active airframe assigned/i)).not.toBeInTheDocument();

    const before = fetchMock.mock.calls.length;
    fireEvent.click(retry);
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(before));
  });

  it("offers the PIREP of a completed flight, with nothing to pick", async () => {
    const pilot = { is_you: true, callsign: "QRV123", name: null, flight_time: "05:09", multiplier: "150000", status: "ready" };
    const flight = {
      aircraft_id: "ac-1",
      flight_id: "flt-1",
      registration: "A7-BED",
      departure: "OTHH",
      arrival: "EGLL",
      date: "2026-12-30",
      total_time: "05:09",
    };
    mockBackend({
      pireps: [
        { ...flight, flight_id: "flt-0", registration: "A7-ALZ", pilots: [{ ...pilot, status: "filed" }] },
        { ...flight, pilots: [pilot] },
      ],
    });
    renderDashboard();

    const cards = await screen.findAllByRole("article", { name: /Completed flight/ });
    // The one still to file comes first.
    expect(cards[0]).toHaveAccessibleName(/A7-BED/);
    expect(cards[1]).toHaveTextContent("Filed");

    fireEvent.click(within(cards[0]).getByRole("button", { name: /^PIREP A7-BED/ }));
    const dialog = screen.getByRole("dialog", { name: "PIREP A7-BED" });
    expect(within(dialog).getByRole("button", { name: "File PIREP" })).toBeEnabled();
  });

  const filed = (registration: string) => ({
    aircraft_id: `ac-${registration}`,
    flight_id: `flt-${registration}`,
    registration,
    departure: "OTHH",
    arrival: "EGLL",
    date: "2026-12-30",
    total_time: "05:09",
    pilots: [{ is_you: true, callsign: "QRV123", flight_time: "05:09", multiplier: "150000", status: "filed" }],
  });
  const card = (registration: string) => screen.queryByRole("article", { name: new RegExp(registration) });
  const swipe = (element: Element, x: number, y = 0) => {
    fireEvent.touchStart(element, { touches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.touchMove(element, { touches: [{ clientX: 200 + x, clientY: 100 + y }] });
    fireEvent.touchEnd(element);
  };

  it("hides a completed flight with its X, remembers it, and can undo", async () => {
    mockBackend({ pireps: [filed("A7-BED"), filed("A7-ALZ")] });
    const view = renderDashboard();

    fireEvent.click(await screen.findByRole("button", { name: "Hide A7-BED" }));
    await waitFor(() => expect(card("A7-BED")).not.toBeInTheDocument());
    expect(card("A7-ALZ")).toBeInTheDocument();

    view.unmount();
    renderDashboard();
    await screen.findByRole("article", { name: /A7-ALZ/ });
    expect(card("A7-BED")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide A7-ALZ" }));
    await waitFor(() => expect(card("A7-ALZ")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("article", { name: /A7-ALZ/ })).toBeInTheDocument();
  });

  it("hides a completed flight on a sideways swipe only", async () => {
    mockBackend({ pireps: [filed("A7-BED")] });
    renderDashboard();
    const flight = await screen.findByRole("article", { name: /A7-BED/ });

    swipe(flight, 30);
    swipe(flight, 120, 200);
    expect(card("A7-BED")).toBeInTheDocument();

    fireEvent.touchStart(flight, { touches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.touchMove(flight, { touches: [{ clientX: 40, clientY: 100 }] });
    expect(screen.getByText("Swipe to hide")).toBeInTheDocument();
    fireEvent.touchEnd(flight);
    await waitFor(() => expect(card("A7-BED")).not.toBeInTheDocument());
  });

  const flownAircraft = (registration: string) => screen.queryByRole("region", { name: `Completed flights, ${registration}` });

  it("puts completed flights under their aircraft, which leaves with its last one", async () => {
    mockBackend({ pireps: [filed("A7-BED"), { ...filed("A7-BED"), flight_id: "flt-2" }] });
    renderDashboard();

    const group = await screen.findByRole("region", { name: "Completed flights, A7-BED" });
    expect(within(group).getByRole("heading", { name: "A7-BED" })).toBeInTheDocument();
    const [first] = within(group).getAllByRole("button", { name: "Hide A7-BED" });
    fireEvent.click(first);
    await waitFor(() => expect(within(group).getAllByRole("article")).toHaveLength(1));

    fireEvent.click(within(group).getByRole("button", { name: "Hide A7-BED" }));
    await waitFor(() => expect(flownAircraft("A7-BED")).not.toBeInTheDocument());
  });

  it("keeps a booked aircraft when its completed flights are cleared", async () => {
    mockBackend({ mine: assigned(outbound), pireps: [filed("A7-ANN")] });
    renderDashboard();

    fireEvent.click(await screen.findByRole("button", { name: "Hide A7-ANN" }));
    await waitFor(() => expect(card("A7-ANN")).not.toBeInTheDocument());
    expect(screen.getByRole("group", { name: "Leg 1" })).toBeInTheDocument();
    expect(flownAircraft("A7-ANN")).not.toBeInTheDocument();
  });

  it("sends the session token with its requests", async () => {
    const fetchMock = mockBackend();
    renderDashboard();

    await screen.findByText(/our oryx is heartbroken/i);
    const request = fetchMock.mock.calls[0][0] as Request;
    expect(request.headers.get("Authorization")).toBe("Bearer test-token");
  });
});
