import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RiAddLine,
  RiCloseLine,
  RiMapPin2Fill,
  RiPlaneLine,
  RiSubtractLine,
} from "@remixicon/react";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getCargoAirportMeta } from "@/lib/cargoAirports";
import {
  projectCargoCoords,
  WORLD_COUNTRY_PATHS,
} from "@/lib/worldMapPaths";
import { cn } from "@/lib/utils";
import type { AirportTier, CargoFleetOut, CargoPalletOut } from "@/types/cargo";
import WarehouseBatchCard, { type WarehouseBatch } from "./WarehouseBatchCard";

export interface AirportSummary {
  icao: string;
  city: string;
  tier: AirportTier;
  palletCount: number;
  readyFleet: CargoFleetOut[];
  lat: number;
  lon: number;
}

interface CargoWarehouseMapProps {
  airports: AirportSummary[];
  selectedAirport: string;
  onSelectAirport: (icao: string) => void;
  airportSearch: string;
  onAirportSearchChange: (val: string) => void;
  tierFilter: "ALL" | AirportTier;
  onTierFilterChange: (tier: "ALL" | AirportTier) => void;
  batches: WarehouseBatch[];
  palletsAtAirport: CargoPalletOut[];
  currentPilotId?: number;
  remainingCap: number;
  busyPalletIds: Set<string>;
  onReserve: (palletId: string) => void;
  onUnreserve: (palletId: string) => void;
  onReserveAllOpen: (palletIds: string[]) => void;
  modifierSlot: React.ReactNode;
}

const GRID_LONS = [-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150];
const GRID_LATS = [-30, 0, 30, 60];

