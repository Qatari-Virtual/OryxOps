import { api, BASE_URL } from "../api/client";

export const SSO_PENDING_KEY = "sso_pending";
export const SSO_ID_TOKEN_KEY = "sso_id_token";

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

/** End the central session too, for sessions that came from SSO. */
export async function endSsoSession(idToken: string | null): Promise<void> {
  if (!idToken) return;
  try {
    const config = await getSsoConfig();
    if (!config.logout_url || !config.post_logout_redirect_uri) return;
    const query = new URLSearchParams({
      id_token_hint: idToken,
      post_logout_redirect_uri: config.post_logout_redirect_uri,
    });
    window.location.assign(`${config.logout_url}?${query}`);
  } catch (err) {
    console.warn("Could not sign out of Qatari Virtual:", err);
  }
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
