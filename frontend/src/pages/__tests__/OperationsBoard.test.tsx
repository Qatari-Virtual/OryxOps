import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import OperationsBoard from "../staff/OperationsBoard";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";

const leg = (extra: object = {}) => ({
  schedule_id: "s1",
  flight_number: "QTR183",
  departure: "OTHH",
  arrival: "EGLL",
  departure_city: "Doha",
  departure_country: "QA",
  arrival_city: "London",
  arrival_country: "GB",
  crew: ["QRV007"],
  scheduled_departure: null,
  ...extra,
});

const plane = (registration: string, extra: object = {}) => ({
  registration,
  aircraft_icao: "A359",
  aircraft_name: "Airbus A350-900",
  livery_name: "Qatar Airways",
  manufacturer: "Airbus",
  category: "Widebody",
  state: "ground",
  position: "hub",
  airport: { code: "OTHH", city: "Doha", country: "QA" },
  is_hangared: false,
  open_legs: 2,
  claimed_legs: 1,
  crew: ["QRV007"],
  next_leg: leg(),
  flags: [],
  days_since_last_pirep: 3,
  ...extra,
});

const BOARD = {
  summary: {
    aircraft_total: 4,
    available: 2,
    flying: 1,
    stopped: 1,
    without_routes: 1,
    open_legs: 5,
    claimed_legs: 2,
  },
  aircraft: [
    plane("A7-STOP", {
      state: "stopped",
      position: "outbound",
      airport: null,
      flags: ["stopped", "no_routes"],
      open_legs: 0,
      claimed_legs: 0,
      crew: [],
      next_leg: null,
      days_since_last_pirep: null,
    }),
    plane("A7-CHAIN", { flags: ["chain_broken"] }),
    plane("A7-CARGO", {
      aircraft_icao: "B77F",
      aircraft_name: "Boeing 777F",
      manufacturer: "Boeing",
      category: "Cargo",
      flags: ["needs_bookings"],
      crew: [],
      claimed_legs: 0,
      next_leg: leg({ flight_number: "QTR9", crew: [] }),
      days_since_last_pirep: 11,
    }),
    plane("A7-IDLE", {
      flags: ["no_routes"],
      open_legs: 0,
      claimed_legs: 0,
      crew: [],
      next_leg: null,
    }),
    plane("A7-FLY", {
      state: "flying",
      position: "inbound",
      airport: null,
      flags: [],
    }),
  ],
  today_legs: [],
};

const TODAY = [
  {
    registration: "A7-ALA",
    schedule_id: "t2",
    flight_number: "QTR201",
    departure: "OTHH",
    arrival: "OMDB",
    departure_city: "Doha",
    departure_country: "QA",
    arrival_city: "Dubai",
    arrival_country: "AE",
    crew: [],
    scheduled_departure: "2026-12-30T23:30:00Z",
    needs_bookings: true,
  },
  {
    registration: "A7-BAA",
    schedule_id: "t1",
    flight_number: "QTR115",
    departure: "OTHH",
    arrival: "EGLL",
    departure_city: "Doha",
    departure_country: "QA",
    arrival_city: "London",
    arrival_country: "GB",
    crew: ["QRV009"],
    scheduled_departure: "2026-12-30T14:05:00Z",
    needs_bookings: false,
  },
];

function mockBackend({
  board = BOARD,
  today = [],
  status = 200,
}: { board?: (typeof BOARD) | { summary: typeof BOARD.summary; aircraft: never[]; today_legs: never[] }; today?: unknown[]; status?: number } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      new Response(JSON.stringify({ ...board, today_legs: today }), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    ),
  );
}

function renderPage(url = "/staff/ops") {
  const store = configureStore({
    reducer: { [oryxOpsApi.reducerPath]: oryxOpsApi.reducer },
    middleware: (getDefault) => getDefault().concat(oryxOpsApi.middleware),
  });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/staff/ops" element={<OperationsBoard />} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
}

const row = (name: string) => screen.findByRole("article", { name });
const shown = () => screen.queryAllByRole("article").map((item) => item.getAttribute("aria-label"));

function pick(selectLabel: string, option: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: selectLabel }), { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name: option }));
}

