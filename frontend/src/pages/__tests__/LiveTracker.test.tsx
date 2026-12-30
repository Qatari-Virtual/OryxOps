import { configureStore } from "@reduxjs/toolkit";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LiveTracker from "../LiveTracker";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const alert = (extra: object) => ({
  alert_id: "tod:sched-1",
  alert_type: "stopped_at_tod",
  aircraft_id: "if-1",
  registration: "A7-BAB",
  pilot_id: 7,
  pilot_callsign: "QRV777",
  status: "StoppedAlert",
  escalates_at: inMinutes(12),
  seconds_remaining: 720,
  last_reminded_at: null,
  ...extra,
});

const STOPPED = () => alert({});
const TAKEOFF = () =>
  alert({
    alert_id: "takeoff:sched-2",
    alert_type: "takeoff_deadline_expired",
    registration: "A7-ANG",
    pilot_callsign: "QRV888",
    status: "TakeoffDeadline",
    escalates_at: inMinutes(90),
    seconds_remaining: 5400,
  });

type Reply = { status: number; body: object };

let alerts: object[];
let listStatus: number;
let remind: () => Reply;
let release: () => Reply;
let posts: string[];

beforeEach(() => {
  alerts = [STOPPED(), TAKEOFF()];
  listStatus = 200;
  posts = [];
  remind = () => {
    const now = new Date().toISOString();
    alerts = alerts.map((item) => ({ ...item, last_reminded_at: now }));
    return { status: 200, body: { alert_id: "x", sent: true, reminded_at: now, cooldown_seconds: 600 } };
  };
  release = () => {
    alerts = alerts.slice(1);
    return { status: 200, body: { alert_id: "x", registration: "A7-BAB", status: "AVAILABLE" } };
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const path = decodeURIComponent(new URL(request.url).pathname);
      let reply: Reply = { status: listStatus, body: { count: alerts.length, alerts } };
      if (request.method === "POST") {
        posts.push(path);
        reply = path.endsWith("/remind") ? remind() : release();
      }
      return new Response(JSON.stringify(reply.body), {
        status: reply.status,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderPage() {
  const store = configureStore({
    reducer: { [oryxOpsApi.reducerPath]: oryxOpsApi.reducer },
    middleware: (getDefault) => getDefault().concat(oryxOpsApi.middleware),
  });
  render(
    <Provider store={store}>
      <LiveTracker />
    </Provider>,
  );
}

const card = (registration: string) => screen.findByRole("article", { name: registration });
const shown = () => screen.queryAllByRole("article").map((item) => item.getAttribute("aria-label"));
const reminder = (item: HTMLElement) => within(item).getByRole("button", { name: /remind/i });

async function hold(item: HTMLElement, ms: number) {
  const button = within(item).getByRole("button", { name: /hold to force release/i });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fireEvent.pointerDown(button);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  fireEvent.pointerUp(button);
  vi.useRealTimers();
}

describe("Guard Console", () => {
  it("lists both kinds of alert with pilot and countdown", async () => {
    renderPage();
    const stopped = await card("A7-BAB");
    expect(within(stopped).getByText(/QRV777/)).toBeInTheDocument();
    expect(within(stopped).getByRole("timer")).toHaveTextContent(/^1[12]:\d\d$/);

    const takeoff = await card("A7-ANG");
    expect(within(takeoff).getByText(/QRV888/)).toBeInTheDocument();
    expect(within(takeoff).getByText("TAKEOFF DEADLINE")).toBeInTheDocument();
    expect(within(takeoff).getByRole("timer")).toHaveTextContent(/^01:(29|30):\d\d$/);
  });

  it("lists stopped flights first and without a countdown that is not there", async () => {
    alerts = [TAKEOFF(), { ...STOPPED(), escalates_at: null, seconds_remaining: 0 }];
    renderPage();
    const stopped = await card("A7-BAB");
    expect(shown()).toEqual(["A7-BAB", "A7-ANG"]);
    expect(within(stopped).queryByRole("timer")).not.toBeInTheDocument();
    expect(within(stopped).queryByText(/escalation time/i)).not.toBeInTheDocument();
    expect(within(stopped).getByRole("button", { name: /hold to force release/i })).toBeEnabled();
    expect(within(await card("A7-ANG")).getByRole("timer")).toBeInTheDocument();
  });

  it("filters by kind of alert", async () => {
    renderPage();
    await card("A7-BAB");
    const pick = (name: RegExp) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });

    pick(/Stopped at TOD/);
    expect(shown()).toEqual(["A7-BAB"]);
    pick(/^Takeoff Expiry/);
    expect(shown()).toEqual(["A7-ANG"]);
    pick(/All Alerts/);
    expect(shown()).toEqual(["A7-BAB", "A7-ANG"]);
  });

  it("sends a reminder, then waits out the cooldown", async () => {
    renderPage();
    const item = await card("A7-BAB");
    fireEvent.click(reminder(item));

    expect(await within(item).findByText("Discord reminder sent for A7-BAB.")).toBeInTheDocument();
    expect(posts).toEqual(["/api/v1/guards/tod:sched-1/remind"]);
    await waitFor(() => expect(reminder(item)).toBeDisabled());
    expect(reminder(item)).toHaveTextContent(/Remind again in (10:00|09:\d\d)/);
  });

  it("starts in the cooldown when someone else just sent a reminder", async () => {
    alerts = [{ ...STOPPED(), last_reminded_at: inMinutes(-4) }, { ...TAKEOFF(), last_reminded_at: inMinutes(-11) }];
    renderPage();
    const recent = reminder(await card("A7-BAB"));
    expect(recent).toBeDisabled();
    expect(recent).toHaveTextContent(/0[56]:\d\d/);
    expect(reminder(await card("A7-ANG"))).toBeEnabled();
  });

  it("explains a 429, and does not say the reminder was sent", async () => {
    remind = () => ({ status: 429, body: { detail: "Reminder cooldown active" } });
    renderPage();
    const item = await card("A7-BAB");
    fireEvent.click(reminder(item));
    expect(await within(item).findByText(/already sent in the last 10 minutes/i)).toBeInTheDocument();
    expect(within(item).queryByText(/reminder sent for/i)).not.toBeInTheDocument();
  });

  it("shows why a reminder failed and allows another try", async () => {
    remind = () => ({ status: 502, body: { detail: "Discord reminder delivery failed" } });
    renderPage();
    const item = await card("A7-BAB");
    fireEvent.click(reminder(item));
    expect(await within(item).findByText("Discord reminder delivery failed")).toBeInTheDocument();
    expect(reminder(item)).toBeEnabled();
  });

  it("does not release before the full 1.5 second hold", async () => {
    renderPage();
    await hold(await card("A7-BAB"), 1400);
    expect(posts).toEqual([]);
    expect(shown()).toEqual(["A7-BAB", "A7-ANG"]);
  });

  it("releases after the hold and drops the resolved alert", async () => {
    renderPage();
    await hold(await card("A7-BAB"), 1500);
    await waitFor(() => expect(shown()).toEqual(["A7-ANG"]));
    expect(posts).toEqual(["/api/v1/guards/tod:sched-1/force-release"]);
    expect(screen.getByText("A7-BAB has been released.")).toBeInTheDocument();
  });

  it("keeps the alert and never says released when the server refuses", async () => {
    release = () => ({ status: 502, body: { detail: "OryxGate is unreachable" } });
    renderPage();
    const item = await card("A7-BAB");
    await hold(item, 1500);
    expect(await within(item).findByText("OryxGate is unreachable")).toBeInTheDocument();
    expect(within(item).getByRole("button", { name: /hold to force release/i })).toBeEnabled();
    expect(screen.queryByText(/has been released/i)).not.toBeInTheDocument();
  });

  it("says when there is nothing to do", async () => {
    alerts = [];
    renderPage();
    expect(await screen.findByText("No active alerts")).toBeInTheDocument();
  });

  it("offers a retry when the alerts cannot be loaded", async () => {
    listStatus = 500;
    renderPage();
    const retry = await screen.findByRole("button", { name: "Retry" });
    listStatus = 200;
    fireEvent.click(retry);
    expect(await card("A7-BAB")).toBeInTheDocument();
  });
});
