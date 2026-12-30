import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import Fleet from "../Fleet";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";

const leg = (flight: string, from: string[], to: string[], seconds = 20400) => ({
  schedule_id: flight,
  flight_number: flight,
  departure: from[0],
  departure_city: from[1],
  departure_country: from[2],
  arrival: to[0],
  arrival_city: to[1],
  arrival_country: to[2],
  duration_seconds: seconds,
});
const DOHA = ["OTHH", "Doha", "QA"];
const VIENNA = ["LOWW", "Vienna", "AT"];
const DUBAI = ["OMDB", "Dubai", "AE"];
const vienna = { flights_ahead: 0, legs: [leg("QR183", DOHA, VIENNA), leg("QR184", VIENNA, DOHA, 18000)] };
const dubai = { flights_ahead: 2, legs: [leg("QR1040", DOHA, DUBAI, 4500), leg("QR1041", DUBAI, DOHA, 4500)] };

const plane = (registration: string, extra: object = {}) => ({
  registration,
  aircraft_icao: "A359",
  aircraft_name: "Airbus A350-900",
  livery_name: "Qatar Airways",
  category: "Widebody",
  state: "ground",
  trips: [vienna],
  ...extra,
});

const FLEET = [
  plane("A7-ALA"),
  plane("A7-AHF", {
    category: "Narrowbody",
    aircraft_name: "Airbus A320",
    state: "stopped",
    stopped_at_tod: false,
    stopped_since: new Date(Date.now() - 7.9 * 3_600_000).toISOString(),
    stopped_for: "7.9h ago",
    last_pilot: "Hamza",
    last_pilot_avatar_url: "https://example.test/hamza.png",
    trips: [{ flights_ahead: 0, legs: [leg("QR9", DUBAI, DOHA)] }],
  }),
  plane("A7-BEB", { trips: [vienna, dubai] }),
  plane("A7-BFA", { trips: [dubai] }),
];

const FREE = { limit: 3, held: [] as string[] };

