import { configureStore } from "@reduxjs/toolkit";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import Dashboard from "../Dashboard";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import authReducer from "@/store/slices/authSlice";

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
    assignment: { aircraft_id: "if-a7-ann", registration: "A7-ANN", legs },
  };
}

const unassigned = { linked: true, assignment: null };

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
}

function mockBackend({ mine = unassigned, alerts = [], flights = [] }: Backend = {}) {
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
    if (url.pathname === "/api/v1/guards/alerts") {
      return respond({ count: alerts.length, alerts });
    }
    if (url.pathname === "/api/v1/telemetry/live") {
      return respond({ active_flights_count: 7, flights });
    }
    if (url.pathname === "/api/v1/fleet/available") {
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
  });

  it("shows an empty state with a CTA to the fleet when unassigned", async () => {
    mockBackend();
    renderDashboard();

    expect(await screen.findByText(/no active airframe assigned/i)).toBeInTheDocument();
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
    // The card's mock-only actions must not appear on live data.
    expect(screen.queryByRole("button", { name: /confirm assignment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /release airframe/i })).not.toBeInTheDocument();
  });

  it("shows airframe facts, cities, flags, duration and Oryxie's links", async () => {
    mockBackend({
      mine: {
        linked: true,
        assignment: {
          registration: "A7-AJH",
          aircraft_icao: "A21N",
          aircraft_name: "Airbus A321 NEO",
          livery_name: "Generic",
          legs: [detailed],
        },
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
    expect(screen.getByTitle("Austria").closest("svg")).toHaveClass("rounded-l-xl", "md:rounded-bl-none");
    // No aircraft name or livery text; only the registration and the photo.
    expect(screen.queryByText(/Airbus A321/)).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Airbus A321 NEO" })).toHaveClass("animate-fly-in");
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
        assignment: {
          registration: "A7-AAA",
          aircraft_icao: icao,
          aircraft_name: "Test aircraft",
          livery_name: livery,
          legs: [outbound],
        },
      },
    });
    renderDashboard();

    expect(await screen.findByRole("img", { name: "Test aircraft" })).toHaveAttribute(
      "src",
      expect.stringMatching(new RegExp(`/${picture}\\.webp`)),
    );
  });

  it("renders both legs of a 2-leg assignment", async () => {
    mockBackend({ mine: assigned(outbound, inbound) });
    renderDashboard();

    const leg1 = await screen.findByRole("group", { name: "Leg 1" });
    const leg2 = screen.getByRole("group", { name: "Leg 2" });
    expect(within(leg1).getByText("QTR001")).toBeInTheDocument();
    expect(within(leg2).getByText("QTR002")).toBeInTheDocument();
  });

  it("explains when the account is not linked to Infinite Flight", async () => {
    mockBackend({ mine: { linked: false, assignment: null } });
    renderDashboard();

    expect(await screen.findByText(/not linked to infinite flight/i)).toBeInTheDocument();
    expect(screen.queryByText(/no active airframe assigned/i)).not.toBeInTheDocument();
  });

  it("shows the guard banner for an alert on the pilot's assignment, without staff actions", async () => {
    mockBackend({ mine: assigned(outbound), alerts: [guardAlert()] });
    renderDashboard();

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(/A7-ANN/);
    expect(banner).toHaveTextContent(/is stopped in flight/i);
    expect(screen.getByTestId("escalation-countdown")).toHaveTextContent("12:00");
    expect(screen.queryByRole("button", { name: /force release/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /reminder/i })).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Stopped" })).toBeInTheDocument();
  });

  it("describes a takeoff deadline alert", async () => {
    mockBackend({
      mine: assigned(outbound, inbound),
      alerts: [
        guardAlert({
          alert_id: "takeoff:101",
          alert_type: "takeoff_deadline_expired",
          status: "TakeoffDeadline",
          seconds_remaining: 0,
        }),
      ],
    });
    renderDashboard();

    expect(await screen.findByRole("alert")).toHaveTextContent(/did not take off in time/i);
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
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows no summary cards and reads neither the fleet list nor OryxOps bookings", async () => {
    const fetchMock = mockBackend({ mine: assigned(outbound) });
    renderDashboard();

    await screen.findByText("A7-ANN");
    expect(screen.queryByText(/active va flights|available fleet|total flight time/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Book more flights" })).toHaveAttribute("href", "/fleet");
    const paths = fetchMock.mock.calls.map(([input]) => new URL((input as Request).url).pathname);
    expect(paths).not.toContain("/api/v1/fleet/available");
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

  it("sends the session token with its requests", async () => {
    const fetchMock = mockBackend();
    renderDashboard();

    await screen.findByText(/no active airframe assigned/i);
    const request = fetchMock.mock.calls[0][0] as Request;
    expect(request.headers.get("Authorization")).toBe("Bearer test-token");
  });
});
