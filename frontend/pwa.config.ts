import type { VitePWAOptions } from "vite-plugin-pwa";

/** Installable app and service worker. See docs/pwa-spec.md. */
export const pwaOptions = {
  injectRegister: "inline",
  // A new service worker waits, so an open page keeps the files it started with.
  registerType: "prompt",
  manifest: {
    id: "/",
    name: "OryxOps - Qatari Virtual",
    short_name: "OryxOps",
    description: "Flight operations for Qatari Virtual pilots",
    start_url: "/",
    display: "standalone",
    theme_color: "#6A0C2C",
    background_color: "#FDF8F9",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  },
  workbox: {
    globPatterns: ["**/*.{js,css,html,png,webp,svg}"],
    // The main script is close to the 2 MB default, above which files are left out.
    maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
    cleanupOutdatedCaches: true,
    // Only files directly in assets/ have a hash in their name; assets/cargo/ comes from public/.
    dontCacheBustURLsMatching: /^assets\/[^/]+$/,
    // Pages come from the network first, so neither may open the stored page directly.
    directoryIndex: null,
    navigateFallback: null,
    runtimeCaching: [
      {
        // Copied into the service worker as text: it cannot use anything from outside.
        urlPattern: ({ request, url }: { request: Request; url: URL }) =>
          request.mode === "navigate" && !url.pathname.startsWith("/api/"),
        handler: "NetworkOnly",
        options: { precacheFallback: { fallbackURL: "index.html" } },
      },
    ],
  },
} satisfies Partial<VitePWAOptions>;
