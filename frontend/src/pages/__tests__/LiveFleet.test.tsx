import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import LiveFleet from "../LiveFleet";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";

const NOW = new Date("2026-12-26T12:00:00Z");
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

const DOHA = { code: "OTHH", city: "Doha", country: "QA" };

const flight = (number: string, from: string[], to: string[], extra: object = {}) => ({
  schedule_id: number,
  flight_number: number,
  departure: from[0],
  departure_city: from[1],
  arrival: to[0],
  arrival_city: to[1],
  duration_seconds: 20400,
  current: false,
  pilots: [],
  ...extra,
});
const OTHH = ["OTHH", "Doha"];
const LOWW = ["LOWW", "Vienna"];

const plane = (registration: string, extra: object = {}) => ({
  registration,
  aircraft_icao: "A359",
  aircraft_name: "Airbus A350-900",
  livery_name: "Qatar Airways",
  manufacturer: "Airbus",
  state: "ground",
  position: "hub",
  airport: DOHA,
  trips: [],
  flights: [],
  ...extra,
});

const FLEET = [
  plane("A7-ALA", {
    ground_since: ago(5),
    claimed_since: ago(4),
    takeoff_deadline_at: ago(-2),
    trips: [{ flights_ahead: 0, legs: [flight("QR185", OTHH, LOWW)] }],
    flights: [
      flight("QR183", OTHH, LOWW, { pilots: [{ callsign: "QRV001", name: "Sam", is_you: false }] }),
      flight("QR184", LOWW, OTHH, { pilots: [{ callsign: "QRV002", name: "Ola", is_you: true }] }),
      flight("QR185", OTHH, LOWW),
    ],
  }),
  plane("A7-BAA", {
    aircraft_icao: "B77W",
    aircraft_name: "Boeing 777-300ER",
    manufacturer: "Boeing",
    state: "flying",
    position: "inbound",
    airport: null,
    flights: [
      flight("QR9", LOWW, OTHH, { current: true, progress_percent: 40, pilots: [{ callsign: null, name: "hamza", is_you: false }] }),
    ],
  }),
  plane("A7-AHF", {
    state: "stopped",
    position: "outbound",
    airport: null,
    stopped_since: ago(7),
    flights: [flight("QR7", OTHH, LOWW, { current: true })],
  }),
  plane("A7-ALB", { position: "away", airport: { code: "LOWW", city: "Vienna", country: "AT" }, ground_since: ago(50) }),
  plane("A7-UNK", { aircraft_icao: null, aircraft_name: null, manufacturer: null }),
];
const HANGARED = plane("A7-HGR", { airport: null, position: "unknown", is_hangared: true });

function mockBackend({ fleet = FLEET as unknown[], status = 200 } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      new Response(JSON.stringify({ count: fleet.length, aircraft: fleet }), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    ),
  );
}

function renderPage(url = "/live-fleet") {
  const store = configureStore({
    reducer: { [oryxOpsApi.reducerPath]: oryxOpsApi.reducer },
    middleware: (getDefault) => getDefault().concat(oryxOpsApi.middleware),
  });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/live-fleet" element={<LiveFleet />} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
}

const panel = (registration: string) => screen.findByRole("article", { name: registration });
const shown = () => screen.queryAllByRole("article").map((item) => item.getAttribute("aria-label"));
const open = (item: HTMLElement) => fireEvent.click(within(item).getByRole("button", { expanded: false }));

function pick(filter: string, option: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: filter }), { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name: option }));
}

