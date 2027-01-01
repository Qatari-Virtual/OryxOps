import * as React from "react";
import { createPortal } from "react-dom";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import type { Line } from "@/lib/tracker";
import type { Point } from "@/store/api/fleetApi";

export const STYLE = (dark: boolean) =>
  `https://basemaps.cartocdn.com/gl/${dark ? "dark-matter" : "positron"}-nolabels-gl-style/style.json`;
export const isDark = () => document.documentElement.classList.contains("dark");
export const css = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** CARTO's dark style has land almost black and the sea lighter, which reads the wrong way round. */
export function paintDarkBasemap(map: maplibregl.Map) {
  const land = css("--map-land", "#262c36");
  const sea = css("--map-sea", "#070b12");
  for (const layer of map.getStyle().layers) {
    if (layer.type === "background") map.setPaintProperty(layer.id, "background-color", land);
    if (layer.type !== "fill") continue;
    const source = layer["source-layer"];
    if (source === "landuse") map.setPaintProperty(layer.id, "fill-color", land);
    if (layer.id === "water") map.setPaintProperty(layer.id, "fill-color", sea);
  }
}

export interface Pin {
  id: string;
  position: Point;
  /** Label shown under the marker where it fits. */
  text?: string;
  /** Drawn on top and labelled first. */
  priority?: boolean;
  content: React.ReactNode;
}

export interface Focus {
  /** The map moves only when this changes. */
  key: string;
  points: Point[];
}

/** A marker whose content React renders. */
function Marker({
  map,
  position,
  top,
  anchor,
  offset,
  children,
}: {
  map: maplibregl.Map;
  position: Point;
  top?: number;
  anchor?: "top" | "bottom";
  offset?: [number, number];
  children: React.ReactNode;
}) {
  const [element] = React.useState(() => document.createElement("div"));
  const marker = React.useRef<maplibregl.Marker | null>(null);
  const [lon, lat] = position;

  React.useEffect(() => {
    marker.current = new maplibregl.Marker({ element, anchor, offset }).setLngLat([lon, lat]).addTo(map);
    return () => {
      marker.current?.remove();
    };
  }, [map, element]);
  React.useEffect(() => {
    marker.current?.setLngLat([lon, lat]);
  }, [lon, lat]);
  React.useEffect(() => {
    element.style.zIndex = String(top ?? 1);
  }, [element, top]);

  return createPortal(children, element);
}

/** The labels that fit without covering one another. */
function fitting(map: maplibregl.Map, pins: Pin[]): Set<string> {
  const taken: { x: number; y: number }[] = [];
  const shown = new Set<string>();
  for (const pin of [...pins].sort((a, b) => Number(b.priority ?? false) - Number(a.priority ?? false))) {
    if (!pin.text) continue;
    const { x, y } = map.project(pin.position);
    if (taken.some((other) => Math.abs(other.x - x) < 64 && Math.abs(other.y - y) < 34)) continue;
    taken.push({ x, y });
    shown.add(pin.id);
  }
  return shown;
}

