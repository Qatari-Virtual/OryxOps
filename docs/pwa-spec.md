# Installable App (PWA) (TASK-7.17)

OryxOps installs on Android (Chrome, **Install app**) and iPhone (Safari, **Add to Home Screen**). It opens full screen with its own icon. It needs HTTPS.

## Files

| File | What |
| :--- | :--- |
| `frontend/pwa.config.ts` | Manifest and service worker options for `vite-plugin-pwa` |
| `frontend/public/icons/` | `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (180) |
| `frontend/public/_headers` | Cache headers, read by the static host (Cloudflare) |
| `frontend/index.html` | iPhone tags, theme colour, reload on a failed chunk |
| `frontend/src/components/OfflineScreen.tsx`, `src/hooks/useOnline.ts` | Offline state |

The icons are `Logo2.png` at full size on `#6A0C2C`. The oryx head lies inside the maskable safe zone (the centre 80%) and the horns run to the edge, so `icon-512.png` is also the maskable icon.

## Service worker

- It precaches the build's own files: scripts, styles, `index.html`, images. Nothing else is ever stored. API responses are never cached, so old flight data cannot be shown as live.
- **Opening a page** always asks the network first, so a new deploy shows the next time the app is opened. If the network cannot be reached, the stored copy opens instead.
- A new service worker waits until every OryxOps window is closed. An open page therefore keeps the files it was started with, and is never reloaded while a pilot is filling something in.
- Addresses under `/api` are left to the browser, so the sign-in redirects are untouched.
- `sw.js` and `manifest.webmanifest` are served with `no-cache, no-store, must-revalidate`.

## Failed chunk reload

The script in `index.html` reloads once when one of the app's own scripts or styles fails to load, which happens after a deploy. It does not reload:

- without a connection;
- for files from other sites, such as Google Fonts;
- again within a minute, so it cannot loop.

## Offline

- **Opening the app without a connection:** a full page with `RiWifiOffLine`, "You are offline" and **Retry**, in the pilot's own light or dark theme. It continues by itself once the connection is back. If the device is online but the server does not answer, it says "OryxOps could not be reached".
- **Losing the connection while using it:** the page stays, so nothing typed is lost, and the top bar shows "You are offline" in amber with the same icon.
- No connection never signs a pilot out. Only an answer from the server does.
- `/login` says "You are offline" instead of blaming the sign-in service.

## Full screen layout

- `viewport-fit=cover`, with the insets in `style.css` as `--safe-top`, `--safe-right`, `--safe-bottom` and `--safe-left`. They are zero in a normal browser.
- The iPhone status bar lies over a burgundy strip (`--status-bar`, `#6A0C2C`, the theme colour), so its white text is readable in light and dark mode. Android colours its own bar the same.
- `Layout` keeps everything inside the insets. Full-height pages use `--page-height` instead of working out the height themselves. Sheets and dialogs stay inside the insets too.

## Sign-in

The flow is the same as in the browser ([sso-spec.md](sso-spec.md)): it leaves for the central sign-in and returns to `/auth/sso` in the same window. The session is stored by the installed app itself, separately from Safari on iPhone.

## Check on real phones

Emulators do not cover these. Test on an iPhone (Safari) and an Android phone (Chrome), on the deployed HTTPS site:

1. Install it. The name is `OryxOps` and the icon is the oryx on burgundy.
2. Open it. No browser bars; nothing under the notch or home indicator, in both orientations.
3. Sign in from the installed app and land back in it. Close it, open it again: still signed in (a session lasts 8 hours).
4. Turn on flight mode and open it: "You are offline". Turn it off: it continues.
5. After a deploy, close and open it: the new version shows.
