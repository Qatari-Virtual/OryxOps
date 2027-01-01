import { configureStore } from "@reduxjs/toolkit";
import { render, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, describe, expect, it, vi } from "vitest";

import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import MyStatistics from "../MyStatistics";

const figures = {
  flights: 3,
  credited_hours: 5.5,
  average_hours: 1.8,
  fuel_used: 12000,
  airports: 2,
  routes: 2,
  top_routes: [{ departure: "OTHH", arrival: "EGLL", flights: 3, return_flights: 2 }],
  top_aircraft: [{ name: "Airbus A359", flights: 3 }],
  top_airports: [{ name: "OTHH", flights: 3 }],
  top_registrations: [],
  longest: { departure: "EGLL", arrival: "OTHH", date: "2026-12-12", hours: 2 },
  shortest: { departure: "OTHH", arrival: "EGLL", date: "2026-12-10", hours: 1.5 },
  months: [{ month: "2026-12", flights: 2, credited_hours: 3.5 }],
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

  it("says when there are no approved flights", async () => {
    renderPage({ ...figures, flights: 0 });
    expect(await screen.findByText("No approved flights in this period.")).toBeTruthy();
  });

  it("reports a failed load", async () => {
    renderPage({ detail: "x" }, 500);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