describe("Live Fleet", () => {
  it("says a hangared aircraft without an airport is in the virtual hangar", async () => {
    mockBackend({ fleet: [HANGARED] });
    renderPage();
    expect(await panel("A7-HGR")).toHaveTextContent("Virtual hangar");
  });

  beforeAll(() => {
    // Radix Select needs these, and jsdom has neither.
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const at = () => vi.useFakeTimers({ now: NOW, toFake: ["Date"] });

  it("opens the aircraft named in the URL", async () => {
    mockBackend();
    renderPage("/live-fleet?aircraft=A7-ALA");

    const item = await panel("A7-ALA");
    expect(within(item).getByRole("button", { expanded: true })).toBeInTheDocument();
    expect(window.HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("groups by type and says where each aircraft is and for how long", async () => {
    at();
    mockBackend();
    renderPage();

    const ala = await panel("A7-ALA");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Airbus A350-9003",
      "Boeing 777-300ER1",
      "Unknown type1",
    ]);
    expect(ala).toHaveTextContent("OTHH Doha");
    expect(ala).toHaveTextContent("On ground 5h 00m");
    expect(ala).toHaveTextContent("QRV001 claimed 4h 00m ago · take off within 2h 00m");
    expect(await panel("A7-ALB")).toHaveTextContent("On ground 2d 2h");
    expect(await panel("A7-BAA")).toHaveTextContent("LOWW to OTHH");
    expect(await panel("A7-AHF")).toHaveTextContent("Stopped at TOD 7h 00m");
    // Stopped first, then waiting to take off, then parked.
    expect(shown()).toEqual(["A7-AHF", "A7-ALA", "A7-ALB", "A7-BAA", "A7-UNK"]);
  });

  it("opens an aircraft to its times and who booked each flight", async () => {
    at();
    mockBackend();
    renderPage();

    const ala = await panel("A7-ALA");
    expect(within(ala).queryByRole("listitem")).not.toBeInTheDocument();
    open(ala);

    expect(ala).toHaveTextContent("On ground since26 Dec 07:00 UTC");
    expect(ala).toHaveTextContent("Claimed26 Dec 08:00 UTC");
    expect(ala).toHaveTextContent("Take off by26 Dec 14:00 UTC");
    const [first, second, third] = within(ala).getAllByRole("listitem");
    expect(first).toHaveTextContent(/QR183.*OTHH.*Doha.*5h 40m.*LOWW.*Vienna.*QRV001.*Sam/);
    expect(second).toHaveTextContent("You");
    expect(third).not.toHaveTextContent("Open");
    expect(third.querySelector("img")).toBeNull();
    expect(within(ala).getByRole("link", { name: "Claim on Available Fleet" })).toHaveAttribute("href", "/fleet?aircraft=A7-ALA");

    const baa = await panel("A7-BAA");
    open(baa);
    expect(baa).toHaveTextContent("Now flying");
    expect(baa).toHaveTextContent("hamza");
    expect(within(baa).queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows the live timeline on the flight in the air", async () => {
    at();
    mockBackend();
    renderPage();

    const baa = await panel("A7-BAA");
    expect(within(baa).getByText("Enroute")).toHaveClass("text-emerald-700");
    open(baa);
    expect(within(baa).getByRole("img", { name: "40% of the route flown" })).toBeInTheDocument();
    expect(within(baa).getByRole("list", { name: "Flight times" })).toBeInTheDocument();
    expect(baa).toHaveTextContent("3h 24m left");

    const ahf = await panel("A7-AHF");
    open(ahf);
    expect(within(ahf).getByText("30m to land")).toBeInTheDocument();

    const ala = await panel("A7-ALA");
    open(ala);
    expect(within(ala).queryByTestId("timeline-bar")).not.toBeInTheDocument();
  });

  it("keeps the details for the closing animation, out of reach while closed", async () => {
    mockBackend();
    renderPage();

    const baa = await panel("A7-BAA");
    const toggle = within(baa).getByRole("button", { expanded: false });
    const region = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(region).toBeEmptyDOMElement();

    fireEvent.click(toggle);
    expect(region).not.toHaveAttribute("inert");
    fireEvent.click(toggle);
    expect(region).toHaveAttribute("inert");
    expect(region).not.toBeEmptyDOMElement();
  });

  it("sorts by what is coming up, and says so on each row", async () => {
    at();
    const enroute = (registration: string, progress: number) =>
      plane(registration, {
        state: "flying",
        position: "inbound",
        airport: null,
        flights: [flight(registration, LOWW, OTHH, { current: true, progress_percent: progress })],
      });
    // 5h 40m routes: top of descent is at 5h 10m.
    mockBackend({ fleet: [...FLEET, enroute("A7-LATE", 80), enroute("A7-PAST", 95)] });
    renderPage();
    await panel("A7-ALA");

    pick("Sort", "Closest to TOD");
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    expect(shown().slice(0, 3)).toEqual(["A7-LATE", "A7-BAA", "A7-PAST"]);
    expect(await panel("A7-LATE")).toHaveTextContent("TOD in 38m");
    expect(await panel("A7-LATE")).toHaveTextContent("Airbus A350-900");
    expect(await panel("A7-PAST")).toHaveTextContent("Past TOD");

    pick("Sort", "Landing soonest");
    expect(shown().slice(0, 3)).toEqual(["A7-PAST", "A7-LATE", "A7-BAA"]);
    expect(await panel("A7-BAA")).toHaveTextContent("Lands in 3h 24m");

    pick("Sort", "Longest on ground");
    expect(shown().slice(0, 2)).toEqual(["A7-ALB", "A7-ALA"]);

    pick("Sort", "Takeoff due soonest");
    expect(shown()[0]).toBe("A7-ALA");

    pick("Sort", "Longest stopped");
    expect(shown()[0]).toBe("A7-AHF");

    pick("Sort", "Registration");
    expect(shown().slice(0, 2)).toEqual(["A7-AHF", "A7-ALA"]);

    pick("Sort", "Group by type");
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(3);
  });

  it("shows staff which aircraft need schedules", async () => {
    mockBackend({
      fleet: [
        plane("A7-FULL", { schedules_needed: 0 }),
        plane("A7-TWO", { schedules_needed: 4 }),
        plane("A7-NONE", { schedules_needed: 6 }),
      ],
    });
    renderPage();

    expect(await panel("A7-TWO")).toHaveTextContent("2 of 6 scheduled");
    expect(await panel("A7-NONE")).toHaveTextContent("0 of 6 scheduled");
    expect(await panel("A7-FULL")).not.toHaveTextContent("scheduled");

    pick("Sort", "Fewest scheduled");
    expect(shown()).toEqual(["A7-NONE", "A7-TWO", "A7-FULL"]);

    pick("Status", "Needs schedules");
    expect(shown()).toEqual(["A7-NONE", "A7-TWO"]);
  });

  it("offers pilots nothing about schedules to create", async () => {
    mockBackend();
    renderPage();
    await panel("A7-ALA");

    expect(screen.queryByText(/of 6 scheduled/)).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Status" }), { key: "ArrowDown" });
    expect(screen.queryByRole("option", { name: "Needs schedules" })).not.toBeInTheDocument();
  });

  it("shows each pilot's picture, and an icon when it does not load", async () => {
    mockBackend({
      fleet: [plane("A7-PIC", { flights: [flight("QR1", ["OTHH", "Doha", "QA"], ["LOWW", "Vienna", "AT"], { pilots: [{ callsign: "QRV009", name: "Lee", avatar_url: "https://ifc.test/lee.png" }] })] })],
    });
    renderPage();
    const row = await panel("A7-PIC");
    open(row);

    const item = within(row).getByRole("listitem");
    const picture = item.querySelector("img")!;
    expect(picture).toHaveAttribute("src", "https://ifc.test/lee.png");
    fireEvent.error(picture);
    expect(item.querySelector("img")).toBeNull();
    expect(item).toHaveTextContent(/QRV009.*Lee/);
  });

  it("lets staff ask for fresh data", async () => {
    mockBackend({ fleet: [plane("A7-ONE", { schedules_needed: 0 })] });
    const list = vi.mocked(fetch).getMockImplementation()!;
    let refreshed = true;
    const calls: string[] = [];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const request = input as Request;
      calls.push(`${request.method} ${new URL(request.url).pathname}`);
      if (request.method !== "POST") return list(input, init);
      return new Response(JSON.stringify({ refreshed, retry_after_seconds: refreshed ? 30 : 18 }), {
        headers: { "Content-Type": "application/json" },
      });
    });
    renderPage();
    await panel("A7-ONE");

    fireEvent.click(screen.getByRole("button", { name: "Refresh live data" }));
    await waitFor(() => expect(calls.filter((call) => call.startsWith("GET"))).toHaveLength(2));
    expect(calls).toContain("POST /api/v1/fleet/refresh");
    expect(screen.queryByText(/moments ago/)).not.toBeInTheDocument();

    refreshed = false;
    fireEvent.click(screen.getByRole("button", { name: "Refresh live data" }));
    expect(await screen.findByText("Refreshed moments ago. Try again in 18s.")).toBeInTheDocument();
  });

  it("gives pilots no refresh button", async () => {
    mockBackend();
    renderPage();
    await panel("A7-ALA");

    expect(screen.queryByRole("button", { name: "Refresh live data" })).not.toBeInTheDocument();
  });

  it("filters by position, status, manufacturer and search", async () => {
    mockBackend();
    renderPage();
    await panel("A7-ALA");

    const tab = (name: RegExp) => screen.getByRole("tab", { name });
    fireEvent.mouseDown(tab(/^Inbound/));
    expect(shown()).toEqual(["A7-BAA"]);
    fireEvent.mouseDown(tab(/^Away/));
    expect(shown()).toEqual(["A7-ALB"]);
    fireEvent.mouseDown(tab(/^All/));

    pick("Status", "Waiting to take off");
    expect(shown()).toEqual(["A7-ALA"]);
    pick("Status", "Any status");

    pick("Manufacturer", "Boeing");
    expect(shown()).toEqual(["A7-BAA"]);
    pick("Manufacturer", "All makes");

    const search = screen.getByRole("combobox", { name: /search/i });
    fireEvent.change(search, { target: { value: "sam" } });
    expect(shown()).toEqual(["A7-ALA"]);
    fireEvent.change(search, { target: { value: "vienna" } });
    expect(shown()).toHaveLength(4);
    fireEvent.change(search, { target: { value: "qqq" } });
    expect(screen.getByText("No aircraft match")).toBeInTheDocument();
  });

  it("offers a retry when the fleet cannot be loaded", async () => {
    mockBackend({ status: 502 });
    renderPage();

    expect(await screen.findByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
