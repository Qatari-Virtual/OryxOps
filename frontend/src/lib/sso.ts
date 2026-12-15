import { api, BASE_URL } from "../api/client";

export const SSO_PENDING_KEY = "sso_pending";
export const SSO_ID_TOKEN_KEY = "sso_id_token";
export const SSO_COMPLETED_KEY = "sso_completed_at";

/** A sign-in this recent that did not stick would loop if retried automatically. */
export function isFreshSsoSession(): boolean {
  const at = Number(sessionStorage.getItem(SSO_COMPLETED_KEY));
  return at > 0 && Date.now() - at < 30_000;
}

export interface SsoConfig {
  enabled: boolean;
  logout_url: string | null;
  post_logout_redirect_uri: string | null;
}

export const getSsoConfig = () => api.get<SsoConfig>("/auth/sso/config");

export function startSsoLogin(): void {
  // Proves to /auth/sso that this tab asked for the token it receives.
  sessionStorage.setItem(SSO_PENDING_KEY, "1");
  window.location.assign(`${BASE_URL}/auth/sso/login`);
}

/**
 * Clear the OryxOps session and end the central one. This leaves the page, so no
 * Redux update is needed; updating it first would start a new sign-in.
 */
export async function signOut(): Promise<void> {
  const idToken = localStorage.getItem(SSO_ID_TOKEN_KEY);
  let target = "/login?signed_out=1";
  try {
    const config = await getSsoConfig();
    if (config.logout_url && config.post_logout_redirect_uri) {
      const query = new URLSearchParams({
        post_logout_redirect_uri: config.post_logout_redirect_uri,
      });
      if (idToken) query.set("id_token_hint", idToken);
      target = `${config.logout_url}?${query}`;
    }
  } catch (err) {
    console.warn("Could not sign out of Qatari Virtual:", err);
  }
  localStorage.removeItem("token");
  localStorage.removeItem(SSO_ID_TOKEN_KEY);
  sessionStorage.removeItem(SSO_COMPLETED_KEY);
  window.location.assign(target);
}

const ERRORS: Record<string, string> = {
  denied: "Sign-in was cancelled.",
  expired: "The sign-in request expired. Please try again.",
  inactive: "Your pilot account is not active. Open a ticket in the Discord server.",
  failed: "Sign-in with Qatari Virtual failed. Please try again.",
};

export function ssoErrorMessage(code: string | null): string | null {
  if (!code) return null;
  return ERRORS[code] ?? ERRORS.failed;
}
