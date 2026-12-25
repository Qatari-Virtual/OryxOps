import { configureStore } from "@reduxjs/toolkit";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { oryxOpsApi } from "../../store/api/oryxOpsApi";
import authReducer from "../../store/slices/authSlice";
import Dashboard from "../Dashboard";

const PILOT = { id: 7, callsign: "QRV123", name: "Test Pilot", grade: 4 };

const AIRFRAME = {
  id: 1,
  registration: "A7-APC",
  aircraft_type_name: "Airbus A350-900",
  if_aircraft_id: "if-ac-1",
  home_base: "OTHH",
  current_pilot_id: PILOT.id,
};

function bookingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 501,
    schedule_id: 101,
    departure_pilot_id: PILOT.id,
    arrival_pilot_id: PILOT.id,
    booked_at: "2027-01-15 06:00:00",
    status: "booked",
    flight_number: "QR1",
    flight_departure: "OTHH",
    flight_arrival: "EGLL",
    flight_scheduled_dep: "2027-01-15 08:00:00",
    scheduled_duration_minutes: 420,
    aircraft_registration: "A7-APC",
    aircraft_icao: "A359",
    ...overrides,
  };
}

const LEG_1 = bookingRow();
const LEG_2 = bookingRow({
  id: 502,
  schedule_id: 102,
  flight_number: "QR2",
  flight_departure: "EGLL",
  flight_arrival: "OTHH",
  flight_scheduled_dep: "2027-01-15 16:00:00",
  scheduled_duration_minutes: 360,
});

function guardAlert(overrides: Record<string, unknown> = {}) {
  return {
    alert_id: "tod:101",
    alert_type: "stopped_at_tod",
    aircraft_id: "if-ac-1",
    registration: "A7-APC",
    pilot_id: PILOT.id,
    pilot_callsign: PILOT.callsign,
    status: "StoppedAlert",
    escalates_at: null,
    seconds_remaining: 720,
    last_reminded_at: null,
    ...overrides,
  };
}

interface Backend {
  bookings: unknown[] | number;
  completed: unknown[];
  aircraft: unknown[];
  alerts: unknown[] | number;
  available: unknown | number;
  telemetry: unknown | number;
  release: () => unknown;
}

let backend: Backend;
const fetchMock = vi.fn();

