# Sign In With Qatari Virtual (SSO)

Pilots can sign in to OryxOps through `https://auth.qatarivirtual.com` using OpenID Connect (authorization code flow with PKCE). The email and password form stays until the SSO path has run cleanly.

## Flow

1. The login page asks `GET /api/auth/sso/config`. The **Sign in with Qatari Virtual** button is shown only when `enabled` is true.
2. The button sets `sessionStorage.sso_pending` and opens `GET /api/auth/sso/login`.
3. The backend creates `state`, `nonce` and the PKCE verifier, keeps them in a signed `HttpOnly`, `SameSite=Lax` cookie (10 minutes, `Secure` on HTTPS) and redirects to `/oauth/authorize`.
4. `GET /api/auth/sso/callback` checks `state`, exchanges the code, verifies the ID token (RS256 via JWKS, `iss`, `aud`, `exp`, `nonce`) and loads the pilot by `int(sub)`. Only `pilots.status = 1` is accepted.
5. The backend issues the normal OryxOps JWT (default 8 hours) and redirects to `{SSO_FRONTEND_URL}/auth/sso#token=...&id_token=...`. Tokens travel in the URL fragment, never the query string.
6. The `/auth/sso` page accepts the fragment only if `sso_pending` is set in this tab, so a crafted link cannot sign a visitor in as someone else. It stores the tokens and opens `/`.

Roles and permissions are not taken from the ID token; `GET /api/auth/me` reads them from the database as before.

## Errors

The callback redirects to `{SSO_FRONTEND_URL}/login?sso_error=<code>` and the login page shows a message.

| Code | Cause |
| :--- | :--- |
| `denied` | The identity service returned an `error` parameter |
| `expired` | Missing or expired flow cookie, or `state` mismatch |
| `failed` | Code exchange or ID token verification failed |
| `inactive` | Unknown pilot, or `status` is not 1 |

## Sign out

Signing out clears the OryxOps session. If the session came from SSO, the browser then opens `/logout` on the identity service with `id_token_hint` and `post_logout_redirect_uri={SSO_FRONTEND_URL}/`. Automatic sign-out after an expired session does not end the central session.

## Configuration (backend `.env`)

| Variable | Required | Meaning |
| :--- | :--- | :--- |
| `SSO_ISSUER` | No | Defaults to `https://auth.qatarivirtual.com` |
| `SSO_CLIENT_ID` | Yes | Registered client ID |
| `SSO_CLIENT_SECRET` | Yes | Client secret (backend only) |
| `SSO_REDIRECT_URI` | Yes | Exactly as registered, ends in `/api/auth/sso/callback` |
| `SSO_FRONTEND_URL` | Yes | Web app origin, no trailing slash |
| `SSO_SESSION_MINUTES` | No | Defaults to 480 |

SSO is off (button hidden, routes return 404) until all required values are set. The frontend needs no new variables.

## UI

The button sits below the password form, separated by an "or" divider, uses brand tokens, and carries the `RiShieldKeyholeLine` icon. It is a native button, so it is keyboard accessible.

## Logging

Authorization codes and states are redacted from the uvicorn access log. Tokens and secrets are never logged.