function mockBackend({
  fleet = FLEET as unknown[],
  claim = 200,
  status = 200,
  detail = "Gateway said no",
  limit = FREE as typeof FREE | null,
} = {}) {
  const respond = (body: unknown, code: number) =>
    new Response(JSON.stringify(body), { status: code, headers: { "Content-Type": "application/json" } });
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (/\/(claim|takeover)$/.test(url.pathname)) return respond({ detail }, claim);
    if (url.pathname.endsWith("/booking-limit")) return limit ? respond(limit, 200) : respond({ detail: "No" }, 502);
    return respond({ count: fleet.length, aircraft: fleet }, status);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderFleet(url = "/fleet") {
  const store = configureStore({
    reducer: { [oryxOpsApi.reducerPath]: oryxOpsApi.reducer },
    middleware: (getDefault) => getDefault().concat(oryxOpsApi.middleware),
  });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/fleet" element={<Fleet />} />
          <Route path="/" element={<p>Dashboard page</p>} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
}

const panel = (registration: string) => screen.findByRole("article", { name: registration });

describe("Available Fleet", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows only what can be claimed, stopped first and then by flights ahead", async () => {
    mockBackend({ fleet: [plane("A7-BFA", { trips: [dubai] }), plane("A7-ALA"), plane("A7-NONE", { trips: [] }), FLEET[1]] });
    renderFleet();

    await panel("A7-ALA");
    expect(screen.getAllByRole("article").map((item) => item.getAttribute("aria-label"))).toEqual([
      "A7-AHF",
      "A7-ALA",
      "A7-BFA",
    ]);
  });

  it("lands on the aircraft it was asked for", async () => {
    const scroll = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scroll;
    mockBackend();
    renderFleet("/fleet?aircraft=A7-ALA");

    const ala = await panel("A7-ALA");
    expect(ala).toHaveClass("ring-2");
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(ala);
    expect(screen.queryByText(/no longer available/)).not.toBeInTheDocument();
  });

  it("says when the asked-for aircraft has gone", async () => {
    mockBackend();
    renderFleet("/fleet?aircraft=A7-GONE");

    expect(await screen.findByText("A7-GONE is no longer available")).toBeInTheDocument();
  });

  it("shows each aircraft with its round trip", async () => {
    mockBackend();
    renderFleet();

    const ala = within(await panel("A7-ALA"));
    expect(ala.queryByText("Qatar Airways")).not.toBeInTheDocument();
    expect(ala.getByText("Airbus A350-900")).toBeInTheDocument();
    const [out, back] = ala.getAllByRole("listitem");
    expect(out).toHaveTextContent(/QR183.*OTHH.*Doha.*5h 40m.*LOWW.*Vienna/);
    expect(back).toHaveTextContent(/QR184.*LOWW.*Vienna.*5h( 0+m)?.*OTHH.*Doha/);
    expect(ala.getByText("QR183")).toBeInTheDocument();
    expect(ala.getByText("QR184")).toBeInTheDocument();
    expect(ala.getByText("5h 40m")).toBeInTheDocument();
    expect(ala.getByText(/^5h( 0+m)?$/)).toBeInTheDocument();
    expect(ala.queryByRole("tab")).not.toBeInTheDocument();

    const ahf = within(await panel("A7-AHF"));
    expect(ahf.getByText("Stopped 7h ago")).toBeInTheDocument();
    expect(ahf.getByText("Hamza").parentElement).toHaveTextContent("Last pilotHamza");
    expect(ahf.getByText("Hamza").parentElement?.querySelector("img")).toHaveAttribute("src", "https://example.test/hamza.png");
    // The time left after the top of descent, not the whole route time.
    expect(ahf.queryByText("Landing only")).not.toBeInTheDocument();
    expect(ahf.getByText("30m to land")).toBeInTheDocument();
    expect(ahf.queryByText("5h 40m")).not.toBeInTheDocument();
  });

  it("shows the 787-9 picture by the aircraft name", async () => {
    mockBackend({ fleet: [plane("A7-BHP", { aircraft_icao: null, aircraft_name: "Boeing 787-9 (2026)" })] });
    renderFleet();

    expect((await panel("A7-BHP")).querySelector("img")?.getAttribute("src")).toContain("B789");
  });

  it("takes over a stopped flight", async () => {
    const fetchMock = mockBackend();
    renderFleet();

    fireEvent.click(within(await panel("A7-AHF")).getByRole("button", { name: /claim/i }));

    expect(await screen.findByText("Dashboard page")).toBeInTheDocument();
    const paths = fetchMock.mock.calls.map(([input]) => new URL((input as Request).url).pathname);
    expect(paths).toContain("/api/v1/fleet/A7-AHF/takeover");
  });

  it("lets the pilot pick between round trips", async () => {
    const fetchMock = mockBackend();
    renderFleet();
    const beb = within(await panel("A7-BEB"));

    fireEvent.mouseDown(beb.getByRole("tab", { name: "OMDB" }));
    expect(beb.getAllByText("Dubai")).toHaveLength(2);
    expect(beb.getByText("2 flights ahead")).toBeInTheDocument();
    fireEvent.click(beb.getByRole("button", { name: /claim/i }));

    expect(await screen.findByText("Dashboard page")).toBeInTheDocument();
    const request = fetchMock.mock.calls
      .map(([input]) => input as Request)
      .find((r) => r.url.endsWith("/claim"))!;
    expect(await request.clone().json()).toEqual({ schedule_ids: ["QR1040", "QR1041"] });
  });

  it("lists many routes in a select instead of tabs", async () => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
    const to = (code: string, city: string) => ({
      flights_ahead: 0,
      legs: [leg(`${code}-out`, DOHA, [code, city, "GB"]), leg(`${code}-back`, [code, city, "GB"], DOHA)],
    });
    mockBackend({
      fleet: [plane("A7-MANY", { trips: [to("EGBB", "Birmingham"), to("EGPH", "Edinburgh"), to("EGLL", "London"), to("EGCC", "Manchester")] })],
    });
    renderFleet();
    const many = within(await panel("A7-MANY"));

    expect(many.queryByRole("tab")).not.toBeInTheDocument();
    fireEvent.keyDown(many.getByRole("combobox", { name: "Route" }), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "EGPH \u00b7 Edinburgh" }));

    expect(many.getByText("EGPH-out")).toBeInTheDocument();
    expect(many.queryByText("EGBB-out")).not.toBeInTheDocument();
  });

  it("filters by state tab and search", async () => {
    mockBackend();
    renderFleet();
    await panel("A7-ALA");

    const shown = () => screen.queryAllByRole("article").map((card) => card.getAttribute("aria-label"));
    fireEvent.mouseDown(screen.getByRole("tab", { name: /^stopped/i }));
    expect(shown()).toEqual(["A7-AHF"]);
    fireEvent.mouseDown(screen.getByRole("tab", { name: /^queued/i }));
    expect(shown()).toEqual(["A7-BFA"]);
    fireEvent.mouseDown(screen.getByRole("tab", { name: /^available/i }));
    expect(shown()).toEqual(["A7-ALA", "A7-BEB"]);

    fireEvent.mouseDown(screen.getByRole("tab", { name: /all/i }));
    const search = screen.getByRole("combobox", { name: /search/i });
    fireEvent.change(search, { target: { value: "vienna" } });
    expect(screen.getByRole("article", { name: "A7-ALA" })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "A7-ALA" } });
    expect(screen.queryByRole("article", { name: "A7-AHF" })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText("No aircraft match")).toBeInTheDocument();
  });

  it("claims an aircraft and goes to the dashboard", async () => {
    const fetchMock = mockBackend();
    renderFleet();

    fireEvent.click(within(await panel("A7-ALA")).getByRole("button", { name: /claim/i }));

    expect(await screen.findByText("Dashboard page")).toBeInTheDocument();
    const request = fetchMock.mock.calls
      .map(([input]) => input as Request)
      .find((r) => r.url.endsWith("/claim"))!;
    expect(request.method).toBe("POST");
    expect(new URL(request.url).pathname).toBe("/api/v1/fleet/A7-ALA/claim");
    expect(await request.clone().json()).toEqual({ schedule_ids: ["QR183", "QR184"] });
  });

  it.each([
    [409, /another pilot claimed it first/i],
    [502, /gateway said no/i],
  ])("explains a failed claim (%i) in the panel", async (claim, message) => {
    mockBackend({ claim });
    renderFleet();
    const ala = await panel("A7-ALA");

    fireEvent.click(within(ala).getByRole("button", { name: /claim/i }));

    expect(await within(ala).findByRole("alert")).toHaveTextContent(message);
  });

  it("shows how many aircraft the pilot holds", async () => {
    mockBackend({ limit: { limit: 3, held: ["A7-AAA"] } });
    renderFleet();

    expect(await screen.findByText("1 of 3 aircraft booked")).toBeInTheDocument();
  });

  it("names the aircraft held once the limit is reached", async () => {
    mockBackend({ limit: { limit: 3, held: ["A7-AAA", "A7-BBB", "A7-CCC"] } });
    renderFleet();

    expect(
      await screen.findByText("3 of 3 aircraft booked: A7-AAA, A7-BBB, A7-CCC. Fly or release one to claim another."),
    ).toBeInTheDocument();
  });

  it("works without the limit when it cannot be read", async () => {
    mockBackend({ limit: null });
    renderFleet();

    expect(within(await panel("A7-ALA")).getByRole("button", { name: /claim/i })).toBeEnabled();
    expect(screen.queryByText(/aircraft booked/)).not.toBeInTheDocument();
  });

  it("explains a claim refused by the limit, not as lost to another pilot", async () => {
    const detail = "Booking limit reached: you can hold 3 aircraft at once and already have A7-AAA, A7-BBB, A7-CCC. Fly or release one first.";
    mockBackend({ claim: 409, detail });
    renderFleet();
    const ala = await panel("A7-ALA");

    fireEvent.click(within(ala).getByRole("button", { name: /claim/i }));

    expect(await within(ala).findByRole("alert")).toHaveTextContent(detail);
  });

  it("offers a retry when the fleet cannot be loaded", async () => {
    mockBackend({ status: 502 });
    renderFleet();

    await waitFor(() => expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument());
  });
});
