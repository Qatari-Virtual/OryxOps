import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Heatmap } from "@/components/charts/Heatmap";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import AircraftAnalytics from "../staff/AircraftAnalytics";
import PilotAnalytics from "../staff/PilotAnalytics";
import RouteMapPage from "../staff/RouteMapPage";
import RouteAnalytics from "../staff/RouteAnalytics";

const envelope = (items: unknown[], extra: object = {}) => ({
  source: "pireps",
  source_label: "Accepted PIREPs",
  data_starts_on: "2019-05-01",
  complete: true,
  fetched_at: null,
  total: items.length,
  period: { start: "2026-12-01", end: "2026-12-30" },
  items,
  ...extra,
});

// jsdom cannot draw a map.
vi.mock("@/components/staff/RouteMap", () => ({
  RouteMap: () => null,
  FREQUENCY_COLORS: ["--state-available", "--state-waiting", "--state-flying"],
}));

function mockBackend(answers: Record<string, unknown>) {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      urls.push(request.url);
      const path = new URL(request.url).pathname.replace("/api/v1/staff/stats/", "");
      const body = answers[path];
      return new Response(JSON.stringify(body ?? envelope([])), {
        status: body === 503 ? 503 : 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  return urls;
}

function renderPage(page: React.ReactNode) {
  const store = configureStore({
    reducer: { [oryxOpsApi.reducerPath]: oryxOpsApi.reducer },
    middleware: (getDefault) => getDefault().concat(oryxOpsApi.middleware),
  });
  render(
    <Provider store={store}>
      <MemoryRouter>{page}</MemoryRouter>
    </Provider>,
  );
}

beforeAll(() => {
  // Recharts needs it and jsdom has none.
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => vi.unstubAllGlobals());

describe("Route Map", () => {
  it("lists the routes and opens one with a planner link", async () => {
    mockBackend({
      "routes/map": {
        items: [{ departure: "OTHH", arrival: "EGLL", flights: 5, return_flights: 2, from: [51.6, 25.3], to: [-0.5, 51.5] }],
        total: 1,
        complete: true,
        expires_at: null,
      },
    });
    renderPage(<RouteMapPage />);
    const row = await screen.findByRole("button", { name: /OTHH\s*and\s*EGLL/ });
    // The key says what the line colours stand for.
    expect(screen.getByRole("group", { name: "Line colour" })).toHaveTextContent(/^Fewer\d+ flights?$/);
    fireEvent.click(row);
    expect(screen.getByRole("link", { name: "Schedule this route" })).toHaveAttribute(
      "href",
      "/staff/planner?dep=OTHH&to=EGLL",
    );
    expect(screen.getByRole("link", { name: "Schedule return leg" })).toHaveAttribute(
      "href",
      "/staff/planner?dep=EGLL&to=OTHH",
    );
    expect(screen.getByText("3 to EGLL, 2 to OTHH")).toBeInTheDocument();
  });

  it("asks the flight log only once a departure time is picked", async () => {
    const urls = mockBackend({ "routes/map": { items: [], total: 0, complete: true, expires_at: null } });
    renderPage(<RouteMapPage />);
    expect(await screen.findByText(/Pick a time to use the flight log/)).toBeInTheDocument();
    const asked = urls.filter((url) => url.includes("routes/map"));
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.some((url) => url.includes("if_flight_log"))).toBe(false);
  });
});

describe("Route Analytics", () => {
  it("ranks routes and links each one to the planner", async () => {
    mockBackend({
      "routes/ranking": envelope([
        { departure: "OTHH", arrival: "EGLL", flights: 5, return_flights: 2, credited_hours: 30, pilots: 3, prev_flights: 2 },
      ]),
      "routes/airport-weekday": { items: [] },
    });
    renderPage(<RouteAnalytics />);
    expect(await screen.findByText("3 to EGLL, 2 to OTHH")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Schedule this route" })).toHaveAttribute(
      "href",
      "/staff/planner?dep=OTHH&to=EGLL",
    );
  });
});

describe("Pilot Activity", () => {
  it("shows callsign, name and who is newly active", async () => {
    mockBackend({
      "pilots/leaderboard": envelope([
        { pilot_id: 2, callsign: "QRV902", name: "Pilot Two", flights: 4, credited_hours: 9, routes: 2,
          aircraft_types: 1, prev_flights: 0, newly_active: true },
      ]),
      "pilots/inactive": { items: [] },
    });
    renderPage(<PilotAnalytics />);
    const board = await screen.findByRole("region", { name: "Leaderboard" });
    expect(await within(board).findByText("QRV902 Pilot Two")).toBeInTheDocument();
    expect(within(board).getByText("Newly active")).toBeInTheDocument();
  });

  it("says who to reward and who to encourage", async () => {
    const pilot = (pilot_id: number, name: string, flights: number, prev_flights: number) => ({
      pilot_id, callsign: `QRV${pilot_id}`, name, flights, credited_hours: flights * 2, routes: 1,
      aircraft_types: 1, prev_flights, newly_active: prev_flights === 0,
    });
    mockBackend({
      "pilots/leaderboard": envelope([pilot(1, "Climber", 9, 3), pilot(2, "Fader", 2, 8), pilot(3, "Steady", 5, 5)], {
        complete: false,
      }),
      "pilots/inactive": { items: [] },
    });
    renderPage(<PilotAnalytics />);
    const reward = await screen.findByRole("region", { name: "To reward" });
    expect(await within(reward).findByText(/QRV1 Climber \(\+6 flights\)/)).toBeInTheDocument();
    const encourage = screen.getByRole("region", { name: "To encourage" });
    expect(within(encourage).getByText("QRV2 Fader")).toBeInTheDocument();
    expect(within(encourage).queryByText(/Steady|Climber/)).toBeNull();
    expect(screen.getByText(/pending PIREPs/)).toBeInTheDocument();
  });
});

describe("Aircraft Utilisation", () => {
  const plane = (registration: string, extra: object) => ({
    registration, aircraft_type_name: "Airbus A359", flights: 1, block_hours: 2, pilots: 1, days_idle: 3, ...extra,
  });

  it("asks the flight log, lists idle aircraft and leaves unknown figures blank", async () => {
    const urls = mockBackend({
      "aircraft/utilisation": envelope(
        [plane("A7-BUSY", {}), plane("A7-LOST", { flights: null, block_hours: null, pilots: null, days_idle: null })],
        { source: "if_flight_log", missing_aircraft: [{ registration: "A7-LOST", reason: "rate_limited" }] },
      ),
      "aircraft/by-day": envelope([
        { registration: "A7-BUSY", days: [{ date: "2026-12-01", flights: 1, block_hours: 2 }] },
        { registration: "A7-LOST", days: null },
      ]),
      "weekday-hours": envelope([]),
    });
    renderPage(<AircraftAnalytics />);
    const lost = await screen.findByRole("listitem", { name: "A7-LOST" });
    expect(within(lost).queryByText(/flights$|idle/)).toBeNull();
    expect(screen.getByText(/Still missing: A7-LOST/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "A7-LOST, 2026-12-01: not known" })).toBeInTheDocument();
    expect(urls.some((url) => url.includes("source=if_flight_log"))).toBe(true);
  });

  it("keeps a type's totals blank when nothing is known", async () => {
    mockBackend({
      "aircraft/utilisation": envelope([plane("A7-LOST", { flights: null, block_hours: null })], {
        source: "if_flight_log",
      }),
      "aircraft/by-day": envelope([]),
      "weekday-hours": envelope([]),
    });
    renderPage(<AircraftAnalytics />);
    const type = await screen.findByRole("listitem", { name: "Airbus A359" });
    expect(within(type).queryByText(/flights|\bh$/)).toBeNull();
  });

  it("points to PIREPs when the flight log cannot be read", async () => {
    mockBackend({ "aircraft/utilisation": 503 });
    renderPage(<AircraftAnalytics />);
    expect(await screen.findByRole("button", { name: "Use PIREPs" })).toBeInTheDocument();
  });
});

describe("Fleet usage", () => {
  const day = (registration: string, hours: number) => ({
    registration, aircraft_type_id: 1, aircraft_type_name: "Airbus A359",
    days: [{ date: "2026-12-01", flights: hours ? 1 : 0, block_hours: hours }],
  });
  const answers = {
    "aircraft/utilisation": envelope([], { source: "if_flight_log" }),
    "aircraft/by-day": envelope([day("A7-BUSY", 12), day("A7-IDLE", 0)]),
    "weekday-hours": envelope([]),
  };

  it("shows flying against ground time and the aircraft that did not fly", async () => {
    mockBackend(answers);
    renderPage(<AircraftAnalytics />);
    const usage = await screen.findByRole("region", { name: "Flying and on the ground" });
    const row = await within(usage).findByRole("row", { name: /2026-12-01/ });
    expect(row).toHaveTextContent("25%");
    expect(screen.getByRole("region", { name: "Where to improve" })).toHaveTextContent("A7-IDLE");
  });

  it("splits the fleet by its state right now", async () => {
    const aircraft = (registration: string, state: string) => ({
      aircraft_id: registration, registration, state, flights: [], trips: [],
    });
    mockBackend({
      ...answers,
      "/api/v1/fleet/live": {
        aircraft: [aircraft("A7-A", "flying"), aircraft("A7-B", "stopped"), aircraft("A7-C", "ground"), aircraft("A7-D", "ground")],
      },
    });
    renderPage(<AircraftAnalytics />);
    const now = await screen.findByRole("region", { name: "Fleet right now" });
    expect(await within(now).findByRole("listitem", { name: "Parked: 2 aircraft, 50%" })).toBeInTheDocument();
    expect(within(now).getByRole("listitem", { name: "Stopped: 1 aircraft, 25%" })).toBeInTheDocument();
  });
});

describe("Heatmap", () => {
  it("reads a cell out when it gets focus", () => {
    render(<Heatmap label="h" columns={["Mon"]} rows={[{ label: "OTHH", cells: [{ value: 2, description: "OTHH, Mon: 2" }] }]} />);
    fireEvent.focus(screen.getByRole("button", { name: "OTHH, Mon: 2" }));
    expect(screen.getByText("OTHH, Mon: 2")).toBeInTheDocument();
  });
});
