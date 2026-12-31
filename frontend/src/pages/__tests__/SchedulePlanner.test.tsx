import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import SchedulePlanner from "../staff/SchedulePlanner";
import { chainWarnings, spaceLegs, type ChainLeg } from "@/lib/planner";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";

const places = (departure: string, arrival: string) => ({
  departure,
  arrival,
  departure_city: null,
  departure_country: null,
  arrival_city: null,
  arrival_country: null,
});

const route = (id: number, departure: string, arrival: string) => ({
  id,
  flight_numbers: [`QTR${id}`],
  duration: 3600,
  codeshare: false,
  featured: false,
  times_flown: 0,
  last_flown: null,
  ...places(departure, arrival),
});

const queued = (id: string, extra: object = {}) => ({
  schedule_id: id,
  flight_number: id,
  scheduled_departure: null,
  scheduled_arrival: null,
  crew: [],
  open: true,
  ...places("OTHH", "OTHH"),
  ...extra,
});

const PLANNER = {
  aircraft: {
    registration: "A7-ALA",
    aircraft_name: "Airbus A350-900",
    aircraft_icao: "A359",
    state: "ground",
    airport: "OTHH",
    hubs: ["OTHH"],
  },
  queue: [queued("CREWED", { crew: ["QRV007"], open: false }), queued("FREE")],
  routes: [route(1, "OTHH", "EGLL"), route(2, "EGLL", "OTHH")],
};

/** Answers the planner reads, and each publish with the next of `publishes`. */
function mockBackend(publishes: object[] = []) {
  const sent: any[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const json = (body: object) =>
        new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
      if (request.method === "POST") {
        sent.push(await request.json());
        return json(publishes.shift()!);
      }
      if (request.url.endsWith("/operations")) return json({ summary: {}, aircraft: [], today_legs: [] });
      return json(PLANNER);
    }),
  );
  return sent;
}

function renderPage() {
  const store = configureStore({
    reducer: { [oryxOpsApi.reducerPath]: oryxOpsApi.reducer },
    middleware: (getDefault) => getDefault().concat(oryxOpsApi.middleware),
  });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/staff/planner?aircraft=A7-ALA"]}>
        <SchedulePlanner />
      </MemoryRouter>
    </Provider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("Schedule Planner", () => {
  it("offers actions on open legs only", async () => {
    mockBackend();
    renderPage();
    const crewed = await screen.findByRole("listitem", { name: "CREWED" });
    expect(within(crewed).queryByRole("button")).toBeNull();
    const free = screen.getByRole("listitem", { name: "FREE" });
    expect(within(free).getByRole("button", { name: /hold to delete/i })).toBeInTheDocument();
  });

  it("builds a chain from where the queue ends and warns until it is back at the hub", async () => {
    mockBackend();
    renderPage();
    expect(await screen.findByRole("button", { name: "Add OTHH to EGLL" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add EGLL to OTHH" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Add OTHH to EGLL" }));
    expect(screen.getByText(/does not end at a hub/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add return" }));
    expect(screen.queryByText(/does not end at a hub/)).toBeNull();
  });

  it("keeps failed legs for a retry that knows what was already added", async () => {
    const sent = mockBackend([
      {
        legs: [
          { index: 0, status: "created", schedule_id: "new", detail: null },
          { index: 1, status: "failed", schedule_id: null, detail: "Infinite Flight refused it." },
        ],
        warnings: [],
      },
      { legs: [{ index: 0, status: "created", schedule_id: "new2", detail: null }], warnings: [] },
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Add OTHH to EGLL" }));
    fireEvent.click(screen.getByRole("button", { name: "Add return" }));
    fireEvent.click(screen.getByRole("button", { name: "Publish 2 legs" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Infinite Flight refused it.");
    fireEvent.click(screen.getByRole("button", { name: "Publish 1 leg" }));

    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0].known_schedule_ids).toEqual(["CREWED", "FREE"]);
    expect(sent[1].known_schedule_ids).toEqual(["CREWED", "FREE", "new"]);
    expect(sent[1].legs).toEqual([{ route_id: 2, callsign: "QTR2", departure_utc: null }]);
  });
});

describe("planner timing", () => {
  const leg = (key: number, departure: string, arrival: string, time = ""): ChainLeg => ({
    key,
    routeId: key,
    callsign: `QTR${key}`,
    departure,
    arrival,
    duration: 3600,
    time,
  });

  it("spaces the legs after a timed one by the turnaround", () => {
    const chain = spaceLegs([leg(1, "OTHH", "EGLL", "2026-12-31T23:30"), leg(2, "EGLL", "OTHH")], 45);
    expect(chain[1].time).toBe("2027-01-01T01:15");
  });

  it("warns about gaps and overlaps", () => {
    const warnings = chainWarnings(
      [leg(1, "OTHH", "EGLL", "2026-12-31T10:00"), leg(2, "LFPG", "OTHH", "2026-12-31T10:30")],
      "OTHH",
      ["OTHH"],
    );
    expect(warnings).toEqual([
      "LFPG-OTHH does not start at EGLL.",
      "QTR2 departs before the previous leg arrives.",
    ]);
  });
});
