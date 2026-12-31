import { configureStore } from "@reduxjs/toolkit";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { MotionGlobalConfig } from "framer-motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import FleetTracker from "../FleetTracker";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import authReducer from "@/store/slices/authSlice";

const camera = vi.hoisted(() => ({ fits: [] as unknown[], moves: [] as { center: number[] }[] }));
const paint = vi.hoisted(() => ({ set: {} as Record<string, unknown> }));

// jsdom has no WebGL: a map that only places the marker elements.
vi.mock("maplibre-gl", () => {
  class Map {
    private container: HTMLElement;
    private sources: Record<string, unknown> = {};
    constructor({ container }: { container: HTMLElement }) {
      this.container = container;
    }
    on(event: string, handler: () => void) {
      if (event === "style.load") queueMicrotask(handler);
    }
    off() {}
    getStyle() {
      return {
        layers: [
          { id: "background", type: "background" },
          { id: "landcover", type: "fill", "source-layer": "landuse" },
          { id: "water", type: "fill", "source-layer": "water" },
        ],
      };
    }
    setPaintProperty(layer: string, property: string, value: unknown) {
      paint.set[`${layer}.${property}`] = value;
    }
    getContainer() {
      return this.container;
    }
    getZoom() {
      return 3;
    }
    project() {
      return { x: 100, y: 100 };
    }
    addSource(id: string) {
      this.sources[id] = { setData: () => {} };
    }
    getSource(id: string) {
      return this.sources[id];
    }
    addLayer() {}
    setStyle() {}
    setLayoutProperty() {}
    fitBounds(bounds: unknown) {
      camera.fits.push(bounds);
    }
    easeTo(move: { center: number[] }) {
      camera.moves.push(move);
    }
    resize() {}
    remove() {}
    touchZoomRotate = { disableRotation() {} };
    keyboard = { disableRotation() {} };
  }
  class Marker {
    private element: HTMLElement;
    constructor({ element }: { element: HTMLElement }) {
      this.element = element;
    }
    setLngLat() {
      return this;
    }
    addTo(map: Map) {
      map.getContainer().appendChild(this.element);
      return this;
    }
    remove() {
      this.element.remove();
    }
  }
  return { default: { Map, Marker } };
});

const OTHH = [51.61, 25.27];
const LOWW = [16.57, 48.11];
const EGLL = [-0.46, 51.47];
const PLACE: Record<string, number[]> = { OTHH, LOWW, EGLL };

const flight = (number: string, from: string, to: string, extra: object = {}) => ({
  schedule_id: number,
  flight_number: number,
  departure: from,
  arrival: to,
  departure_position: PLACE[from],
  arrival_position: PLACE[to],
  current: false,
  pilots: [],
  ...extra,
});
const crew = (callsign: string, is_you = false) => ({ pilots: [{ callsign, name: callsign, is_you }] });

const plane = (registration: string, extra: object = {}) => ({
  registration,
  aircraft_icao: "A359",
  aircraft_name: "Airbus A350-900",
  category: "A350",
  state: "ground",
  position: "hub",
  airport: { code: "OTHH", city: "Doha", country: "QA" },
  latitude: OTHH[1],
  longitude: OTHH[0],
  trips: [],
  flights: [],
  ...extra,
});

const MINE_FLYING = plane("A7-BAA", {
  state: "flying",
  airport: null,
  latitude: 40,
  longitude: 35,
  heading: 120,
  flights: [
    flight("QR9", "LOWW", "OTHH", { current: true, ...crew("QRV009") }),
    flight("QR10", "OTHH", "EGLL", crew("QRV001", true)),
  ],
});
const FLEET = [
  MINE_FLYING,
  plane("A7-ALA", { flights: [flight("QR1", "OTHH", "LOWW", crew("QRV002"))] }),
  plane("A7-ALB", { airport: { code: "LOWW", city: "Vienna", country: "AT" }, latitude: LOWW[1], longitude: LOWW[0] }),
  plane("A7-ALC", { trips: [{ flights_ahead: 0, legs: [flight("QR3", "OTHH", "LOWW")] }] }),
  plane("A7-AHF", { state: "stopped", airport: null, latitude: 30, longitude: 40, heading: 135 }),
  plane("A7-UNK", { airport: null, latitude: null, longitude: null }),
];