export default function CargoWarehouseMap({
  airports,
  selectedAirport,
  onSelectAirport,
  airportSearch,
  onAirportSearchChange,
  tierFilter,
  onTierFilterChange,
  batches,
  palletsAtAirport,
  currentPilotId,
  remainingCap,
  busyPalletIds,
  onReserve,
  onUnreserve,
  onReserveAllOpen,
  modifierSlot,
}: CargoWarehouseMapProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 960, height: 600 });
  const [zoom, setZoom] = useState(1.65);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [initializedCamera, setInitializedCamera] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const dragRef = useRef<{ active: boolean; sx: number; sy: number }>({
    active: false,
    sx: 0,
    sy: 0,
  });

  const activeAirportIcao =
    selectedAirport === "ALL" ? airports[0]?.icao ?? "OTHH" : selectedAirport;

  const activeMeta = useMemo(
    () =>
      airports.find((a) => a.icao === activeAirportIcao) ?? {
        icao: activeAirportIcao,
        city: getCargoAirportMeta(activeAirportIcao)?.city ?? activeAirportIcao,
        tier: getCargoAirportMeta(activeAirportIcao)?.tier ?? "MAJOR",
        palletCount: palletsAtAirport.length,
        readyFleet: [],
        lat: getCargoAirportMeta(activeAirportIcao)?.lat ?? 25.2731,
        lon: getCargoAirportMeta(activeAirportIcao)?.lon ?? 51.6081,
      },
    [airports, activeAirportIcao, palletsAtAirport.length],
  );

  const baseScale = Math.max(stageSize.width / 1000, stageSize.height / 620, 0.8);
  const effectiveScale = baseScale * zoom;

  const resetCamera = useCallback(
    (width = stageSize.width, height = stageSize.height) => {
      const drawerW = width > 900 && drawerOpen ? 415 : 0;
      const openW = Math.max(320, width - drawerW);
      const bScale = Math.max(width / 1000, height / 620, 0.8);
      const nextZoom = 1.6;
      const eff = bScale * nextZoom;
      const focus = projectCargoCoords(10, 29);
      setZoom(nextZoom);
      setPan({
        x: openW / 2 - focus.x * eff,
        y: height / 2 - focus.y * eff,
      });
    },
    [drawerOpen, stageSize.width, stageSize.height],
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      if (!initializedCamera) {
        resetCamera(stageSize.width, stageSize.height);
        setInitializedCamera(true);
      }
      return;
    }
    const obs = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
        if (!initializedCamera) {
          resetCamera(rect.width, rect.height);
          setInitializedCamera(true);
        }
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [initializedCamera, resetCamera, stageSize.width, stageSize.height]);

  const zoomBy = (factor: number) => {
    const drawerW = stageSize.width > 900 && drawerOpen ? 415 : 0;
    const cx = Math.max(160, (stageSize.width - drawerW) / 2);
    const cy = stageSize.height / 2;
    setZoom((oldZ) => {
      const nextZ = Math.max(0.85, Math.min(5, oldZ * factor));
      const ratio = nextZ / oldZ;
      setPan((p) => ({
        x: cx - (cx - p.x) * ratio,
        y: cy - (cy - p.y) * ratio,
      }));
      return nextZ;
    });
  };

  const destIcaos = useMemo(
    () => new Set(batches.map((b) => b.destinationIcao)),
    [batches],
  );

  const visiblePins = useMemo(
    () =>
      airports.filter((ap) => {
        const isSelected = ap.icao === activeAirportIcao;
        const isDest = destIcaos.has(ap.icao);
        return (
          isSelected ||
          isDest ||
          ap.palletCount > 0 ||
          ap.readyFleet.length > 0
        );
      }),
    [airports, activeAirportIcao, destIcaos],
  );

  const { arcs, dots } = useMemo(() => {
    const originMeta = getCargoAirportMeta(activeAirportIcao);
    if (!originMeta) return { arcs: [], dots: [] };
    const oPt = projectCargoCoords(originMeta.lon, originMeta.lat);
    const nextArcs: Array<{ id: string; d: string }> = [];
    const nextDots: Array<{ id: string; x: number; y: number }> = [
      { id: originMeta.icao, x: oPt.x, y: oPt.y },
    ];

    for (const dest of destIcaos) {
      const destMeta = getCargoAirportMeta(dest);
      if (!destMeta || dest === originMeta.icao) continue;
      const dPt = projectCargoCoords(destMeta.lon, destMeta.lat);
      const mx = (oPt.x + dPt.x) / 2;
      const my =
        (oPt.y + dPt.y) / 2 -
        Math.min(62, Math.hypot(dPt.x - oPt.x, dPt.y - oPt.y) * 0.24);
      nextArcs.push({
        id: `${originMeta.icao}-${dest}`,
        d: `M${oPt.x.toFixed(1)},${oPt.y.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${dPt.x.toFixed(1)},${dPt.y.toFixed(1)}`,
      });
      nextDots.push({ id: dest, x: dPt.x, y: dPt.y });
    }
    return { arcs: nextArcs, dots: nextDots };
  }, [activeAirportIcao, destIcaos]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, input")) return;
    dragRef.current = {
      active: true,
      sx: e.clientX - pan.x,
      sy: e.clientY - pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    setPan({
      x: e.clientX - dragRef.current.sx,
      y: e.clientY - dragRef.current.sy,
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  return (
    <div
      data-testid="warehouse-map-panel"
      className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
    >
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={(e) => {
          e.preventDefault();
          zoomBy(e.deltaY < 0 ? 1.15 : 0.87);
        }}
        className="relative h-[440px] w-full cursor-grab overflow-hidden bg-[radial-gradient(circle_at_38%_44%,#F8FAFC_0%,#EDF2F7_100%)] select-none active:cursor-grabbing dark:bg-[radial-gradient(circle_at_38%_44%,#111827_0%,#0B0F17_100%)] lg:h-[620px]"
      >
        {/* Floating top-left ICAO search, tier pills, and zoom stack */}
        <div className="pointer-events-none absolute left-4 top-4 z-20 flex w-60 max-w-[calc(100%-2rem)] flex-col gap-2.5">
          <div className="pointer-events-auto rounded-xl border border-border bg-card/95 p-2.5 shadow-md backdrop-blur">
            <ShimmerInput
              value={airportSearch}
              onChange={(e) => onAirportSearchChange(e.target.value)}
              onClear={() => onAirportSearchChange("")}
              placeholder="Search ICAO..."
              aria-label="Filter map airports"
            />
            <div className="mt-2 grid grid-cols-4 gap-1">
              {(["ALL", "HUB", "MAJOR", "SPOKE"] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => onTierFilterChange(tier)}
                  className={cn(
                    "rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors",
                    tierFilter === tier
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/60 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tier === "ALL" ? "All" : tier}
                </button>
              ))}
            </div>
          </div>

          <div className="pointer-events-auto flex w-fit flex-col overflow-hidden rounded-xl border border-border bg-card/95 shadow-md backdrop-blur">
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => zoomBy(1.25)}
              className="flex h-8 w-8 items-center justify-center border-b border-border text-foreground hover:bg-muted"
            >
              <RiAddLine size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => zoomBy(0.8)}
              className="flex h-8 w-8 items-center justify-center border-b border-border text-foreground hover:bg-muted"
            >
              <RiSubtractLine size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Reset map view"
              onClick={() => resetCamera()}
              className="flex h-8 w-8 items-center justify-center text-[11px] font-bold text-foreground hover:bg-muted"
            >
              1:1
            </button>
          </div>
        </div>

        {/* 50m Web Mercator World Vector Map + Curved Route Arcs + Pin Pills */}
        <div
          className="relative h-[620px] w-[1000px] origin-top-left"
          style={{
            transform: `translate(${pan.x.toFixed(1)}px, ${pan.y.toFixed(1)}px) scale(${effectiveScale.toFixed(4)})`,
          }}
        >
          <svg
            viewBox="0 0 1000 620"
            className="block h-[620px] w-[1000px]"
            aria-hidden="true"
          >
            <g className="stroke-slate-300/40 dark:stroke-slate-700/30" strokeWidth={0.45}>
              {GRID_LONS.map((lon) => {
                const { x } = projectCargoCoords(lon, 0);
                return <line key={`lon-${lon}`} x1={x} y1={0} x2={x} y2={620} />;
              })}
              {GRID_LATS.map((lat) => {
                const { y } = projectCargoCoords(0, lat);
                return <line key={`lat-${lat}`} x1={0} y1={y} x2={1000} y2={y} />;
              })}
            </g>
            <g>
              {WORLD_COUNTRY_PATHS.map((d, idx) => (
                <path
                  key={idx}
                  d={d}
                  className="fill-[#DFE6EE] stroke-[#C3CEDB] dark:fill-[#1F2737] dark:stroke-[#334055]"
                  strokeWidth={0.55}
                  strokeLinejoin="round"
                />
              ))}
            </g>
            <g>
              {arcs.map((arc) => (
                <path
                  key={arc.id}
                  d={arc.d}
                  fill="none"
                  className="stroke-[#6A0C2C] dark:stroke-[#E0537F]"
                  strokeWidth={1.7 / effectiveScale}
                  strokeDasharray={`${(5 / effectiveScale).toFixed(2)} ${(4 / effectiveScale).toFixed(2)}`}
                  opacity={0.82}
                />
              ))}
              {dots.map((dot) => (
                <circle
                  key={dot.id}
                  cx={dot.x}
                  cy={dot.y}
                  r={3 / effectiveScale}
                  strokeWidth={1.2 / effectiveScale}
                  className="fill-[#6A0C2C] stroke-white dark:fill-[#E0537F] dark:stroke-[#0D0E12]"
                />
              ))}
            </g>
          </svg>

          <div className="pointer-events-none absolute inset-0">
            {visiblePins.map((ap) => {
              const pt = projectCargoCoords(ap.lon, ap.lat);
              const isSelected = ap.icao === activeAirportIcao;
              return (
                <button
                  key={ap.icao}
                  type="button"
                  onClick={() => {
                    onSelectAirport(ap.icao);
                    setDrawerOpen(true);
                  }}
                  style={{
                    left: `${pt.x.toFixed(1)}px`,
                    top: `${pt.y.toFixed(1)}px`,
                    transform: `translate(-50%, -125%) scale(${(1 / effectiveScale).toFixed(3)})`,
                  }}
                  className={cn(
                    "pointer-events-auto absolute inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold tabular-nums whitespace-nowrap shadow-sm transition-shadow",
                    isSelected
                      ? "z-20 border-primary bg-primary text-primary-foreground shadow-md"
                      : "z-10 border-border bg-card text-foreground hover:border-primary/50",
                  )}
                >
                  <RiMapPin2Fill
                    size={11}
                    className={
                      isSelected ? "text-primary-foreground" : "text-primary"
                    }
                    aria-hidden="true"
                  />
                  <span>
                    {ap.icao} ({ap.palletCount})
                  </span>
                  {ap.tier === "HUB" && (
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.25 text-[10px] font-bold",
                        isSelected
                          ? "bg-white/20 text-white"
                          : "bg-primary text-primary-foreground",
                      )}
                    >
                      HUB
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {!drawerOpen && (
          <Button
            type="button"
            size="sm"
            onClick={() => setDrawerOpen(true)}
            className="absolute right-4 top-4 z-20 shadow-md"
          >
            Inspect {activeMeta.icao}
          </Button>
        )}
      </div>

      {/* Floating Right-Hand Inspector Drawer on lg+ (Image 4), cleanly stacked below on smaller widths */}
      {drawerOpen && (
        <div className="flex max-h-[520px] min-w-0 flex-col border-t border-border bg-card/98 backdrop-blur lg:absolute lg:bottom-4 lg:right-4 lg:top-4 lg:z-30 lg:max-h-none lg:w-[400px] lg:rounded-xl lg:border lg:shadow-xl">
          <div className="flex items-start justify-between gap-3 border-b border-border p-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold text-foreground sm:text-lg">
                  {activeMeta.icao} &mdash; {activeMeta.city}
                </h2>
                <Badge
                  variant={activeMeta.tier === "HUB" ? "burgundy" : "outline"}
                >
                  {activeMeta.tier}
                </Badge>
                {activeMeta.readyFleet.length > 0 && (
                  <Badge variant="airborne" className="gap-1 tabular-nums">
                    <RiPlaneLine size={12} aria-hidden="true" />
                    {activeMeta.readyFleet.length} B77F Ready (
                    {activeMeta.readyFleet[0].registration})
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {palletsAtAirport.length} open pallets in {batches.length} AWB{" "}
                {batches.length === 1 ? "batch" : "batches"}
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close airport drawer"
              className="h-8 w-8 shrink-0 p-0"
            >
              <RiCloseLine size={16} aria-hidden="true" />
            </Button>
          </div>

          <div className="border-b border-border px-4 py-2.5">
            {modifierSlot}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {batches.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                No pallets match these filters at {activeMeta.icao}.
              </p>
            ) : (
              batches.map((batch) => (
                <WarehouseBatchCard
                  key={batch.key}
                  batch={batch}
                  currentPilotId={currentPilotId}
                  remainingCap={remainingCap}
                  busyPalletIds={busyPalletIds}
                  onReserve={onReserve}
                  onUnreserve={onUnreserve}
                  onReserveAllOpen={onReserveAllOpen}
                  compact
                />
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
