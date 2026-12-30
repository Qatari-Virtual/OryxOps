import * as React from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { css, isDark, paintDarkBasemap, STYLE } from "@/components/ops/TrackerMap";
import { greatCircle } from "@/lib/geo";
import type { MapRoute } from "@/store/api/analyticsApi";

const routeKey = (route: MapRoute) => `${route.departure}-${route.arrival}`;

/** Route lines on the fleet map's basemap: busier routes are thicker and stronger. */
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
      renderWorldCopies: false,
      dragRotate: false,
      pitchWithRotate: false,
      // The page scrolls over the map; zooming it takes Ctrl or two fingers.
      cooperativeGestures: true,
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
    created.on("mouseenter", "routes-hit", () => (created.getCanvas().style.cursor = "pointer"));
    created.on("mouseleave", "routes-hit", () => (created.getCanvas().style.cursor = ""));
    const theme = new MutationObserver(() => {
      if (isDark() === dark) return;
      dark = isDark();
      created.setStyle(STYLE(dark), { diff: false });
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    setMap(created);
    return () => {
      theme.disconnect();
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
    const source = map.getSource("routes") as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(data);
      return;
    }
    const color = css("--state-flying", "#d64570");
    map.addSource("routes", { type: "geojson", data });
    map.addLayer({
      id: "routes",
      type: "line",
      source: "routes",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["case", ["==", ["get", "chosen"], 1], css("--secondary-gold", "#c5a059"), color],
        "line-width": ["case", ["==", ["get", "chosen"], 1], 5, ["+", 1, ["*", 4, ["get", "share"]]]],
        "line-opacity": ["case", ["==", ["get", "chosen"], 1], 1, ["+", 0.3, ["*", 0.7, ["get", "share"]]]],
      },
    });
    // A wider invisible line, so that thin routes can be tapped.
    map.addLayer({ id: "routes-hit", type: "line", source: "routes", paint: { "line-width": 14, "line-opacity": 0 } });
  }, [map, basemap, routes, selected]);

  // Name the airports and bring every route into view when the routes change.
  React.useEffect(() => {
    if (!map || !routes.length) return;
    const airports = new globalThis.Map<string, [number, number]>();
    const bounds = new maplibregl.LngLatBounds();
    for (const route of routes) {
      airports.set(route.departure, route.from);
      airports.set(route.arrival, route.to);
      for (const point of greatCircle(route.from, route.to)) bounds.extend(point);
    }
    const markers = [...airports].slice(0, 40).map(([code, position]) => {
      const element = document.createElement("span");
      element.className = "tracker-label";
      element.textContent = code;
      return new maplibregl.Marker({ element }).setLngLat(position).addTo(map);
    });
    map.fitBounds(bounds, { padding: 30, maxZoom: 5, duration: 0 });
    return () => markers.forEach((marker) => marker.remove());
  }, [map, routes]);

  return <div ref={container} role="region" aria-label="Route map" className="tracker-map h-80 w-full sm:h-[28rem]" />;
}