const pirepPilot = (callsign: string, extra: object = {}) => ({
  is_you: false,
  callsign,
  name: null,
  flight_time: "02:35",
  multiplier: "150000",
  status: "ready",
  ...extra,
});
const COMPLETED = {
  aircraft_id: "ac-1",
  flight_id: "flt-1",
  registration: "A7-BED",
  departure: "OTHH",
  arrival: "EGLL",
  date: "2026-12-30",
  total_time: "05:09",
  pilots: [pirepPilot("QRV001", { is_you: true, multiplier: "200000" }), pirepPilot("QRV002", { flight_time: "02:34" })],
};

function mockBackend({ fleet = FLEET as unknown[], status = 200, pireps = [] as unknown[] } = {}) {
  const filed: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      let body: object = request.url.includes("/fleet/paths") ? { paths: [] } : { count: fleet.length, aircraft: fleet };
      if (request.url.includes("/fleet/pireps")) {
        body = { linked: true, flights: pireps };
        if (request.method === "POST") {
          filed.push(await request.json());
          body = { results: ["QRV001", "QRV002"].map((callsign) => ({ callsign, status: "filed", flight_time: "02:35" })) };
        }
      }
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return filed;
}

function Location() {
  const location = useLocation();
  return <output aria-label="location">{location.pathname + location.search}</output>;
}

function renderPage(url = "/tracker") {
  const store = configureStore({
    reducer: { auth: authReducer, [oryxOpsApi.reducerPath]: oryxOpsApi.reducer },
    middleware: (getDefault) => getDefault().concat(oryxOpsApi.middleware),
    preloadedState: { auth: { user: { id: 123, callsign: "QRV001", name: "Test Pilot", grade: 4 }, token: "t", loading: false, error: null } },
  });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/tracker" element={<FleetTracker />} />
          <Route path="/live-fleet" element={<p>Live Fleet page</p>} />
        </Routes>
        <Location />
      </MemoryRouter>
    </Provider>,
  );
  return store;
}

const location = () => screen.getByLabelText("location").textContent;
const marker = (name: RegExp) => screen.findByRole("button", { name });
const view = (name: RegExp) => within(screen.getByRole("group", { name: "View" })).getByRole("button", { name });
const legend = (name: RegExp) => within(screen.getByRole("group", { name: "States" })).getByRole("button", { name });

MotionGlobalConfig.skipAnimations = true;

