# Sign In With Qatari Virtual (SSO)

Pilots sign in to OryxOps only through `https://auth.qatarivirtual.com` using OpenID Connect (authorization code flow with PKCE). It is the shared sign-in for Qatari Virtual apps. OryxOps has no password form and no password endpoint.

## Flow

1. A visitor without a session is sent to `/login`, which shows no form. It asks `GET /api/auth/sso/config` and, when `enabled` is true, goes on immediately.
2. It sets `sessionStorage.sso_pending` and opens `GET /api/auth/sso/login`.
3. The backend creates `state`, `nonce` and the PKCE verifier, keeps them in a signed `HttpOnly`, `SameSite=Lax` cookie (10 minutes, `Secure` on HTTPS) and redirects to `/oauth/authorize`.
4. `GET /api/auth/sso/callback` checks `state`, exchanges the code, verifies the ID token (RS256 via JWKS, `iss`, `aud`, `exp`, `nonce`) and loads the pilot by `int(sub)`. Only `pilots.status = 1` is accepted.
5. The backend issues the normal OryxOps JWT (default 8 hours) and redirects to `{SSO_FRONTEND_URL}/auth/sso#token=...&id_token=...`. Tokens travel in the URL fragment, never the query string.
6. The `/auth/sso` page accepts the fragment only if `sso_pending` is set in this tab, so a crafted link cannot sign a visitor in as someone else. It stores the tokens and opens `/`.

Roles and permissions are not taken from the ID token; `GET /api/auth/me` reads them from the database as before.

## Errors

The callback redirects to `{SSO_FRONTEND_URL}/login?sso_error=<code>` and that page shows a message with a **Sign in again** button instead of redirecting.

| Code | Cause |
| :--- | :--- |
| `denied` | The identity service returned an `error` parameter |
| `expired` | Missing or expired flow cookie, or `state` mismatch |
| `failed` | Code exchange or ID token verification failed |
| `inactive` | Unknown pilot, or `status` is not 1 |

## When `/login` does not redirect

To avoid redirect loops it stops and shows a message with a button when:

- the URL has `sso_error` or `signed_out`;
- SSO is not configured or the API cannot be reached;
- a sign-in completed in this tab less than 30 seconds ago, which means the new session was rejected.

## Sign out

Signing out clears the OryxOps session and opens `/logout` on the identity service with `post_logout_redirect_uri={SSO_FRONTEND_URL}/` and, when known, `id_token_hint`. Returning from there leads to the central sign-in form. If the identity service details cannot be fetched, the pilot lands on `/login?signed_out=1`. An expired session does not end the central session, so the pilot is signed back in without a password.

## Configuration (backend `.env`)

| Variable | Required | Meaning |
| :--- | :--- | :--- |
| `SSO_ISSUER` | No | Defaults to `https://auth.qatarivirtual.com` |
| `SSO_CLIENT_ID` | Yes | Registered client ID |
| `SSO_CLIENT_SECRET` | Yes | Client secret (backend only) |
| `SSO_REDIRECT_URI` | Yes | Exactly as registered, ends in `/api/auth/sso/callback` |
| `SSO_FRONTEND_URL` | Yes | Web app origin, no trailing slash |
| `SSO_SESSION_MINUTES` | No | Defaults to 480 |

Until all required values are set, the SSO routes return 404 and nobody can sign in. The frontend needs no new variables.

A request that gets no answer from the server (no connection) never ends the session; see [pwa-spec.md](pwa-spec.md).

## UI

`/login` uses brand colours. While redirecting it shows a status line. Otherwise it shows one message and a native button with the `RiShieldKeyholeLine` icon.

## Logging

Authorization codes and states are redacted from the uvicorn access log. Tokens and secrets are never logged.
