import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import authReducer from "../../store/slices/authSlice";
import SsoCallback from "../../pages/SsoCallback";
import SsoButton from "../../components/SsoButton";
import { endSsoSession, ssoErrorMessage } from "../sso";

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

describe("SsoButton", () => {
  it("starts sign-in and marks this tab", async () => {
    stubConfig(config);
    render(<SsoButton />);
    fireEvent.click(await screen.findByRole("button", { name: /sign in with qatari virtual/i }));
    expect(sessionStorage.getItem("sso_pending")).toBe("1");
    expect(assign).toHaveBeenCalledWith("/api/auth/sso/login");
  });

  it("is hidden when SSO is not configured", async () => {
    stubConfig({ ...config, enabled: false });
    render(<SsoButton />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("endSsoSession", () => {
  it("signs out of the identity service", async () => {
    stubConfig(config);
    await endSsoSession("id-123");
    const url = new URL(assign.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe(config.logout_url);
    expect(url.searchParams.get("id_token_hint")).toBe("id-123");
    expect(url.searchParams.get("post_logout_redirect_uri")).toBe(config.post_logout_redirect_uri);
  });

  it("does nothing for password sessions", async () => {
    stubConfig(config);
    await endSsoSession(null);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("ssoErrorMessage", () => {
  it("maps codes to readable text", () => {
    expect(ssoErrorMessage("inactive")).toMatch(/not active/i);
    expect(ssoErrorMessage("anything-else")).toMatch(/failed/i);
    expect(ssoErrorMessage(null)).toBeNull();
  });
});
