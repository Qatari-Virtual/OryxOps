import * as React from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { css, isDark, paintDarkBasemap, STYLE } from "@/components/ops/TrackerMap";
import { greatCircle } from "@/lib/geo";
import type { MapRoute } from "@/store/api/analyticsApi";

const routeKey = (route: MapRoute) => `${route.departure}-${route.arrival}`;

/** Line colours from the least flown to the most, shared with the key. */
export const FREQUENCY_COLORS = ["--state-available", "--state-waiting", "--state-flying"];

/** Full-bleed route lines on the fleet map's basemap: busier routes are thicker, stronger and warmer. */
export function RouteMap({
  routes,
  selected,
  onSelect,
}: {
  routes: MapRoute[];
  selected: string;
  onSelect: (key: string) => void;
}) {
  const container = React.useRef<HTMLDivElement>(null);
  const [map, setMap] = React.useState<maplibregl.Map | null>(null);
  // Goes up with every basemap, which drops the layers added to the one before.
  const [basemap, setBasemap] = React.useState(0);
  const select = React.useRef(onSelect);
  select.current = onSelect;

  React.useEffect(() => {
    let dark = isDark();
    const created = new maplibregl.Map({
      container: container.current!,
      style: STYLE(dark),
      center: [45, 28],
      zoom: 1.5,
      // Repeated sideways, so that routes can be moved clear of the panel.
      renderWorldCopies: true,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: true },
    });
    created.on("style.load", () => {
      for (const layer of created.getStyle().layers) {
        if (layer.type === "line") created.setLayoutProperty(layer.id, "visibility", "none");
      }
      if (dark) paintDarkBasemap(created);
      setBasemap((count) => count + 1);
    });
    created.on("click", "routes-hit", (event) => select.current(String(event.features?.[0]?.properties.key ?? "")));
    // Clicking away from every line lets the chosen route go.
    created.on("click", (event) => {
      if (created.getLayer("routes-hit") && !created.queryRenderedFeatures(event.point, { layers: ["routes-hit"] }).length) {
        select.current("");
      }
    });
    created.on("mouseenter", "routes-hit", () => (created.getCanvas().style.cursor = "pointer"));
    created.on("mouseleave", "routes-hit", () => (created.getCanvas().style.cursor = ""));
    const theme = new MutationObserver(() => {
      if (isDark() === dark) return;
      dark = isDark();
      created.setStyle(STYLE(dark), { diff: false });
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const size = new ResizeObserver(() => created.resize());
    size.observe(container.current!);
    setMap(created);
    return () => {
      theme.disconnect();
      size.disconnect();
      created.remove();
      setMap(null);
    };
  }, []);

  React.useEffect(() => {
    if (!map || !basemap) return;
    const most = Math.max(1, ...routes.map((route) => route.flights));
    const data = {
      type: "FeatureCollection" as const,
      // Busiest last, so that it is drawn on top.
      features: [...routes].reverse().map((route) => ({
        type: "Feature" as const,
        properties: {
          key: routeKey(route),
          share: route.flights / most,
          chosen: routeKey(route) === selected ? 1 : 0,
        },
        geometry: { type: "LineString" as const, coordinates: greatCircle(route.from, route.to) },
      })),
    };
    const [few, some, many] = FREQUENCY_COLORS.map((name) => css(name, "#d64570"));
    const source = map.getSource("routes") as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(data);
      return;
    }
    map.addSource("routes", { type: "geojson", data });
    map.addLayer({
      id: "routes",
      type: "line",
      source: "routes",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": [
          "case",
          ["==", ["get", "chosen"], 1],
          // Outside the frequency colours, so the chosen line stands apart.
          isDark() ? "#ffffff" : "#111827",
          ["interpolate", ["linear"], ["get", "share"], 0, few, 0.5, some, 1, many],
        ],
        "line-width": ["case", ["==", ["get", "chosen"], 1], 5, ["+", 1, ["*", 4, ["get", "share"]]]],
        "line-opacity": ["case", ["==", ["get", "chosen"], 1], 1, ["+", 0.65, ["*", 0.35, ["get", "share"]]]],
      },
    });
    // A wider invisible line, so that thin routes can be tapped.
    map.addLayer({ id: "routes-hit", type: "line", source: "routes", paint: { "line-width": 14, "line-opacity": 0 } });
  }, [map, basemap, routes, selected]);

  // Airport codes.
  React.useEffect(() => {
    if (!map) return;
    const airports = new globalThis.Map<string, [number, number]>();
    const chosen = routes.find((route) => routeKey(route) === selected);
    for (const route of chosen ? [chosen] : routes) {
      airports.set(route.departure, route.from);
      airports.set(route.arrival, route.to);
    }
    const markers = [...airports].slice(0, 40).map(([code, position]) => {
      const element = document.createElement("span");
      element.className = "tracker-label";
      element.textContent = code;
      return new maplibregl.Marker({ element }).setLngLat(position).addTo(map);
    });
    return () => markers.forEach((marker) => marker.remove());
  }, [map, routes, selected]);

  // Bring the chosen route, or all of them, into the part no panel covers.
  React.useEffect(() => {
    if (!map) return;
    const chosen = routes.find((route) => routeKey(route) === selected);
    const shown = chosen ? [chosen] : routes;
    if (!shown.length) return;
    const bounds = new maplibregl.LngLatBounds();
    for (const route of shown) for (const point of greatCircle(route.from, route.to)) bounds.extend(point);
    const { clientWidth: width, clientHeight: height } = container.current!;
    const padding =
      width >= 768
        ? { top: 100, right: 380, bottom: 60, left: 60 }
        : { top: Math.min(70, height / 5), right: 30, bottom: 30, left: 30 };
    map.fitBounds(bounds, { padding, maxZoom: 5, duration: 700 });
  }, [map, routes, selected]);

  return (
    // MapLibre makes its container relative, so the size comes from the wrapper.
    // Phones: the map ends above the sheet, so that it can zoom out far enough.
    <div className="absolute inset-x-0 bottom-[40%] top-0 md:bottom-0">
      <div ref={container} role="region" aria-label="Route map" className="tracker-map h-full w-full" />
    </div>
  );
}