export function TrackerMap({
  pins,
  labels,
  lines,
  opacity,
  focus,
  panel,
  hover,
  center,
  label = "Fleet map",
  padding,
  worldCopies = false,
}: {
  /** What screen readers call the map. */
  label?: string;
  /** One margin around what is fitted, in place of the tracker's panel-aware ones. */
  padding?: number | maplibregl.PaddingOptions;
  /** Repeat the world sideways, so that anything can be moved clear of a panel. */
  worldCopies?: boolean;
  pins: Pin[];
  /** Airport codes. */
  labels: { id: string; position: Point; text: string; className: string }[];
  lines: Line[];
  opacity: (registration: string) => number;
  focus: Focus | null;
  /** Whether a panel covers part of the map. */
  panel: boolean;
  /** Shown beside the aircraft pointed at. */
  hover: { id: string; position: Point; content: React.ReactNode } | null;
  /** Phones: the aircraft tapped, brought into view above its sheet. */
  center: Point | null;
}) {
  const container = React.useRef<HTMLDivElement>(null);
  const [map, setMap] = React.useState<maplibregl.Map | null>(null);
  // Goes up with every basemap, which drops the layers added to the one before.
  const [basemap, setBasemap] = React.useState(0);
  const [shown, setShown] = React.useState<Set<string>>(new Set());

  React.useEffect(() => {
    let dark = isDark();
    const created = new maplibregl.Map({
      container: container.current!,
      style: STYLE(dark),
      center: [45, 28],
      zoom: 2,
      // One world: lines and labels would otherwise repeat to the left and right.
      renderWorldCopies: worldCopies,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: true },
    });
    created.touchZoomRotate.disableRotation();
    created.keyboard.disableRotation();
    created.on("style.load", () => {
      // Land and water only: no borders or roads.
      for (const layer of created.getStyle().layers) {
        if (layer.type === "line") created.setLayoutProperty(layer.id, "visibility", "none");
      }
      if (dark) paintDarkBasemap(created);
      setBasemap((count) => count + 1);
    });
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
    const data = {
      type: "FeatureCollection" as const,
      features: lines.filter((line) => line.kind !== "flown").map((line) => ({
        type: "Feature" as const,
        properties: { kind: line.kind, color: css(`--state-${line.state}`, "#8d7b83"), opacity: opacity(line.registration) },
        geometry: { type: "LineString" as const, coordinates: line.points },
      })),
    };
    const trails = {
      type: "FeatureCollection" as const,
      features: lines
        .filter((line) => line.kind === "flown")
        .map((line) => ({ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: line.points } })),
    };
    const source = map.getSource("paths") as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(data);
      (map.getSource("trails") as maplibregl.GeoJSONSource).setData(trails);
      return;
    }
    // One gradient along each whole trail: pieces would show dots where they overlap.
    const color = css("--state-flying", "#d64570");
    map.addSource("trails", { type: "geojson", data: trails, lineMetrics: true });
    map.addLayer({
      id: "flown",
      type: "line",
      source: "trails",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-width": 2.5,
        "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, `${color}00`, 1, `${color}d9`],
      },
    });
    map.addSource("paths", { type: "geojson", data });
    const add = (kind: Line["kind"], width: number, share: number, paint: object = {}) =>
      map.addLayer({
        id: kind,
        type: "line",
        source: "paths",
        filter: ["==", ["get", "kind"], kind],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": width,
          "line-opacity": ["*", ["get", "opacity"], share],
          ...paint,
        },
      });
    add("track", 2.5, 1);
    add("ahead", 1.5, 0.8);
    add("queued", 1.5, 0.5, { "line-dasharray": [0, 3] });
  }, [map, basemap, lines, opacity]);

  React.useEffect(() => {
    if (!map) return;
    const place = () => setShown(fitting(map, pins));
    place();
    map.on("moveend", place);
    return () => {
      map.off("moveend", place);
    };
  }, [map, pins]);

  // Only a new key moves the camera, so polling never does.
  const points = React.useRef<Point[]>([]);
  points.current = focus?.points ?? [];
  const key = focus?.points.length ? focus.key : null;
  React.useEffect(() => {
    if (!map || key === null) return;
    const lons = points.current.map(([lon]) => lon);
    const lats = points.current.map(([, lat]) => lat);
    const narrow = window.innerWidth < 768;
    map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      {
        padding: padding ?? (narrow
          // The list is a sheet over the lower 36% on phones.
          ? { top: 190, right: 30, bottom: panel ? Math.round(container.current!.clientHeight * 0.36) + 50 : 60, left: 30 }
          : { top: 120, right: panel ? 390 : 80, bottom: 150, left: 80 }),
        maxZoom: 5,
        duration: 900,
      },
    );
  }, [map, key]);

  const [lon, lat] = center ?? [];
  React.useEffect(() => {
    if (!map || lon === undefined || lat === undefined || window.innerWidth >= 768) return;
    map.easeTo({
      center: [lon, lat],
      // Near enough to see where it is, without diving in.
      zoom: Math.max(map.getZoom(), 3.5),
      offset: [0, -Math.round(container.current!.clientHeight * 0.18)],
      duration: 900,
    });
  }, [map, lon, lat]);

  // Above the aircraft, or below it near the top of the map.
  const below = map && hover ? map.project(hover.position).y < 230 : false;

  return (
    <>
      {/* MapLibre makes its container relative, so the size comes from the wrapper. */}
      <div className="absolute inset-0">
        <div ref={container} className="tracker-map h-full w-full" role="region" aria-label={label} />
      </div>
      {map &&
        labels.map((label) => (
          <Marker key={label.id} map={map} position={label.position}>
            <span className={label.className}>{label.text}</span>
          </Marker>
        ))}
      {map &&
        pins.map((pin) => (
          <Marker key={pin.id} map={map} position={pin.position} top={pin.priority ? 2 : 1}>
            <div className="relative">
              {pin.content}
              {pin.text && shown.has(pin.id) && (
                <span aria-hidden="true" className="tracker-label absolute left-1/2 top-full -translate-x-1/2">
                  {pin.text}
                </span>
              )}
            </div>
          </Marker>
        ))}
      {map && hover && (
        <Marker
          key={`${hover.id}-${below}`}
          map={map}
          position={hover.position}
          anchor={below ? "top" : "bottom"}
          offset={[0, below ? 22 : -18]}
          top={3}
        >
          {hover.content}
        </Marker>
      )}
    </>
  );
}
