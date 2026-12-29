import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, useLocation } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import authReducer from "../store/slices/authSlice";
import aircraftReducer from "../store/slices/aircraftSlice";
import pilotReducer from "../store/slices/pilotSlice";
import { CurrencyProvider } from "../hooks/useCurrency";
import { api, ApiError } from "../api/client";
import App from "../App";
import { oryxOpsApi } from "../store/api/oryxOpsApi";

vi.mock("../api/client", async (original) => ({
  ApiError: (await original<typeof import("../api/client")>()).ApiError,
  BASE_URL: "/api",
  api: { get: vi.fn(), post: vi.fn() },
}));
vi.mock("../pages/Dashboard", () => ({ default: () => <p>dashboard page</p> }));
vi.mock("../pages/LiveTracker", () => ({ default: () => <p>guard console page</p> }));
vi.mock("../pages/Login", () => ({ default: () => <p>login page</p> }));

const pilot = { callsign: "QRV123", has_pilot_access: true };
const staff = { ...pilot, is_admin: true };
const noAccess = { callsign: "QRV999", has_pilot_access: false };

const airframe = {
  id: 12,
  registration: "A7-ANA",
  aircraft_type_id: 1,
  aircraft_type_name: "A350-1000",
  status: "parked",
  if_organization_aircraft_id: "if-12",
  history: [],
};

function Path() {
  return <output aria-label="path">{useLocation().pathname}</output>;
}

/** An error as `user` is what loading the pilot fails with. */
function renderApp(path: string, user: object | null) {
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === "/auth/me") {
      if (user instanceof Error) throw user;
      return user;
    }
    if (/^\/aircraft\/\d+$/.test(url)) return airframe;
    if (url === "/schedules/pending-notifications") return {};
    return [];
  });
  const store = configureStore({
    reducer: {
      auth: authReducer,
      aircraft: aircraftReducer,
      pilot: pilotReducer,
      [oryxOpsApi.reducerPath]: oryxOpsApi.reducer,
    },
    middleware: (getDefault) => getDefault().concat(oryxOpsApi.middleware),
    preloadedState: {
      auth: { user: null, token: user ? "t" : null, loading: false, error: null },
    },
  });
  render(
    <Provider store={store}>
      <CurrencyProvider>
        <MemoryRouter initialEntries={[path]}>
          <App />
          <Path />
        </MemoryRouter>
      </CurrencyProvider>
    </Provider>,
  );
}

const currentPath = () => screen.getByLabelText("path").textContent;

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("App route access", () => {
  it.each([
    "/shop",
    "/efb",
    "/efb/checklist",
    "/efb/weather",
    "/efb/aircraft",
    "/efb/charts",
    "/efb/settings",
    "/efb/unknown/deep",
  ])("redirects legacy %s to My Scheduled Flights", async (path) => {
    renderApp(path, pilot);
    expect(await screen.findByText("dashboard page")).toBeInTheDocument();
    expect(currentPath()).toBe("/");
  });

  it("sends signed-out visitors on /efb to login", async () => {
    renderApp("/efb", null);
    expect(await screen.findByText("login page")).toBeInTheDocument();
  });

  it("lets pilots open the fleet list without staff sync controls", async () => {
    renderApp("/fleet", pilot);
    expect(await screen.findByRole("heading", { level: 1, name: /fleet/i })).toBeInTheDocument();
    expect(currentPath()).toBe("/fleet");
    expect(screen.queryByRole("button", { name: /sync/i })).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith("/infinite-flight/aircraft/fleet-status");
  });

  it("lets pilots open an aircraft without staff sync controls", async () => {
    renderApp("/fleet/12", pilot);
    expect(await screen.findByRole("heading", { name: "A7-ANA" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sync/i })).not.toBeInTheDocument();
  });

  it("keeps sync controls for staff", async () => {
    renderApp("/fleet/12", staff);
    expect(await screen.findByRole("button", { name: /sync/i })).toBeInTheDocument();
  });

  it.each(["/", "/efb", "/fleet", "/fleet/12", "/admin/track"])(
    "shows an access notice instead of looping for users without pilot access on %s",
    async (path) => {
      renderApp(path, noAccess);
      expect(
        await screen.findByRole("heading", { name: "Pilot access required" }),
      ).toBeInTheDocument();
      expect(screen.queryByText("dashboard page")).not.toBeInTheDocument();
    },
  );

  it("sends pilots away from the staff Guard Console", async () => {
    renderApp("/admin/track", pilot);
    expect(await screen.findByText("dashboard page")).toBeInTheDocument();
    expect(currentPath()).toBe("/");
  });

  it("opens the Guard Console for staff", async () => {
    renderApp("/admin/track", staff);
    expect(await screen.findByText("guard console page")).toBeInTheDocument();
  });
});

describe("App without a connection", () => {
  const online = (value: boolean) => vi.spyOn(navigator, "onLine", "get").mockReturnValue(value);
  const noAnswer = new Error("Unable to reach the server.");

  beforeEach(() => localStorage.setItem("token", "t"));
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.classList.remove("dark");
  });

  it("shows the offline state, keeps the session and continues once connected", async () => {
    online(false);
    localStorage.setItem("theme", "dark");
    renderApp("/", noAnswer);
    expect(await screen.findByRole("heading", { name: "You are offline" })).toBeInTheDocument();
    expect(document.documentElement).toHaveClass("dark");
    expect(localStorage.getItem("token")).toBe("t");

    vi.mocked(api.get).mockResolvedValue(pilot);
    online(true);
    act(() => void window.dispatchEvent(new Event("online")));
    expect(await screen.findByText("dashboard page")).toBeInTheDocument();
  });

  it("says when the server does not answer, and retries", async () => {
    online(true);
    renderApp("/", noAnswer);
    expect(
      await screen.findByRole("heading", { name: "OryxOps could not be reached" }),
    ).toBeInTheDocument();

    vi.mocked(api.get).mockResolvedValue(pilot);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("dashboard page")).toBeInTheDocument();
  });

  it("still signs out when the server refuses the session", async () => {
    renderApp("/", new ApiError("Inactive", 403));
    expect(await screen.findByText("login page")).toBeInTheDocument();
    expect(localStorage.getItem("token")).toBeNull();
  });
});