/** A number stands for an HTTP error status. */
function reply(data: unknown): Response {
  return typeof data === "number"
    ? new Response(JSON.stringify({ detail: "error" }), { status: data })
    : new Response(JSON.stringify(data), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
}

function route(input: RequestInfo | URL): Response {
  const url = new URL(input instanceof Request ? input.url : String(input));
  switch (url.pathname) {
    case "/api/bookings":
      expect(url.searchParams.get("pilot_id")).toBe(String(PILOT.id));
      return reply(
        Array.isArray(backend.bookings)
          ? [...backend.bookings, ...backend.completed]
          : backend.bookings,
      );
    case "/api/aircraft":
      return reply(backend.aircraft);
    case "/api/v1/guards/alerts":
      return reply(
        Array.isArray(backend.alerts)
          ? { count: backend.alerts.length, alerts: backend.alerts }
          : backend.alerts,
      );
    case "/api/v1/fleet/available":
      return reply(backend.available);
    case "/api/v1/telemetry/live":
      return reply(backend.telemetry);
    case "/api/v1/fleet/A7-APC/release":
      expect((input as Request).method).toBe("POST");
      return reply(backend.release());
    default:
      throw new Error(`Unexpected request: ${url.pathname}`);
  }
}

const minutesFromNow = (minutes: number) =>
  new Date(Date.now() + minutes * 60_000).toISOString();

const releaseCalls = () =>
  fetchMock.mock.calls.filter(([input]) => (input as Request).url.endsWith("/release"));

/** Holds the release button for the given time, then lets go. */
function holdRelease(button: HTMLElement, milliseconds: number) {
  vi.useFakeTimers();
  try {
    fireEvent.pointerDown(button);
    act(() => void vi.advanceTimersByTime(milliseconds));
    fireEvent.pointerUp(button);
    act(() => void vi.advanceTimersByTime(2000));
  } finally {
    vi.useRealTimers();
  }
}

function renderDashboard() {
  const store = configureStore({
    reducer: { auth: authReducer, [oryxOpsApi.reducerPath]: oryxOpsApi.reducer },
    preloadedState: { auth: { user: PILOT, token: "t", loading: false, error: null } },
    middleware: (getDefault) => getDefault().concat(oryxOpsApi.middleware),
  });
  return render(
    <Provider store={store}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </Provider>,
  );
}

describe("Dashboard", () => {
  beforeEach(() => {
    backend = {
      bookings: [],
      completed: [],
      aircraft: [],
      alerts: [],
      available: { count: 12, aircraft: [] },
      telemetry: { active_flights_count: 5, flights: [] },
      release: () => 500,
    };
    fetchMock.mockReset().mockImplementation(async (input) => route(input));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("assignment card", () => {
    it("shows the empty state with a link to the fleet when unassigned", async () => {
      renderDashboard();

      expect(await screen.findByText(/no active airframe assigned/i)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /find available aircraft/i })).toHaveAttribute(
        "href",
        "/fleet",
      );
      expect(screen.getByText("QRV123")).toBeInTheDocument();
      expect(screen.getByText("Captain")).toBeInTheDocument();
      expect(screen.queryByText("A7-APC")).not.toBeInTheDocument();
    });

    it("shows a 1-leg booking with UTC times", async () => {
      backend.bookings = [LEG_1];
      backend.aircraft = [AIRFRAME];
      renderDashboard();

      expect(await screen.findByText("QR1")).toBeInTheDocument();
      expect(screen.getByText("A7-APC")).toBeInTheDocument();
      expect(screen.getByText("Airbus A350-900")).toBeInTheDocument();
      expect(screen.getByText("15 Jan, 08:00 UTC")).toBeInTheDocument();
      expect(screen.getByText("15 Jan, 15:00 UTC")).toBeInTheDocument();
      expect(screen.getByRole("status", { name: "Booked" })).toBeInTheDocument();
      expect(screen.queryByText("Leg 2")).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /find available aircraft/i })).toBeNull();
    });

    it("shows both legs of a 2-leg booking in flying order", async () => {
      backend.bookings = [LEG_2, { ...LEG_1, status: "dispatched" }];
      backend.aircraft = [AIRFRAME];
      renderDashboard();

      const first = await screen.findByRole("group", { name: "Leg 1" });
      const second = screen.getByRole("group", { name: "Leg 2" });
      expect(within(first).getByText("QR1")).toBeInTheDocument();
      expect(within(first).getByRole("status", { name: "Dispatched" })).toBeInTheDocument();
      expect(within(second).getByText("QR2")).toBeInTheDocument();
      expect(within(second).getByRole("status", { name: "Booked" })).toBeInTheDocument();
      expect(within(second).getByText("15 Jan, 22:00 UTC")).toBeInTheDocument();
    });

    it("shows a leg as airborne once it has taken off", async () => {
      backend.bookings = [{ ...LEG_1, actual_departure: "2027-01-15 08:12:00" }];
      renderDashboard();
      expect(await screen.findByRole("status", { name: "Airborne" })).toBeInTheDocument();
    });

    it("does not guess an arrival time when the duration is unknown", async () => {
      backend.bookings = [{ ...LEG_1, scheduled_duration_minutes: null }];
      renderDashboard();
      const leg = await screen.findByRole("group", { name: "Leg 1" });
      expect(within(leg).getByText("—")).toBeInTheDocument();
    });

    it("does not merge separate bookings, and shows the earliest departure", async () => {
      backend.bookings = [{ ...LEG_2, booked_at: "2027-01-14 06:00:00" }, LEG_1];
      renderDashboard();

      expect(await screen.findByText("QR1")).toBeInTheDocument();
      expect(screen.queryByText("QR2")).not.toBeInTheDocument();
      // Not in the fleet list: falls back to the type code of the booking.
      expect(screen.getByText("A359")).toBeInTheDocument();
    });

    it("ignores no-show bookings", async () => {
      backend.bookings = [{ ...LEG_1, status: "no_show" }];
      renderDashboard();
      expect(await screen.findByText(/no active airframe assigned/i)).toBeInTheDocument();
    });

    it("offers route booking when an aircraft is claimed without a booking", async () => {
      backend.aircraft = [{ ...AIRFRAME, id: 2, registration: "A7-ZZZ", current_pilot_id: 99 }, AIRFRAME];
      renderDashboard();

      expect(await screen.findByText("A7-APC")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /book route/i })).toHaveAttribute(
        "href",
        "/bookings",
      );
      expect(screen.queryByText("A7-ZZZ")).not.toBeInTheDocument();
    });

    it("shows an error with a retry instead of the empty state when bookings fail", async () => {
      backend.bookings = 500;
      renderDashboard();

      const retry = await screen.findByRole("button", { name: /try again/i });
      expect(screen.queryByText(/no active airframe assigned/i)).not.toBeInTheDocument();

      backend.bookings = [LEG_1];
      fireEvent.click(retry);
      expect(await screen.findByText("QR1")).toBeInTheDocument();
    });

    it("has no preview-only buttons", async () => {
      backend.bookings = [LEG_1];
      renderDashboard();
      await screen.findByText("QR1");
      expect(screen.queryByRole("button", { name: /confirm assignment/i })).toBeNull();
      // One hold-to-release button, and no separate dialog button.
      expect(screen.getAllByRole("button", { name: /release airframe/i })).toHaveLength(1);
    });
  });

  describe("takeoff countdown", () => {
    it("shows the time left for a 2-leg booking", async () => {
      backend.bookings = [{ ...LEG_1, takeoff_deadline_at: minutesFromNow(102) }, LEG_2];
      renderDashboard();
      expect(await screen.findByRole("timer")).toHaveTextContent(
        "Takeoff required within 01h 42m",
      );
    });

    it("is hidden for a 1-leg booking", async () => {
      backend.bookings = [{ ...LEG_1, takeoff_deadline_at: minutesFromNow(102) }];
      renderDashboard();
      await screen.findByText("QR1");
      expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    });

    it("is hidden once the first leg has taken off", async () => {
      backend.bookings = [
        { ...LEG_1, status: "dispatched", takeoff_deadline_at: minutesFromNow(102) },
        LEG_2,
      ];
      renderDashboard();
      await screen.findByText("QR1");
      expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    });
  });

  describe("self-release", () => {
    beforeEach(() => {
      backend.bookings = [LEG_1, LEG_2];
      backend.aircraft = [AIRFRAME];
      backend.release = () => {
        backend.bookings = [];
        backend.aircraft = [{ ...AIRFRAME, current_pilot_id: null }];
        backend.available = { count: 13, aircraft: [] };
        return { aircraft_id: "if-ac-1", registration: "A7-APC", status: "AVAILABLE" };
      };
    });

    const findButton = () =>
      screen.findByRole("button", { name: /hold to release airframe/i });

    it("does nothing when let go before 1.5 seconds", async () => {
      renderDashboard();
      holdRelease(await findButton(), 1499);
      expect(releaseCalls()).toHaveLength(0);
      expect(screen.getByText("QR1")).toBeInTheDocument();
    });

    it("releases after the full hold and refreshes bookings and fleet", async () => {
      renderDashboard();
      await screen.findByText("12");
      holdRelease(await findButton(), 1500);

      expect(await screen.findByText(/no active airframe assigned/i)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /find available aircraft/i })).toBeInTheDocument();
      expect(releaseCalls()).toHaveLength(1);
      // Only a refetch can bring in the new count.
      expect(await screen.findByText("13")).toBeInTheDocument();
      const bookingRequests = fetchMock.mock.calls.filter(([input]) =>
        (input as Request).url.includes("/bookings"),
      );
      expect(bookingRequests).toHaveLength(2);
    });

    it("releases an aircraft that was claimed without a booking", async () => {
      backend.bookings = [];
      renderDashboard();
      holdRelease(await findButton(), 1500);
      expect(await screen.findByText(/no active airframe assigned/i)).toBeInTheDocument();
    });

    it("keeps the assignment and explains a failed release", async () => {
      backend.release = () => 502;
      renderDashboard();
      holdRelease(await findButton(), 1500);

      expect(await screen.findByRole("alert")).toHaveTextContent(/could not be released/i);
      expect(screen.getByText("QR1")).toBeInTheDocument();
      await waitFor(async () => expect(await findButton()).toBeEnabled());
    });

    it("shows the empty state when the backend only cleared a stale claim", async () => {
      const release = backend.release;
      backend.release = () => {
        release();
        return 404;
      };
      renderDashboard();
      holdRelease(await findButton(), 1500);
      expect(await screen.findByText(/no active airframe assigned/i)).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  describe("guard banner", () => {
    beforeEach(() => {
      backend.bookings = [LEG_1, LEG_2];
      backend.aircraft = [AIRFRAME];
    });

    it("shows a stopped-at-TOD alert for the pilot's aircraft", async () => {
      backend.alerts = [guardAlert({ registration: "A7APC" })];
      renderDashboard();

      const banner = await screen.findByRole("alert");
      expect(within(banner).getByText("STOPPED")).toBeInTheDocument();
      expect(within(banner).getByTestId("escalation-countdown")).toHaveTextContent("12:00");
      expect(within(banner).queryByRole("button")).toBeNull();
    });

    it("shows the takeoff deadline with hours", async () => {
      backend.alerts = [
        guardAlert({
          alert_id: "takeoff:101",
          alert_type: "takeoff_deadline_expired",
          seconds_remaining: 5400,
        }),
      ];
      renderDashboard();

      const banner = await screen.findByRole("alert");
      expect(within(banner).getByText("TAKEOFF DEADLINE")).toBeInTheDocument();
      expect(within(banner).getByTestId("escalation-countdown")).toHaveTextContent("01:30:00");
      expect(within(banner).queryByText(/airborne-stopped/i)).toBeNull();
    });

    it("hides the takeoff deadline once a leg is dispatched", async () => {
      backend.bookings = [{ ...LEG_1, status: "dispatched" }, LEG_2];
      backend.alerts = [guardAlert({ alert_type: "takeoff_deadline_expired" })];
      renderDashboard();
      await screen.findByText("QR1");
      await waitFor(() => expect(screen.getByText("5")).toBeInTheDocument());
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it.each([
      ["another aircraft", { registration: "A7-XYZ" }],
      ["another pilot", { pilot_id: 99 }],
      ["an idle aircraft", { alert_type: "idle_parked" }],
    ])("ignores alerts for %s", async (_name, overrides) => {
      backend.alerts = [guardAlert(overrides)];
      renderDashboard();
      await screen.findByText("QR1");
      await waitFor(() => expect(screen.getByText("5")).toBeInTheDocument());
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("keeps working when the guard endpoint is not available", async () => {
      backend.alerts = 404;
      renderDashboard();
      expect(await screen.findByText("QR1")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  describe("summary", () => {
    it("shows pilot hours, active flights and available aircraft", async () => {
      backend.completed = [
        bookingRow({ status: "completed", flight_time_minutes: 420 }),
        bookingRow({ id: 2, status: "completed", flight_time_minutes: 90 }),
      ];
      renderDashboard();

      const summary = screen.getByRole("region", { name: /summary/i });
      expect(await within(summary).findByText("8.5")).toBeInTheDocument();
      expect(await within(summary).findByText("5")).toBeInTheDocument();
      expect(await within(summary).findByText("12")).toBeInTheDocument();
      expect(await screen.findByText("8.5 hours")).toBeInTheDocument();
    });

    it("shows a dash for data that could not be loaded", async () => {
      backend.available = 502;
      backend.telemetry = 504;
      renderDashboard();

      const summary = screen.getByRole("region", { name: /summary/i });
      await waitFor(() => expect(within(summary).getAllByText("—")).toHaveLength(2));
      expect(screen.getByText(/no active airframe assigned/i)).toBeInTheDocument();
    });
  });
});
