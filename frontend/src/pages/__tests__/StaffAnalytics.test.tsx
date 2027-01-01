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
        items: [{ departure: "OTHH", arrival: "EGLL", flights: 5, from: [51.6, 25.3], to: [-0.5, 51.5] }],
        total: 1,
        complete: true,
        expires_at: null,
      },
    });
    renderPage(<RouteMapPage />);
    const row = await screen.findByRole("button", { name: /OTHH-EGLL/ });
    // The key says what the line colours stand for.
    expect(screen.getByRole("group", { name: "Line colour" })).toHaveTextContent(/^Fewer\d+ flights?$/);
    fireEvent.click(row);
    expect(screen.getByRole("link", { name: "Schedule this route" })).toHaveAttribute(
      "href",
      "/staff/planner?dep=OTHH&to=EGLL",
    );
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
    expect(await screen.findByText("QRV902 Pilot Two")).toBeInTheDocument();
    expect(screen.getByText("Newly active")).toBeInTheDocument();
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

describe("Heatmap", () => {
  it("reads a cell out when it gets focus", () => {
    render(<Heatmap label="h" columns={["Mon"]} rows={[{ label: "OTHH", cells: [{ value: 2, description: "OTHH, Mon: 2" }] }]} />);
    fireEvent.focus(screen.getByRole("button", { name: "OTHH, Mon: 2" }));
    expect(screen.getByText("OTHH, Mon: 2")).toBeInTheDocument();
  });
});
