import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import authReducer from "../../store/slices/authSlice";
import SsoCallback from "../../pages/SsoCallback";
import Login from "../../pages/Login";
import { signOut, ssoErrorMessage } from "../sso";

const config = {
  enabled: true,
  logout_url: "https://auth.example.test/logout",
  post_logout_redirect_uri: "https://ops.example.test/",
};
const assign = vi.fn();

function stubConfig(body: object) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(body))));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  assign.mockReset();
  vi.stubGlobal("location", { ...window.location, assign });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderCallback(entry: string) {
  const store = configureStore({ reducer: { auth: authReducer } });
  render(
    <StrictMode>
      <Provider store={store}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/auth/sso" element={<SsoCallback />} />
            <Route path="/" element={<p>home</p>} />
            <Route path="/login" element={<p>login page</p>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    </StrictMode>,
  );
  return store;
}

describe("SsoCallback", () => {
  it("stores the session when this tab started the sign-in", async () => {
    sessionStorage.setItem("sso_pending", "1");
    const store = renderCallback("/auth/sso#token=abc&id_token=def");
    expect(await screen.findByText("home")).toBeInTheDocument();
    expect(store.getState().auth.token).toBe("abc");
    expect(localStorage.getItem("token")).toBe("abc");
    expect(localStorage.getItem("sso_id_token")).toBe("def");
    expect(sessionStorage.getItem("sso_pending")).toBeNull();
  });

  it("ignores a token from a link this tab did not start", async () => {
    const store = renderCallback("/auth/sso#token=attacker");
    expect(await screen.findByText("login page")).toBeInTheDocument();
    expect(store.getState().auth.token).toBeNull();
    expect(localStorage.getItem("token")).toBeNull();
  });
});

function renderLogin(entry = "/login") {
  const store = configureStore({ reducer: { auth: authReducer } });
  render(
    <StrictMode>
      <Provider store={store}>
        <MemoryRouter initialEntries={[entry]}>
          <Login />
        </MemoryRouter>
      </Provider>
    </StrictMode>,
  );
}

describe("Login", () => {
  it("goes straight to the central sign-in with no form", async () => {
    stubConfig(config);
    renderLogin();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/api/auth/sso/login"));
    expect(assign).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("sso_pending")).toBe("1");
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
  });

  it.each([
    ["/login?sso_error=inactive", /not active/i],
    ["/login?signed_out=1", /signed out/i],
  ])("waits for a click on %s", async (entry, message) => {
    stubConfig(config);
    renderLogin(entry);
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /sign in again/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/api/auth/sso/login"));
  });

  it("does not loop when a fresh session was rejected", () => {
    stubConfig(config);
    sessionStorage.setItem("sso_completed_at", String(Date.now()));
    renderLogin();
    expect(screen.getByRole("button", { name: /sign in again/i })).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it("explains when sign-in is not configured", async () => {
    stubConfig({ ...config, enabled: false });
    renderLogin();
    expect(await screen.findByText(/unavailable/i)).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("Login without a connection", () => {
  it("says so instead of blaming the sign-in service", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderLogin();
    expect(await screen.findByText(/you are offline/i)).toBeInTheDocument();
    expect(screen.queryByText(/unavailable/i)).not.toBeInTheDocument();
    onLine.mockRestore();
  });
});

describe("signOut", () => {
  it("clears the session and signs out centrally", async () => {
    stubConfig(config);
    localStorage.setItem("token", "abc");
    localStorage.setItem("sso_id_token", "id-123");
    await signOut();
    const url = new URL(assign.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe(config.logout_url);
    expect(url.searchParams.get("id_token_hint")).toBe("id-123");
    expect(url.searchParams.get("post_logout_redirect_uri")).toBe(config.post_logout_redirect_uri);
    expect(localStorage.getItem("token")).toBeNull();
    expect(localStorage.getItem("sso_id_token")).toBeNull();
  });

  it("stays signed out if the identity service details are unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    localStorage.setItem("token", "abc");
    await signOut();
    expect(assign).toHaveBeenCalledWith("/login?signed_out=1");
    expect(localStorage.getItem("token")).toBeNull();
  });
});

describe("ssoErrorMessage", () => {
  it("maps codes to readable text", () => {
    expect(ssoErrorMessage("inactive")).toMatch(/not active/i);
    expect(ssoErrorMessage("anything-else")).toMatch(/failed/i);
    expect(ssoErrorMessage(null)).toBeNull();
  });
});
