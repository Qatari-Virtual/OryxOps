// @ts-expect-error node built-in; the app's tsconfig has no Node types
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pwaOptions } from "../../pwa.config";

const html: string = readFileSync("index.html", "utf-8");
const page = new DOMParser().parseFromString(html, "text/html");
const meta = (name: string) => page.querySelector(`meta[name="${name}"]`)?.getAttribute("content");

/** Width and height from the PNG header. */
function pngSize(path: string) {
  const file = readFileSync(`public${path}`);
  return [file.readUInt32BE(16), file.readUInt32BE(20)];
}

describe("manifest", () => {
  const manifest = pwaOptions.manifest;

  it("installs as OryxOps, full screen, in the brand colours", () => {
    expect(manifest).toMatchObject({
      name: "OryxOps - Qatari Virtual",
      short_name: "OryxOps",
      display: "standalone",
      start_url: "/",
      theme_color: "#6A0C2C",
      background_color: "#FDF8F9",
    });
  });

  it("has 192, 512 and maskable icons of the size they claim", () => {
    expect(manifest.icons.map((icon) => [icon.sizes, icon.purpose])).toEqual([
      ["192x192", "any"],
      ["512x512", "any"],
      ["512x512", "maskable"],
    ]);
    for (const icon of manifest.icons) {
      expect(pngSize(icon.src).join("x")).toBe(icon.sizes);
    }
  });
});

describe("index.html", () => {
  it("covers the whole iPhone screen and carries the app name, icon and colour", () => {
    expect(meta("viewport")).toContain("viewport-fit=cover");
    expect(meta("apple-mobile-web-app-capable")).toBe("yes");
    expect(meta("apple-mobile-web-app-title")).toBe("OryxOps");
    expect(meta("apple-mobile-web-app-status-bar-style")).toBe("black-translucent");
    expect(meta("theme-color")).toBe("#6A0C2C");
    const icon = page.querySelector('link[rel="apple-touch-icon"]')!.getAttribute("href")!;
    expect(pngSize(icon)).toEqual([180, 180]);
  });
});

describe("service worker", () => {
  const { workbox } = pwaOptions;
  const [route, ...others] = workbox.runtimeCaching;
  const handles = (mode: string, path: string) =>
    route.urlPattern({ request: { mode } as Request, url: new URL(path, "https://app.test") });

  it("only handles opening pages, never the API", () => {
    expect(others).toEqual([]);
    expect(handles("navigate", "/tracker")).toBe(true);
    expect(handles("navigate", "/api/auth/sso/login")).toBe(false);
    expect(handles("cors", "/api/aircraft")).toBe(false);
  });

  it("asks the network first and stores nothing but the build's own files", () => {
    expect(route.handler).toBe("NetworkOnly");
    expect(route.options.precacheFallback.fallbackURL).toBe("index.html");
    // Otherwise "/" would always open the stored page.
    expect(workbox.directoryIndex).toBeNull();
    expect(workbox.navigateFallback).toBeNull();
    expect(workbox.globPatterns).toEqual(["**/*.{js,css,html,png,webp,svg}"]);
  });

  it("notices a changed picture that keeps its name", () => {
    expect("assets/index-COxIanj-.js").toMatch(workbox.dontCacheBustURLsMatching);
    expect("assets/cargo/QRV_Cargo_Logo.webp").not.toMatch(workbox.dontCacheBustURLsMatching);
  });

  it("is never cached by the web server, and neither is the manifest", () => {
    const headers: string = readFileSync("public/_headers", "utf-8").replace(/\r/g, "");
    for (const path of ["/sw.js", "/manifest.webmanifest"]) {
      expect(headers).toContain(`${path}\n  Cache-Control: no-cache, no-store, must-revalidate`);
    }
  });
});

describe("reload on a failed chunk", () => {
  const reload = vi.fn();
  const fire: Record<string, (event: object) => void> = {};
  const script = [...page.querySelectorAll("script:not([src])")].map((s) => s.textContent).join("\n");

  function load(online = true) {
    const listen = (type: string, listener: (event: object) => void) => (fire[type] = listener);
    new Function("window", "navigator", "location", script)(
      { addEventListener: listen, location: { reload } },
      { onLine: online },
      { origin: "https://app.test", reload },
    );
  }
  const failed = (src: string) => fire.error({ target: { tagName: "SCRIPT", src } });

  beforeEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    reload.mockClear();
  });

  it("reloads once when an app file is gone, not in a loop", () => {
    vi.useFakeTimers();
    load();
    failed("https://app.test/assets/old.js");
    expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000);
    failed("https://app.test/assets/old.js");
    expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(40_000);
    failed("https://app.test/assets/other.js");
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("reloads when a page loaded on demand is gone", () => {
    load();
    fire["vite:preloadError"]({});
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload without a connection or for other sites' files", () => {
    load(false);
    failed("https://app.test/assets/old.js");
    load();
    fire.error({ target: { tagName: "LINK", href: "https://fonts.googleapis.com/css2" } });
    expect(reload).not.toHaveBeenCalled();
  });
});