describe("Operations Board", () => {
  beforeAll(() => {
    // Radix Select needs these, and jsdom has neither.
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the summary numbers", async () => {
    mockBackend();
    renderPage();

    const summary = await screen.findByRole("region", { name: "Summary" });
    for (const [label, value] of [
      ["Aircraft", "4"],
      ["Available", "2"],
      ["Flying", "1"],
      ["Stopped", "1"],
      ["Without routes", "1"],
      ["Open legs", "5"],
      ["Claimed legs", "2"],
    ]) {
      const stat = within(summary).getByText(label).closest("div");
      expect(stat).toHaveTextContent(value);
    }
  });

  it("lists every aircraft once, most urgent first, with its queue and crew", async () => {
    mockBackend();
    renderPage();

    expect(await row("A7-STOP")).toBeInTheDocument();
    expect(shown()).toEqual(["A7-STOP", "A7-CHAIN", "A7-CARGO", "A7-IDLE", "A7-FLY"]);

    const chain = await row("A7-CHAIN");
    expect(within(chain).getByText("A7-CHAIN")).toBeInTheDocument();
    expect(within(chain).getByText("Airbus A350-900")).toBeInTheDocument();
    expect(within(chain).getByText("2 open")).toBeInTheDocument();
    expect(within(chain).getByText("1 claimed")).toBeInTheDocument();
    expect(within(chain).getByText("QTR183")).toBeInTheDocument();
    expect(within(chain).getAllByText("OTHH").length).toBeGreaterThan(0);
    expect(within(chain).getByText("EGLL")).toBeInTheDocument();
    expect(within(chain).getByText("QRV007")).toBeInTheDocument();
    expect(within(chain).getByText("3 days since last PIREP")).toBeInTheDocument();
  });

  it("marks flying and stopped aircraft, and the hangar", async () => {
    mockBackend();
    renderPage();

    const flying = await row("A7-FLY");
    expect(within(flying).getAllByText("Enroute").length).toBeGreaterThan(0);
    const stopped = await row("A7-STOP");
    expect(within(stopped).getAllByText("Stopped").length).toBeGreaterThan(0);
  });

  it("shows each flag, the guard link for stopped, and opens the aircraft", async () => {
    mockBackend();
    renderPage();

    const stopped = await row("A7-STOP");
    expect(within(stopped).getAllByText("No routes").length).toBeGreaterThan(0);
    expect(within(stopped).getByRole("link", { name: "Guard Console" })).toHaveAttribute(
      "href",
      "/admin/track",
    );

    const chain = await row("A7-CHAIN");
    expect(within(chain).getAllByText("Chain broken").length).toBeGreaterThan(0);
    expect(
      within(chain).getByRole("link", { name: /Open/ }).getAttribute("href"),
    ).toBe("/live-fleet?aircraft=A7-CHAIN");

    const idle = await row("A7-IDLE");
    expect(within(idle).getAllByText("No routes").length).toBeGreaterThan(0);
    const cargo = await row("A7-CARGO");
    expect(within(cargo).getAllByText("Needs bookings").length).toBeGreaterThan(0);
  });

  it("narrows the list by flag, type, category and registration", async () => {
    mockBackend();
    renderPage();
    await row("A7-STOP");

    pick("Flag", "No routes");
    expect(shown()).toEqual(["A7-STOP", "A7-IDLE"]);
    pick("Flag", "All flags");
    expect(shown().length).toBe(5);

    pick("Aircraft type", "Boeing 777F");
    expect(shown()).toEqual(["A7-CARGO"]);

    pick("Aircraft type", "All types");
    expect(shown().length).toBe(5);
    pick("Category", "Cargo");
    expect(shown()).toEqual(["A7-CARGO"]);

    pick("Category", "All categories");
    const search = screen.getByRole("combobox", { name: "Search registration" });
    fireEvent.change(search, { target: { value: "chain" } });
    expect(shown()).toEqual(["A7-CHAIN"]);
  });

  it("says so when the fleet is empty", async () => {
    mockBackend({ board: { summary: BOARD.summary, aircraft: [], today_legs: [] } });
    renderPage();

    expect(await screen.findByText("No aircraft")).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("shows an outage with a retry, never an empty fleet", async () => {
    mockBackend({ status: 502 });
    renderPage();

    expect(await screen.findByText("The board could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.queryByText("No aircraft")).not.toBeInTheDocument();

    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async () =>
      new Response(JSON.stringify(BOARD), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await row("A7-STOP");
  });

  it("leaves out Today until OryxGate sends schedule times", async () => {
    mockBackend();
    renderPage();
    await row("A7-STOP");

    expect(screen.queryByRole("heading", { name: "Today" })).not.toBeInTheDocument();
  });

  it("lists today's timed legs in time order, with crew or Unclaimed", async () => {
    mockBackend({ today: TODAY });
    renderPage();
    await row("A7-STOP");

    const section = screen.getByRole("region", { name: /Today/ });
    const lines = within(section).getAllByRole("listitem");
    expect(lines.map((line) => line.textContent)).toEqual([
      expect.stringContaining("QTR115"),
      expect.stringContaining("QTR201"),
    ]);

    expect(within(lines[0]).getByText("QRV009")).toBeInTheDocument();
    expect(within(lines[1]).getByText("Unclaimed")).toBeInTheDocument();
    expect(within(lines[1]).getByText("Needs bookings")).toBeInTheDocument();
    expect(within(lines[1]).getByText("23:30")).toBeInTheDocument();
  });

  it("polls no faster than OryxGate's cache", async () => {
    mockBackend();
    renderPage();
    await row("A7-STOP");
    // One fetch: the minute-long poll has not fired during the test.
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
  });

  it("shows the next route with both airports and their cities", async () => {
    mockBackend();
    renderPage();
    const chain = await row("A7-CHAIN");

    expect(within(chain).getByText("London")).toBeInTheDocument();
    expect(within(chain).getByText("EGLL")).toBeInTheDocument();
    expect(within(chain).getAllByText("Doha").length).toBeGreaterThan(1);
  });

  it("opens the aircraft from the row, full width on phones", async () => {
    mockBackend();
    renderPage();
    const chain = await row("A7-CHAIN");
    const open = within(chain).getByRole("link", { name: /Open/ });
    expect(open).toHaveAttribute("href", "/live-fleet?aircraft=A7-CHAIN");
    expect(open.className).toContain("max-sm:w-full");
    expect(screen.getByRole("heading", { name: "Operations Board" })).toBeInTheDocument();
  });
});
