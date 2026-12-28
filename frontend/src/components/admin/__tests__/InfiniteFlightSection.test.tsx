import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";

import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import IFCallback from "@/pages/IFCallback";
import InfiniteFlightSection from "../InfiniteFlightSection";

const admin = (pilot_id: number, callsign: string, extra = {}) => ({
  pilot_id,
  callsign,
  name: "Admin",
  is_valid: true,
  is_pending: false,
  invalid_reason: null,
  expires_at: "2026-12-28T14:30:00Z",
  updated_at: "2026-12-28T14:00:00Z",
  cooldown_until: null,
  requests_last_minute: 0,
  ...extra,
});

const status = (admins: unknown[], extra = {}) => ({
  you: 1,
  valid_admins: 1,
  effective_rpm_limit: 20,
  requests_last_minute: 7,
  admins,
  ...extra,
});

function backend(body: unknown, code = 200) {
  const fetchMock = vi.fn(async (input: Request) => {
    const path = new URL(input.url).pathname;
    const data = path.endsWith("/login")
      ? { authorization_url: "https://if.example/authorize" }
      : path.endsWith("/callback")
        ? { connected: true }
        : body;
    return new Response(JSON.stringify(data), {
      status: path.endsWith("/status") ? code : 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function show(node: React.ReactNode, url = "/") {
  const store = configureStore({
    reducer: { [oryxOpsApi.reducerPath]: oryxOpsApi.reducer },
    middleware: (defaults) => defaults().concat(oryxOpsApi.middleware),
  });
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[url]}>{node}</MemoryRouter>
    </Provider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("Infinite Flight section of Settings", () => {
  it("lists who is signed in and the rate limit in use", async () => {
    backend(status([admin(1, "QRV001"), admin(2, "QRV002", { is_pending: true })]));
    show(<InfiniteFlightSection />);

    expect(await screen.findByText("QRV001")).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(screen.getByText("Waiting for login")).toBeInTheDocument();
    expect(screen.getByText("7 of 20")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sign in|connect/i })).not.toBeInTheDocument();
  });

  it("lets me sign in again when my own login broke, and warns when nobody works", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    backend(status([admin(1, "QRV001", { is_valid: false, invalid_reason: "invalid_grant" })], { valid_admins: 0 }));
    show(<InfiniteFlightSection />);

    expect(await screen.findByText("Login needed")).toBeInTheDocument();
    expect(screen.getByText("invalid_grant")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Nobody has a working login");
    fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://if.example/authorize"));
  });

  it("offers to connect when I have no login yet", async () => {
    backend(status([admin(2, "QRV002")]));
    show(<InfiniteFlightSection />);

    expect(await screen.findByRole("button", { name: "Connect my account" })).toBeInTheDocument();
  });

  it("shows why the list cannot be read", async () => {
    backend({ detail: "OryxGate does not let OryxOps handle logins yet." }, 502);
    show(<InfiniteFlightSection />);

    expect(await screen.findByRole("alert")).toHaveTextContent("does not let OryxOps");
  });
});

describe("Infinite Flight callback", () => {
  it("sends the code once and says it worked", async () => {
    const fetchMock = backend(status([]));
    show(<IFCallback />, "/?code=abc&state=xyz");

    expect(await screen.findByText("Signed in to Infinite Flight")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports a refused login without calling the server", async () => {
    const fetchMock = backend(status([]));
    show(<IFCallback />, "/?error=access_denied");

    expect(await screen.findByRole("alert")).toHaveTextContent("access_denied");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