describe("Fleet Tracker", () => {
  beforeEach(() => {
    // jsdom rejects a capture for the made-up pointers of fireEvent.
    window.HTMLElement.prototype.setPointerCapture = vi.fn();
    camera.fits.length = 0;
    camera.moves.length = 0;
    window.innerWidth = 1024;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("draws every aircraft as its type, with a state sign unless it is flying", async () => {
    mockBackend();
    renderPage("/tracker?view=all");
    await waitFor(() => expect(document.querySelector(".tracker-pin--stopped")).not.toBeNull());
    expect(document.querySelector(".tracker-pin--stopped svg[data-kind=wide]")).not.toBeNull();
    // Grounded and stopped aircraft keep their heading.
    expect(document.querySelector<SVGElement>(".tracker-pin--stopped svg[data-kind]")?.style.transform).toBe("rotate(135deg)");
    expect(document.querySelector(".tracker-pin--stopped .tracker-pin-sign")).not.toBeNull();
    expect(document.querySelector(".tracker-pin--flying .tracker-pin-sign")).toBeNull();
  });

  it("recolors land and sea apart in dark mode only", async () => {
    mockBackend();
    paint.set = {};
    const light = renderPage();
    await screen.findByRole("region", { name: "My flights" });
    expect(paint.set).toEqual({});
    expect(light).toBeDefined();
    cleanup();

    document.documentElement.classList.add("dark");
    renderPage();
    await waitFor(() => expect(paint.set["water.fill-color"]).toBe("#070b12"));
    expect(paint.set["background.background-color"]).toBe("#262c36");
    expect(paint.set["landcover.fill-color"]).toBe("#262c36");
    document.documentElement.classList.remove("dark");
  });

  it("files a completed flight without anything to pick", async () => {
    const filed = mockBackend({ fleet: [], pireps: [COMPLETED] });
    renderPage();

    // No booking left, so the completed flight is what opens My Flights.
    const card = await screen.findByRole("article", { name: /Completed flight A7-BED/ });
    expect(card).toHaveTextContent("Completed");
    expect(card).toHaveTextContent("With QRV002");
    await waitFor(() => expect(location()).toBe("/tracker?view=mine"));
    expect(view(/My Flights/)).toHaveTextContent("1");

    fireEvent.click(within(card).getByRole("button", { name: /^PIREP A7-BED/ }));
    const dialog = screen.getByRole("dialog", { name: "PIREP A7-BED" });
    const [mine, partner] = within(within(dialog).getByRole("list", { name: "Pilots" })).getAllByRole("listitem");
    expect(mine).toHaveTextContent("QRV001 (you)02:35 at 2x");
    expect(partner).toHaveTextContent("QRV00202:34 at 1.5x");
    expect(within(dialog).queryByRole("combobox")).toBeNull();
    expect(within(dialog).queryByRole("textbox")).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: "File 2 PIREPs" }));
    expect(await within(dialog).findByRole("status")).toHaveTextContent("QRV002: Filed");
    expect(filed).toEqual([{ aircraft_id: "ac-1", flight_id: "flt-1" }]);
  });

  it("offers no button once the flight is filed", async () => {
    const pilots = COMPLETED.pilots.map((pilot) => ({ ...pilot, status: "filed" }));
    mockBackend({ pireps: [{ ...COMPLETED, pilots }] });
    renderPage("/tracker?view=mine");

    const card = await screen.findByRole("article", { name: /Completed flight A7-BED/ });
    expect(card).toHaveTextContent("Filed");
    expect(within(card).queryByRole("button", { name: /PIREP/ })).toBeNull();
  });

  it("leaves out a flight hidden on My Scheduled Flights, and hides for both", async () => {
    // What the other page saved for this pilot.
    localStorage.setItem("hidden_flights_123", JSON.stringify(["flt-0"]));
    mockBackend({ pireps: [{ ...COMPLETED, flight_id: "flt-0", registration: "A7-ALZ" }, COMPLETED] });
    renderPage("/tracker?view=mine");

    const card = await screen.findByRole("article", { name: /Completed flight A7-BED/ });
    expect(screen.queryByRole("article", { name: /A7-ALZ/ })).toBeNull();

    fireEvent.click(within(card).getByRole("button", { name: "Hide A7-BED" }));
    await waitFor(() => expect(screen.queryByRole("article", { name: /Completed flight/ })).toBeNull());
    expect(JSON.parse(localStorage.getItem("hidden_flights_123")!)).toEqual(["flt-0", "flt-1"]);
    localStorage.clear();
  });

  it("groups a flown aircraft that is no longer booked, until it has nothing left", async () => {
    mockBackend({ fleet: [], pireps: [COMPLETED] });
    renderPage("/tracker?view=mine");

    const group = await screen.findByRole("region", { name: "Completed flights, A7-BED" });
    fireEvent.click(within(group).getByRole("button", { name: "Hide A7-BED" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Completed flights, A7-BED" })).toBeNull());
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });

  it("opens My Flights when the pilot has a flight, with the flights ahead of theirs", async () => {
    mockBackend();
    renderPage();

    const panel = await screen.findByRole("region", { name: "My flights" });
    await waitFor(() => expect(location()).toBe("/tracker?view=mine"));
    const mine = within(panel).getByRole("article", { name: "A7-BAA" });
    expect(mine).toHaveTextContent("1 flight before yours");
    expect(mine).toHaveTextContent("QR9");
    expect(mine).toHaveTextContent("QRV009");
    expect(view(/My Flights/)).toHaveTextContent("1");
    expect(screen.queryByRole("button", { name: /A7-ALB/ })).not.toBeInTheDocument();
  });

  it("rings the pilot's own aircraft only where there are others", async () => {
    mockBackend();
    renderPage("/tracker?view=all");
    expect(await marker(/A7-BAA, /)).toHaveClass("tracker-pin--mine");

    fireEvent.click(view(/My Flights/));
    expect(await marker(/A7-BAA, /)).not.toHaveClass("tracker-pin--mine");
  });

  it("says when the pilot has to take off, or that the window is over", async () => {
    const claimed = (registration: string, hours: number) =>
      plane(registration, {
        flights: [flight("QR1", "OTHH", "LOWW", crew("QRV001", true))],
        takeoff_deadline_at: new Date(Date.now() + hours * 3_600_000).toISOString(),
      });
    mockBackend({ fleet: [claimed("A7-ALA", 5), claimed("A7-ALB", -1)] });
    renderPage("/tracker?view=mine");

    expect(await screen.findByRole("article", { name: "A7-ALA" })).toHaveTextContent(/Take off within (5h 00m|4h 59m)/);
    expect(screen.getByRole("article", { name: "A7-ALB" })).toHaveTextContent("Takeoff window over");
  });

  it("counts down to when the pilot has to take control of a flight in the air", async () => {
    // Ten hours: top of descent is estimated 30 minutes before landing.
    const flying = (registration: string, progress_percent: number) =>
      plane(registration, {
        state: "flying",
        airport: null,
        flights: [flight("QR9", "LOWW", "OTHH", { current: true, duration_seconds: 36_000, progress_percent, ...crew("QRV001", true) })],
      });
    mockBackend({ fleet: [flying("A7-ALA", 50), flying("A7-ALB", 98)] });
    renderPage("/tracker?view=mine");

    expect(await screen.findByRole("article", { name: "A7-ALA" })).toHaveTextContent("Take control in 4h 30m");
    expect(screen.getByRole("article", { name: "A7-ALB" })).toHaveTextContent("At TOD, take control now");
  });

  it("says to rejoin when the pilot's flight is stopped", async () => {
    const stopped = plane("A7-BAA", { state: "stopped", airport: null, flights: [flight("QR9", "LOWW", "OTHH", { current: true, ...crew("QRV001", true) })] });
    mockBackend({ fleet: [stopped] });
    renderPage("/tracker?view=mine");

    expect(await screen.findByRole("article", { name: "A7-BAA" })).toHaveTextContent("Stopped at TOD, rejoin to land");
  });

  it("collapses a card to its registration and state, with only the first open", async () => {
    const mine = (registration: string) => plane(registration, { flights: [flight(`QR-${registration}`, "OTHH", "LOWW", crew("QRV001", true))] });
    mockBackend({ fleet: [mine("A7-ALA"), mine("A7-ALB")] });
    renderPage("/tracker?view=mine");

    const first = await screen.findByRole("article", { name: "A7-ALA" });
    const second = screen.getByRole("article", { name: "A7-ALB" });
    expect(second).toHaveTextContent("A7-ALB");
    expect(second).toHaveTextContent("Waiting");
    expect(within(second).queryByRole("list")).not.toBeInTheDocument();

    fireEvent.click(within(second).getByRole("button", { name: "Expand A7-ALB" }));
    expect(within(second).getByRole("list")).toBeInTheDocument();
    fireEvent.click(within(first).getByRole("button", { name: "Collapse A7-ALA" }));
    expect(within(first).queryByRole("list")).not.toBeInTheDocument();
    expect(first).not.toHaveTextContent("Ready for you");
  });

  it("says Ready for you with nothing ahead", async () => {
    mockBackend({ fleet: [plane("A7-ALA", { flights: [flight("QR1", "OTHH", "LOWW", crew("QRV001", true))] })] });
    renderPage();

    expect(await screen.findByRole("article", { name: "A7-ALA" })).toHaveTextContent("Ready for you");
  });

  it("opens All Fleet when the pilot has no flight", async () => {
    mockBackend({ fleet: FLEET.slice(1) });
    renderPage();

    await marker(/A7-ALB/);
    await waitFor(() => expect(location()).toBe("/tracker?view=all"));
    expect(screen.queryByRole("region", { name: "My flights" })).not.toBeInTheDocument();
  });

  it("shows only what can be taken under Available, and keeps the view in the URL", async () => {
    mockBackend();
    renderPage("/tracker?view=available");

    await marker(/Doha hub, 1 aircraft on the ground, 1 available/);
    expect(screen.queryByRole("button", { name: /A7-ALB/ })).not.toBeInTheDocument();
    fireEvent.click(view(/All Fleet/));
    expect(location()).toBe("/tracker?view=all");
  });

  it("gives each aircraft one state, counted in the legend, which hides states", async () => {
    mockBackend();
    renderPage("/tracker?view=all");

    await marker(/A7-ALB, .*On ground/);
    expect(legend(/Flying/)).toHaveTextContent("1");
    expect(legend(/Stopped/)).toHaveTextContent("1");
    expect(legend(/Waiting/)).toHaveTextContent("1");
    expect(legend(/Available/)).toHaveTextContent("1");
    expect(legend(/Parked/)).toHaveTextContent("2");

    fireEvent.click(legend(/Flying/));
    expect(legend(/Flying/)).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: /A7-BAA, / })).not.toBeInTheDocument();
  });

  it("draws each flying aircraft by its type", async () => {
    const flying = { state: "flying", airport: null };
    mockBackend({ fleet: [plane("A7-APA", { ...flying, aircraft_icao: "A388" }), plane("A7-ALB", { ...flying, latitude: 1, aircraft_icao: "A21N" })] });
    renderPage("/tracker?view=all");

    expect((await marker(/A7-APA, /)).querySelector("svg")).toHaveAttribute("data-kind", "quad");
    expect((await marker(/A7-ALB, /)).querySelector("svg")).toHaveAttribute("data-kind", "narrow");
  });

  it("shows a clicked aircraft's upcoming flights, numbered, with the way to Live Fleet", async () => {
    mockBackend();
    renderPage("/tracker?view=all");

    fireEvent.click(await marker(/A7-BAA, /));
    const card = screen.getByRole("dialog", { name: "A7-BAA" });
    const flights = within(card).getAllByRole("listitem");
    expect(flights.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/^1.*LOWW.*OTHH.*QR9.*QRV009, in the air/),
      expect.stringMatching(/^2.*OTHH.*EGLL.*QR10.*You/),
    ]);
    fireEvent.click(within(card).getByRole("link", { name: "A7-BAA, open on Live Fleet" }));
    expect(location()).toBe("/live-fleet?aircraft=A7-BAA");
  });

  it("closes the card on a click elsewhere or Escape", async () => {
    mockBackend();
    renderPage("/tracker?view=all");

    fireEvent.click(await marker(/A7-ALB, /));
    fireEvent.click(screen.getByRole("dialog", { name: "A7-ALB" }));
    expect(screen.getByRole("dialog", { name: "A7-ALB" })).toHaveTextContent("No upcoming flights");
    fireEvent.click(screen.getByRole("region", { name: "Fleet map" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(await marker(/A7-ALB, /));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("on a phone centres the tapped aircraft, and swiping its sheet down closes it", async () => {
    window.innerWidth = 375;
    mockBackend();
    renderPage("/tracker?view=all");

    fireEvent.click(await marker(/A7-ALB, /));
    await waitFor(() => expect(camera.moves.at(-1)?.center).toEqual(LOWW));
    const handle = screen.getByTestId("sheet-handle");
    fireEvent.pointerDown(handle, { clientY: 500 });
    fireEvent.pointerMove(handle, { clientY: 520 });
    fireEvent.pointerUp(handle);
    expect(screen.getByRole("dialog", { name: "A7-ALB" })).toBeInTheDocument();
    fireEvent.pointerDown(handle, { clientY: 500 });
    fireEvent.pointerMove(handle, { clientY: 640 });
    fireEvent.pointerUp(handle);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the hover summary at the aircraft", async () => {
    mockBackend();
    renderPage("/tracker?view=all");

    fireEvent.pointerEnter(await marker(/A7-ALB, /));
    const summary = await screen.findByRole("status", { name: "A7-ALB" });
    expect(summary).toHaveTextContent("A7-ALB");
    expect(screen.getByRole("region", { name: "Fleet map" })).toContainElement(summary);
  });

  it("counts at the hub only the aircraft stopped near it, not those still flying there", async () => {
    const airborne = (registration: string, state: string, lon: number, lat: number) =>
      plane(registration, { state, airport: null, longitude: lon, latitude: lat, flights: [flight("QR9", "LOWW", "OTHH", { current: true })] });
    mockBackend({
      fleet: [plane("A7-ALC"), airborne("A7-NEA", "stopped", 49, 26), airborne("A7-FAR", "stopped", 16, 48), airborne("A7-FLY", "flying", 50, 26)],
    });
    renderPage("/tracker?view=all");

    fireEvent.click(await marker(/Doha hub, 1 aircraft on the ground, 1 stopped nearby, 1 parked/));
    const nearby = within(screen.getByRole("dialog", { name: "Doha hub" })).getByRole("region", { name: "Stopped nearby" });
    expect(within(nearby).getAllByRole("listitem")).toHaveLength(1);
    expect(nearby).toHaveTextContent("A7-NEA");
  });

  it("does not preview under a finger, which would cost iPhones the tap", async () => {
    mockBackend();
    renderPage("/tracker?view=all");

    fireEvent.pointerEnter(await marker(/A7-ALB, /), { pointerType: "touch" });
    expect(screen.queryByRole("status", { name: "A7-ALB" })).not.toBeInTheDocument();
  });

  it("opens the nearest marker when a finger just misses it", async () => {
    mockBackend();
    renderPage("/tracker?view=all");

    const pin = await marker(/A7-ALB, /);
    pin.getBoundingClientRect = () => ({ left: 100, top: 100, width: 15, height: 15 }) as DOMRect;
    const map = screen.getByRole("region", { name: "Fleet map" });
    const tap = (clientX: number, clientY: number) => {
      fireEvent.pointerDown(map, { clientX, clientY, pointerType: "touch" });
      fireEvent.click(map, { clientX, clientY });
    };

    tap(112, 135);
    expect(screen.getByRole("dialog", { name: "A7-ALB" })).toBeInTheDocument();
    tap(300, 300);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("groups aircraft parked at one airport and lists them", async () => {
    mockBackend();
    renderPage("/tracker?view=all");

    fireEvent.click(await marker(/Doha hub, 2 aircraft on the ground/));
    const list = screen.getByRole("dialog", { name: "Doha hub" });
    expect(within(list).getByTitle("Qatar")).toBeInTheDocument();
    expect(within(list).getByRole("button", { name: /A7-ALC/ })).toHaveTextContent("Airbus A350-900");
    fireEvent.click(within(list).getByRole("button", { name: /A7-ALC/ }));
    expect(screen.getByRole("dialog", { name: "A7-ALC" })).toBeInTheDocument();
  });

  it("does not move the map when the data is polled again", async () => {
    mockBackend();
    const store = renderPage("/tracker?view=all");
    await marker(/A7-ALB, /);
    await waitFor(() => expect(camera.fits).toHaveLength(1));

    mockBackend({ fleet: FLEET.slice(1) });
    await act(async () => {
      store.dispatch(oryxOpsApi.util.invalidateTags(["AvailableFleet"]));
    });
    await waitFor(() => expect(screen.queryByRole("button", { name: /A7-BAA, / })).not.toBeInTheDocument());
    expect(camera.fits).toHaveLength(1);
  });

  it("has a message for an empty view", async () => {
    mockBackend({ fleet: FLEET.slice(1) });
    renderPage("/tracker?view=mine");

    expect(await screen.findByText("No booked flights")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Book a flight" })).toHaveAttribute("href", "/fleet");
  });

  it("can retry after an error", async () => {
    mockBackend({ status: 502 });
    renderPage();

    expect(await screen.findByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
