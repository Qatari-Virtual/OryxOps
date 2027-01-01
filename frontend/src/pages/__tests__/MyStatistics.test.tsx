import { configureStore } from "@reduxjs/toolkit";
import { render, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, describe, expect, it, vi } from "vitest";

import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import MyStatistics from "../MyStatistics";

const figures = {
  linked: true,
  complete: true,
  expires_at: null,
  flights: 3,
  hours: 5.5,
  average_hours: 1.8,
  aircraft_types: 1,
  airports: 2,
  routes: 2,
  top_routes: [{ departure: "OTHH", arrival: "EGLL", flights: 3, return_flights: 2 }],
  top_aircraft: [{ name: "Airbus A359", flights: 3 }],
  top_airports: [{ name: "OTHH", flights: 3 }],
  top_registrations: [],
  longest: { departure: "EGLL", arrival: "OTHH", date: "2026-12-12", hours: 2 },
  shortest: { departure: "OTHH", arrival: "EGLL", date: "2026-12-10", hours: 1.5 },
  months: [{ month: "2026-12", flights: 2, hours: 3.5 }],
  days: [
    { date: "2026-12-29", flights: 2, hours: 3.5 },
    { date: "2026-12-30", flights: 0, hours: 0 },
  ],
  departure_hours: Array.from({ length: 24 }, (_, hour) => (hour === 8 ? 2 : 0)),
};

// Recharts needs it and jsdom has none.
window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

function renderPage(body: object, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })),
  );
  const store = configureStore({
    reducer: { [oryxOpsApi.reducerPath]: oryxOpsApi.reducer },
    middleware: (getDefault) => getDefault().concat(oryxOpsApi.middleware),
  });
  render(
    <Provider store={store}>
      <MyStatistics />
    </Provider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("My Statistics", () => {
  it("shows the most flown routes and aircraft", async () => {
    renderPage(figures);
    const routes = await screen.findByRole("region", { name: "Top routes" });
    expect(within(routes).getByText("1 to EGLL, 2 to OTHH")).toBeTruthy();
    const aircraft = screen.getByRole("region", { name: "Top aircraft" });
    expect(within(aircraft).getByText("Airbus A359")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Top registrations" })).toBeNull();
  });

  it("shows each day of activity", async () => {
    renderPage(figures);
    expect(await screen.findByRole("button", { name: "2026-12-29: 2 flights, 3.5 h" })).toBeTruthy();
    expect(screen.getByText("1 active days, best streak 1")).toBeTruthy();
  });

  it("says when there are no Live Fleet flights", async () => {
    renderPage({ ...figures, flights: 0 });
    expect(await screen.findByText("No Live Fleet flights in this period.")).toBeTruthy();
  });

  it("says when the account is not linked", async () => {
    renderPage({ linked: false });
    expect(await screen.findByText(/not linked/)).toBeTruthy();
  });

  it("warns when the flight log is incomplete", async () => {
    renderPage({ ...figures, complete: false });
    expect(await screen.findByText(/figures may be low/)).toBeTruthy();
  });

  it("reports a failed load", async () => {
    renderPage({ detail: "x" }, 500);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
