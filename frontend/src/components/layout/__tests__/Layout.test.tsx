import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import authReducer from "../../../store/slices/authSlice";
import type { AuthUser } from "../../../types/auth";
import Layout from "../Layout";

vi.mock("../../../api/client", () => ({
  api: {
    get: vi.fn().mockResolvedValue({ pending_approvals: 0 }),
    post: vi.fn(),
  },
}));

const PILOT_NAV = [
  ["My Scheduled Flights", "/"],
  ["Available Fleet", "/fleet"],
  ["Live Fleet", "/live-fleet"],
  ["Fleet Tracker", "/tracker"],
  ["My Statistics", "/statistics"],
  ["Cargo", "/cargo"],
  ["Cargo Map", "/cargo/map"],
];
const STAFF_NAV = [
  ...PILOT_NAV,
  ["Cargo Admin", "/cargo/admin"],
  ["Operations Board", "/staff/ops"],
  ["Schedule Planner", "/staff/planner"],
  ["Route Map", "/staff/route-map"],
  ["Route Analytics", "/staff/analytics/routes"],
  ["Pilot Activity", "/staff/analytics/pilots"],
  ["Aircraft Utilisation", "/staff/analytics/aircraft"],
  ["Guard Console", "/admin/track"],
];
const ADMIN_NAV = [...STAFF_NAV, ["Settings", "/admin/settings"]];

const pilot: AuthUser = { id: 1, callsign: "QRV123", name: "Test Pilot", has_pilot_access: true };

function renderLayout({ user = pilot, path = "/" }: { user?: AuthUser; path?: string } = {}) {
  const store = configureStore({
    reducer: { auth: authReducer },
    preloadedState: { auth: { user, token: "t", loading: false, error: null } },
  });
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="*" element={<p>page content</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
}

const desktopNav = () => screen.getByRole("navigation", { name: "Primary" });
const navEntries = (nav: HTMLElement) =>
  within(nav)
    .queryAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);

async function openDrawer() {
  fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
  return screen.findByRole("dialog", { name: "Navigation" });
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});

afterEach(() => {
  document.documentElement.classList.remove("dark");
});

describe("Layout scrolling", () => {
  it("keeps positioned content inside the one scroll area", () => {
    renderLayout();
    // Without `relative`, hidden screen-reader text scrolls the whole page as well.
    expect(screen.getByRole("main").parentElement).toHaveClass("relative", "overflow-y-auto");
  });
});

describe("Layout top bar", () => {
  it("has no currency switch", () => {
    renderLayout();
    expect(screen.queryByTitle("Switch Currency")).not.toBeInTheDocument();
    expect(screen.queryByText(/QAR$|USD/)).not.toBeInTheDocument();
  });
});

describe("Layout without a connection", () => {
  it("says so in the top bar while the page stays", () => {
    renderLayout();
    expect(screen.queryByText("You are offline")).not.toBeInTheDocument();
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event("offline")));
    expect(screen.getByRole("status")).toHaveTextContent("You are offline");
    expect(screen.getByText("page content")).toBeInTheDocument();
    onLine.mockRestore();
    act(() => void window.dispatchEvent(new Event("online")));
    expect(screen.queryByText("You are offline")).not.toBeInTheDocument();
  });
});

describe("Layout desktop navigation", () => {
  it("shows pilots only the pilot routes, each with an icon", () => {
    renderLayout();
    expect(navEntries(desktopNav())).toEqual(PILOT_NAV);
    for (const link of within(desktopNav()).getAllByRole("link")) {
      expect(link.querySelector("svg.remixicon")).toBeInTheDocument();
    }
  });

  it.each([{ is_admin: true }, { is_executive: true }, { is_staff: true }])(
    "adds the Guard Console and Cargo Admin for staff (%o)",
    (role) => {
      renderLayout({ user: { ...pilot, ...role } });
      expect(navEntries(desktopNav())).toEqual("is_staff" in role ? STAFF_NAV : ADMIN_NAV);
    },
  );

  it("labels the Staff Operations group and hides the label when collapsed", () => {
    renderLayout({ user: { ...pilot, is_staff: true } });
    expect(within(desktopNav()).getByText("Staff Operations")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.queryByText("Staff Operations")).not.toBeInTheDocument();
    expect(within(desktopNav()).getByRole("link", { name: "Operations Board" })).toBeInTheDocument();
  });

  it("shows no portal routes to users without pilot access", () => {
    renderLayout({ user: { id: 9, callsign: "QRV999", name: "Trainee", has_pilot_access: false } });
    expect(navEntries(desktopNav())).toEqual([]);
  });

  it.each([
    ["/", "My Scheduled Flights"],
    ["/fleet", "Available Fleet"],
    ["/fleet/12", "Available Fleet"],
    ["/live-fleet", "Live Fleet"],
    ["/staff/ops", "Operations Board"],
    ["/admin/track", "Guard Console"],
  ])("marks only the matching item active on %s", (path, label) => {
    renderLayout({ user: { ...pilot, is_admin: true }, path });
    const active = within(desktopNav())
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page");
    expect(active.map((link) => link.textContent)).toEqual([label]);
    expect(active[0]).toHaveClass("bg-primary", "text-primary-foreground");
  });

  it("collapses to an icon rail that keeps accessible names and is remembered", () => {
    renderLayout();
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(within(desktopNav()).getByRole("link", { name: "Available Fleet" })).toBeInTheDocument();
    expect(localStorage.getItem("sidebar_collapsed")).toBe("true");
  });
});

describe("Layout mobile drawer", () => {
  it("is closed until opened, then lists the same routes as desktop", async () => {
    renderLayout({ user: { ...pilot, is_admin: true } });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const drawer = await openDrawer();
    expect(navEntries(within(drawer).getByRole("navigation"))).toEqual(ADMIN_NAV);
  });

  it("keeps labels visible even when the desktop sidebar is collapsed", async () => {
    localStorage.setItem("sidebar_collapsed", "true");
    renderLayout();
    const drawer = await openDrawer();
    expect(within(drawer).getByText("My Scheduled Flights")).not.toHaveClass("sr-only");
  });

  it("closes after navigating and activates the chosen route", async () => {
    renderLayout();
    const drawer = await openDrawer();
    fireEvent.click(within(drawer).getByRole("link", { name: "Live Fleet" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(desktopNav()).getByRole("link", { name: "Live Fleet" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    renderLayout();
    const drawer = await openDrawer();
    fireEvent.keyDown(drawer, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open navigation" })).toHaveFocus(),
    );
  });

  it("closes when the viewport grows to desktop width", async () => {
    renderLayout();
    await openDrawer();
    vi.stubGlobal("innerWidth", 1280);
    fireEvent(window, new Event("resize"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    vi.unstubAllGlobals();
  });
});

describe("Layout theme toggle", () => {
  it("switches between light and dark and persists the choice", () => {
    renderLayout();
    expect(document.documentElement).not.toHaveClass("dark");

    fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(localStorage.getItem("theme")).toBe("dark");

    fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
    expect(document.documentElement).not.toHaveClass("dark");
    expect(localStorage.getItem("theme")).toBe("light");
  });

  it("restores a saved dark theme", () => {
    localStorage.setItem("theme", "dark");
    renderLayout();
    expect(document.documentElement).toHaveClass("dark");
    expect(screen.getByRole("button", { name: "Switch to light mode" })).toBeInTheDocument();
  });
});
