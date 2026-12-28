import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  RiAlertLine,
  RiArrowDownSLine,
  RiArrowLeftLine,
  RiArrowRightLine,
  RiArrowUpSLine,
  RiBox3Line,
  RiCheckLine,
  RiCloseLine,
  RiEditLine,
  RiExternalLinkLine,
  RiFileCopyLine,
  RiFileList3Line,
  RiFlashlightLine,
  RiFlightLandLine,
  RiFlightTakeoffLine,
  RiLockLine,
  RiMapPin2Line,
  RiPlaneLine,
  RiRefreshLine,
  RiRouteLine,
  RiTeamLine,
} from "@remixicon/react";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { GlowCard } from "@/components/kokonut/glow-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill, type FlightStatus } from "@/components/ui/status-pill";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getCargoAirportMeta } from "@/lib/cargoAirports";
import { cn } from "@/lib/utils";
import {
  projectCargoCoords,
  WORLD_COUNTRY_PATHS,
} from "@/lib/worldMapPaths";
import { CargoPirepModal } from "@/components/cargo/CargoPirepModal";
import {
  useCancelPlannedCargoLegMutation,
  useClaimOpenCargoLegMutation,
  useCompleteCargoManifestMutation,
  useDepartCargoManifestMutation,
  useGetCargoDeckQuery,
  useGetCargoManifestChainQuery,
  useGetCargoManifestDetailQuery,
  useGetCargoManifestRouteOptionsQuery,
  usePlanCargoFutureLegsMutation,
  useToggleCargoLegHandoffMutation,
} from "@/store/api/cargoApi";
import { useAppSelector } from "@/store/hooks";
import type {
  CargoLiveStatusOut,
  CargoPalletOut,
  CargoRouteOptionOut,
  LandingCheck,
  ManifestStatus,
  UnloadedAction,
} from "@/types/cargo";

function extractApiError(error: unknown, fallback: string): string {
  const err = error as { status?: unknown; data?: { detail?: unknown } };
  const detail = err?.data?.detail;
  let message = fallback;
  if (typeof detail === "string" && detail.trim()) {
    message = detail;
  } else if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0] as { msg?: unknown };
    if (typeof first?.msg === "string") {
      message = first.msg;
    }
  }
  if (err?.status === 409 && !message.toLowerCase().includes("conflict")) {
    return `Conflict: ${message}`;
  }
  return message;
}

function manifestStatusPill(status: ManifestStatus): {
  pill: FlightStatus;
  label: string;
} {
  switch (status) {
    case "PLANNED":
      return { pill: "radar", label: "PLANNED" };
    case "LOADING":
      return { pill: "tod", label: "LOADING" };
    case "IN_FLIGHT":
      return { pill: "airborne", label: "IN FLIGHT" };
    case "AWAITING_PIREP":
      return { pill: "radar", label: "AWAITING PIREP" };
    case "COMPLETED":
      return { pill: "airborne", label: "COMPLETED" };
    case "CANCELLED":
      return { pill: "stopped", label: "CANCELLED" };
  }
}

function oryxGateLiveBadge(live?: CargoLiveStatusOut | null): {
  variant: "airborne" | "radar" | "stopped" | "outline";
  label: string;
} {
  if (!live || !live.state) {
    return { variant: "outline", label: "OryxGate: Offline" };
  }
  if (live.is_stopped) {
    return {
      variant: "stopped",
      label: `OryxGate: STOPPED${live.callsign ? ` · ${live.callsign}` : ""}`,
    };
  }
  if (live.is_actively_flying) {
    return {
      variant: "airborne",
      label: `OryxGate: AIRBORNE${live.callsign ? ` · ${live.callsign}` : ""}`,
    };
  }
  return {
    variant: "radar",
    label: `OryxGate: ${live.state}${live.callsign ? ` · ${live.callsign}` : ""}`,
  };
}

function landingCheckBadgeVariant(
  check: LandingCheck,
): "airborne" | "stopped" | "tod" | "outline" {
  if (check === "PASS") return "airborne";
  if (check === "FAIL") return "stopped";
  if (check === "PENDING") return "tod";
  return "outline";
}

function unloadedActionBadgeVariant(
  action: UnloadedAction,
): "airborne" | "gold" | "outline" | "radar" {
  if (action === "DELIVERED") return "airborne";
  if (action === "CARRIED_OVER") return "gold";
  if (action === "ONBOARD") return "radar";
  return "outline";
}

function formatUtcStamp(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 16).replace("T", " ")}Z`;
}

function shcForPallet(pallet: CargoPalletOut): string {
  const codes: string[] = [];
  if (pallet.notoc_code) codes.push(pallet.notoc_code);
  if (pallet.is_dangerous_goods && !codes.includes("CAO")) codes.push("CAO");
  if (pallet.is_q_prime && !codes.includes("VIC")) codes.push("VIC");
  return codes.length > 0 ? codes.join("/") : "—";
}

function FlightCenterSkeleton() {
  return (
    <div className="mx-auto max-w-[1440px] space-y-4 px-4 py-6 sm:px-6">
      <Skeleton className="h-16 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Skeleton className="h-96 rounded-xl lg:col-span-7" />
        <Skeleton className="h-96 rounded-xl lg:col-span-5" />
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

interface RouteMapPreviewProps {
  originIcao: string;
  selectedDestIcao: string;
  candidates: CargoRouteOptionOut[];
  onSelectIcao?: (icao: string) => void;
}

function buildGreatCircleArc(
  lon1: number,
  lat1: number,
  lon2: number,
  lat2: number,
  segments = 24,
): string {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const p1 = toRad(lat1);
  const l1 = toRad(lon1);
  const p2 = toRad(lat2);
  const l2 = toRad(lon2);

  const v1 = [Math.cos(p1) * Math.cos(l1), Math.cos(p1) * Math.sin(l1), Math.sin(p1)];
  const v2 = [Math.cos(p2) * Math.cos(l2), Math.cos(p2) * Math.sin(l2), Math.sin(p2)];
  const dot = Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
  const omega = Math.acos(dot);

  const pts: string[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    let x: number;
    let y: number;
    let z: number;
    if (omega < 1e-5) {
      x = v1[0];
      y = v1[1];
      z = v1[2];
    } else {
      const sinO = Math.sin(omega);
      const a = Math.sin((1 - t) * omega) / sinO;
      const b = Math.sin(t * omega) / sinO;
      x = a * v1[0] + b * v2[0];
      y = a * v1[1] + b * v2[1];
      z = a * v1[2] + b * v2[2];
    }
    const lat = toDeg(Math.atan2(z, Math.hypot(x, y)));
    const lon = toDeg(Math.atan2(y, x));
    const proj = projectCargoCoords(lon, lat);
    pts.push(`${i === 0 ? "M" : "L"}${proj.x.toFixed(1)},${proj.y.toFixed(1)}`);
  }
  return pts.join(" ");
}

function RouteMapPreview({
  originIcao,
  selectedDestIcao,
  candidates,
  onSelectIcao,
}: RouteMapPreviewProps) {
  const originMeta = getCargoAirportMeta(originIcao);
  const destMeta = selectedDestIcao ? getCargoAirportMeta(selectedDestIcao) : undefined;

  const { viewBox, unit, originPt, destPt, candidatePts, arcPath } = React.useMemo(() => {
    const oPt = originMeta
      ? projectCargoCoords(originMeta.lon, originMeta.lat)
      : projectCargoCoords(51.6081, 25.2731);

    const dPt =
      destMeta && selectedDestIcao !== originIcao
        ? projectCargoCoords(destMeta.lon, destMeta.lat)
        : null;

    const cPts = candidates
      .map((opt) => {
        const meta = getCargoAirportMeta(opt.icao);
        if (!meta) return null;
        return { opt, meta, ...projectCargoCoords(meta.lon, meta.lat) };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    // Fit origin, selected destination, and every cargo/out-of-range destination (never clip selected)
    const priorityPts = [
      oPt,
      ...(dPt ? [dPt] : []),
      ...cPts.filter((p) => p.opt.pallet_count > 0 || p.opt.icao === selectedDestIcao),
    ];
    const focusPoints = priorityPts.length > 1 ? priorityPts : [oPt, ...cPts];

    let minX = Math.min(...focusPoints.map((p) => p.x));
    let maxX = Math.max(...focusPoints.map((p) => p.x));
    let minY = Math.min(...focusPoints.map((p) => p.y));
    let maxY = Math.max(...focusPoints.map((p) => p.y));

    const padX = Math.max(85, (maxX - minX) * 0.22);
    const padY = Math.max(55, (maxY - minY) * 0.28);
    minX = Math.max(0, minX - padX);
    maxX = Math.min(1000, maxX + padX);
    minY = Math.max(0, minY - padY);
    maxY = Math.min(620, maxY + padY);

    let boxW = maxX - minX;
    let boxH = maxY - minY;
    const targetAspect = 16 / 9;
    if (boxW / Math.max(1, boxH) < targetAspect) {
      const targetW = Math.min(1000, boxH * targetAspect);
      const cx = (minX + maxX) / 2;
      minX = Math.max(0, Math.min(1000 - targetW, cx - targetW / 2));
      boxW = Math.min(1000 - minX, targetW);
    } else {
      const targetH = Math.min(620, boxW / targetAspect);
      const cy = (minY + maxY) / 2;
      minY = Math.max(0, Math.min(620 - targetH, cy - targetH / 2));
      boxH = Math.min(620 - minY, targetH);
    }

    const pathD =
      originMeta && destMeta && selectedDestIcao !== originIcao
        ? buildGreatCircleArc(originMeta.lon, originMeta.lat, destMeta.lon, destMeta.lat)
        : null;

    return {
      viewBox: `${minX.toFixed(1)} ${minY.toFixed(1)} ${boxW.toFixed(1)} ${boxH.toFixed(1)}`,
      unit: Math.max(0.32, boxW / 640),
      originPt: oPt,
      destPt: dPt,
      candidatePts: cPts,
      arcPath: pathD,
    };
  }, [originMeta, destMeta, selectedDestIcao, originIcao, candidates]);

  const showLabel = (opt: CargoRouteOptionOut) =>
    opt.icao === selectedDestIcao || opt.pallet_count > 0 || !opt.in_range;

  return (
    <div
      data-testid="flight-route-map"
      className="relative overflow-hidden rounded-xl border border-border bg-slate-50 dark:bg-slate-950"
    >
      <svg
        viewBox={viewBox}
        className="block h-56 w-full sm:h-64"
        role="img"
        aria-label={`Route map from ${originIcao}`}
      >
        <g>
          {WORLD_COUNTRY_PATHS.map((d, idx) => (
            <path
              key={idx}
              d={d}
              className="fill-slate-200 stroke-slate-300 dark:fill-slate-800 dark:stroke-slate-700"
              strokeWidth={0.6 * unit}
              strokeLinejoin="round"
            />
          ))}
        </g>

        {arcPath && (
          <path
            data-testid="route-great-circle-arc"
            d={arcPath}
            fill="none"
            className="stroke-brand"
            strokeWidth={2.2 * unit}
            strokeDasharray={`${5.5 * unit} ${3.5 * unit}`}
            strokeLinecap="round"
          />
        )}

        {candidatePts.map(({ opt, x, y }) => {
          const isChosen = opt.icao === selectedDestIcao;
          const isDisabled = !opt.in_range;
          const isHubStop = opt.pallet_count === 0 && !isChosen && !isDisabled;
          return (
            <g
              key={opt.icao}
              onClick={() => {
                if (!isDisabled && onSelectIcao) onSelectIcao(opt.icao);
              }}
              className={cn(isDisabled ? "cursor-not-allowed opacity-70" : "cursor-pointer")}
            >
              <circle
                cx={x}
                cy={y}
                r={(isChosen ? 5.2 : isHubStop ? 2.4 : 3.8) * unit}
                className={cn(
                  "stroke-card transition-all",
                  isDisabled
                    ? "fill-destructive"
                    : isChosen
                      ? "fill-brand"
                      : isHubStop
                        ? "fill-slate-400 dark:fill-slate-500"
                        : "fill-status-radar",
                )}
                strokeWidth={1.3 * unit}
              />
              {showLabel(opt) && (
                <text
                  x={x + 6 * unit}
                  y={y - 5 * unit}
                  fontSize={9.5 * unit}
                  className={cn(
                    "font-mono font-bold select-none",
                    isChosen
                      ? "fill-foreground"
                      : isDisabled
                        ? "fill-destructive"
                        : "fill-muted-foreground",
                  )}
                >
                  {opt.icao}
                </text>
              )}
            </g>
          );
        })}

        <g>
          <circle
            cx={originPt.x}
            cy={originPt.y}
            r={5.5 * unit}
            className="fill-brand stroke-card"
            strokeWidth={1.6 * unit}
          />
          <text
            x={originPt.x + 7 * unit}
            y={originPt.y + 3 * unit}
            fontSize={10 * unit}
            className="fill-foreground font-mono font-extrabold select-none"
          >
            {originIcao}
          </text>
        </g>

        {destPt && selectedDestIcao && (
          <circle
            cx={destPt.x}
            cy={destPt.y}
            r={8.2 * unit}
            fill="none"
            className="stroke-brand"
            strokeWidth={1.4 * unit}
          />
        )}
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-card/85 px-3.5 py-2 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-mono">
          <RiMapPin2Line className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          <span>
            {originIcao}
            {originMeta ? ` (${originMeta.city})` : ""}
          </span>
          <RiArrowRightLine className="h-3 w-3" aria-hidden="true" />
          <span>
            {selectedDestIcao && selectedDestIcao !== originIcao
              ? `${selectedDestIcao}${destMeta ? ` (${destMeta.city})` : ""}`
              : "Select destination"}
          </span>
        </span>
        <span className="font-mono text-[10px] uppercase">Great-Circle Preview</span>
      </div>
    </div>
  );
}

interface RouteOptionCardProps {
  option: CargoRouteOptionOut;
  selected: boolean;
  onSelect: (icao: string) => void;
}

function RouteOptionCard({ option, selected, onSelect }: RouteOptionCardProps) {
  const meta = getCargoAirportMeta(option.icao);
  const disabled = !option.in_range;

  return (
    <button
      type="button"
      data-testid={`route-option-${option.icao}`}
      disabled={disabled}
      onClick={() => onSelect(option.icao)}
      className={cn(
        "flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition-all",
        disabled
          ? "cursor-not-allowed border-destructive/30 bg-destructive/5 opacity-70"
          : selected
            ? "border-brand bg-primary/5 ring-2 ring-brand/25"
            : "border-border bg-card hover:border-brand/50 hover:bg-muted/30",
      )}
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-sm font-extrabold text-foreground">
            {option.icao}
          </span>
          {meta && (
            <span className="truncate text-xs text-muted-foreground">{meta.city}</span>
          )}
          <Badge variant="outline" className="font-mono text-[9.5px]">
            {option.tier}
          </Badge>
          {option.has_q_prime && (
            <Badge variant="gold" className="gap-0.5 font-mono text-[9.5px]">
              <RiFlashlightLine className="h-2.5 w-2.5" aria-hidden="true" />
              <span>Q-Prime</span>
            </Badge>
          )}
          {disabled && (
            <Badge variant="stopped" className="gap-0.5 font-mono text-[9.5px]">
              <RiLockLine className="h-2.5 w-2.5" aria-hidden="true" />
              <span>Locked</span>
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground">
          {option.pallet_count > 0 ? (
            <span>
              {option.pallet_count}{" "}
              {option.pallet_count === 1 ? "pallet" : "pallets"} (
              {option.total_weight_kg.toLocaleString("en-US")} kg)
            </span>
          ) : (
            <span>Hub / Refuel stop</span>
          )}
          {option.distance_nm !== null && (
            <>
              <span>&middot;</span>
              <span>{option.distance_nm.toLocaleString("en-US")} nm</span>
            </>
          )}
        </div>

        {option.reason && (
          <p className="text-[11px] font-medium text-destructive">{option.reason}</p>
        )}
      </div>

      {!disabled && (
        <div
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border",
            selected
              ? "border-brand bg-brand text-primary-foreground"
              : "border-border text-transparent",
          )}
        >
          <RiCheckLine className="h-3.5 w-3.5" aria-hidden="true" />
        </div>
      )}
    </button>
  );
}

export default function CargoFlightCenter() {
  const { manifestId: manifestIdParam } = useParams<{ manifestId: string }>();
  const navigate = useNavigate();
  const currentUser = useAppSelector((state) => state.auth.user);

  const manifestId = Number(manifestIdParam);
  const validManifestId = Number.isInteger(manifestId) && manifestId > 0;

  const {
    data: manifest,
    isLoading: manifestLoading,
    isError: manifestError,
    error: manifestFetchError,
    refetch: refetchManifest,
  } = useGetCargoManifestDetailQuery(manifestId, { skip: !validManifestId });

  const fleetId = manifest?.fleet_id ?? 0;

  const {
    data: deck,
    isFetching: deckFetching,
    refetch: refetchDeck,
  } = useGetCargoDeckQuery(fleetId, { skip: fleetId <= 0 });

  const {
    data: routeOptions,
    isFetching: routesFetching,
    refetch: refetchRoutes,
  } = useGetCargoManifestRouteOptionsQuery(manifestId, {
    skip: !manifest || manifest.status !== "LOADING",
  });

  const [departCargoManifest, { isLoading: isDeparting }] =
    useDepartCargoManifestMutation();
  const [completeCargoManifest, { isLoading: isCompleting }] =
    useCompleteCargoManifestMutation();

  const [selectedDestIcao, setSelectedDestIcao] = React.useState("");
  const [callsignInput, setCallsignInput] = React.useState("");
  const [arrivalPilotIdInput, setArrivalPilotIdInput] = React.useState("");
  const [dispatchMeta, setDispatchMeta] = React.useState<{
    briefing: string | null;
    simbriefUrl: string | null;
    flightawareUrl: string | null;
  }>({ briefing: null, simbriefUrl: null, flightawareUrl: null });
  const [copiedBriefing, setCopiedBriefing] = React.useState(false);
  const [pirepModalOpen, setPirepModalOpen] = React.useState(false);
  const [planOpen, setPlanOpen] = React.useState(false);
  const [nextLegDest, setNextLegDest] = React.useState("");
  const [nextLegHandoff, setNextLegHandoff] = React.useState(false);

  const { data: chainLegs = [], refetch: refetchChain } = useGetCargoManifestChainQuery(
    manifestId,
    { skip: !validManifestId },
  );
  const [planFutureLegs, { isLoading: isPlanningLegs }] = usePlanCargoFutureLegsMutation();
  const [toggleHandoff, { isLoading: isTogglingHandoff }] = useToggleCargoLegHandoffMutation();
  const [claimOpenLeg, { isLoading: isClaimingOpenLeg }] = useClaimOpenCargoLegMutation();
  const [cancelPlannedLeg, { isLoading: isCancellingLeg }] = useCancelPlannedCargoLegMutation();
  const [arrivalIcaoInput, setArrivalIcaoInput] = React.useState("");
  const [landingFpmInput, setLandingFpmInput] = React.useState("");
  const [departurePirepIdInput, setDeparturePirepIdInput] = React.useState("");
  const [arrivalPirepIdInput, setArrivalPirepIdInput] = React.useState("");
  const [routeSearch, setRouteSearch] = React.useState("");
  const [showHubStops, setShowHubStops] = React.useState(false);
  const [carryOverIds, setCarryOverIds] = React.useState<Set<string>>(() => new Set());
  const [copiedSimBrief, setCopiedSimBrief] = React.useState(false);
  const [clipboardError, setClipboardError] = React.useState<string | null>(null);
  const [errorBanner, setErrorBanner] = React.useState<string | null>(null);
  const [statusNotice, setStatusNotice] = React.useState<string | null>(null);

  // Seed default destination when route options or manifest load
  React.useEffect(() => {
    if (!manifest) return;
    if (manifest.status !== "LOADING") {
      setSelectedDestIcao(manifest.destination_icao);
      setArrivalIcaoInput(manifest.destination_icao);
      return;
    }

    if (
      manifest.destination_icao &&
      manifest.destination_icao !== manifest.origin_icao &&
      !selectedDestIcao
    ) {
      setSelectedDestIcao(manifest.destination_icao);
      return;
    }

    const firstRecommended = routeOptions?.recommended.find(
      (r) => r.in_range && r.icao !== manifest.origin_icao,
    );
    if (firstRecommended && !selectedDestIcao) {
      setSelectedDestIcao(firstRecommended.icao);
    }
  }, [manifest, routeOptions, selectedDestIcao]);

  React.useEffect(() => {
    if (!manifest || callsignInput) return;
    setCallsignInput(`QTR8${String(manifest.id).padStart(3, "0")}`);
  }, [manifest, callsignInput]);

  // Prune stale carry-over selections
  React.useEffect(() => {
    const activeSet = new Set((deck?.loaded_pallets ?? []).map((p) => p.pallet_id));
    setCarryOverIds((prev) => {
      const next = new Set<string>();
      for (const id of prev) {
        if (activeSet.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [deck?.loaded_pallets]);

  if (!validManifestId) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-center">
        <RiAlertLine size={32} className="mx-auto mb-3 text-destructive" aria-hidden="true" />
        <h1 className="text-xl font-bold text-foreground">Invalid manifest ID</h1>
        <Button className="mt-4" variant="outline" onClick={() => navigate("/cargo")}>
          Back to Cargo Fleet
        </Button>
      </div>
    );
  }

  if (manifestLoading) {
    return <FlightCenterSkeleton />;
  }

  if (manifestError || !manifest) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-center">
        <Card className="space-y-4 p-8">
          <RiAlertLine size={32} className="mx-auto text-destructive" aria-hidden="true" />
          <div className="space-y-1">
            <h1 className="text-xl font-bold text-foreground">
              Unable to load Flight Dispatch Center
            </h1>
            <p className="text-sm text-muted-foreground">
              {extractApiError(manifestFetchError, "Manifest not found or unreachable.")}
            </p>
          </div>
          <div className="flex justify-center gap-2">
            <Button variant="outline" onClick={() => navigate("/cargo")}>
              Back to Cargo Fleet
            </Button>
            <Button onClick={() => void refetchManifest()}>Retry</Button>
          </div>
        </Card>
      </div>
    );
  }

  const statusMeta = manifestStatusPill(manifest.status);
  const gateBadge = oryxGateLiveBadge(deck?.fleet.live_status);
  const isLoadingStage = manifest.status === "LOADING";
  const isInFlightStage =
    manifest.status === "IN_FLIGHT" || manifest.status === "AWAITING_PIREP";
  const isCompletedStage =
    manifest.status === "COMPLETED" || manifest.status === "CANCELLED";

  // Only use live deck pallets when the deck actually belongs to this manifest
  const deckMatchesManifest = Boolean(deck?.manifest && deck.manifest.id === manifest.id);
  const loadedPallets = deckMatchesManifest ? (deck?.loaded_pallets ?? []) : [];
  const totalPalletsCount =
    (isLoadingStage || isInFlightStage) && deckMatchesManifest
      ? loadedPallets.length || manifest.total_pallets
      : manifest.total_pallets;
  const totalWeightKg =
    (isLoadingStage || isInFlightStage) && deckMatchesManifest
      ? (deck?.total_weight_kg ?? manifest.total_weight_kg)
      : manifest.total_weight_kg;
  const totalWeightLbs =
    (deckMatchesManifest ? deck?.total_weight_lbs : undefined) ??
    manifest.total_weight_lbs ??
    Math.round(totalWeightKg * 2.20462);

  const allRouteCandidates = [
    ...(routeOptions?.recommended ?? []),
    ...(routeOptions?.hub_stops ?? []),
    ...(routeOptions?.out_of_range ?? []),
  ];
  const selectedRouteOption =
    allRouteCandidates.find((r) => r.icao === selectedDestIcao) ?? null;

  const maxRangeNm =
    routeOptions?.max_range_nm ?? deck?.fleet.profile?.max_range_nm ?? 4970;
  const selectedDistanceNm = selectedRouteOption?.distance_nm ?? null;
  const rangePct =
    selectedDistanceNm !== null && maxRangeNm > 0
      ? Math.min(100, Math.round((selectedDistanceNm / maxRangeNm) * 100))
      : 0;

  const isSelectedOrigin =
    Boolean(selectedDestIcao) &&
    selectedDestIcao.toUpperCase() === manifest.origin_icao.toUpperCase();
  const isSelectedOutOfRange = Boolean(
    selectedRouteOption && !selectedRouteOption.in_range,
  );

  // Delivery vs Through-cargo preview
  const deliverPallets = selectedDestIcao
    ? loadedPallets.filter(
        (p) => p.destination_icao.toUpperCase() === selectedDestIcao.toUpperCase(),
      )
    : [];
  const throughPallets = selectedDestIcao
    ? loadedPallets.filter(
        (p) => p.destination_icao.toUpperCase() !== selectedDestIcao.toUpperCase(),
      )
    : loadedPallets;
  const deliverWeightKg = deliverPallets.reduce((s, p) => s + p.weight_kg, 0);
  const throughWeightKg = throughPallets.reduce((s, p) => s + p.weight_kg, 0);

  // Strict crew / permission guards (never bypass when user ID is missing)
  const currentPilotId = currentUser?.id ?? null;
  const isDeparturePilot =
    currentPilotId !== null && currentPilotId === manifest.departure_pilot_id;
  const isAssignedPilot =
    currentPilotId !== null &&
    (currentPilotId === manifest.departure_pilot_id ||
      currentPilotId === manifest.arrival_pilot_id);

  const canConfirmDepart =
    isLoadingStage &&
    isDeparturePilot &&
    totalPalletsCount > 0 &&
    selectedDestIcao.length === 4 &&
    !isSelectedOrigin &&
    !isSelectedOutOfRange;

  const handleCopySimBrief = async () => {
    setClipboardError(null);
    const palletWord = totalPalletsCount === 1 ? "pallet" : "pallets";
    const reg = deck?.fleet.registration ?? `Fleet #${manifest.fleet_id}`;
    const routeText =
      selectedDestIcao && selectedDestIcao !== manifest.origin_icao
        ? `${manifest.origin_icao}-${selectedDestIcao}`
        : manifest.origin_icao;
    const text = `Payload: ${totalWeightKg.toLocaleString("en-US")} kg (${totalWeightLbs.toLocaleString("en-US")} lbs) — ${totalPalletsCount} ${palletWord} (${reg} · ${routeText})`;
    try {
      if (!navigator?.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(text);
      setCopiedSimBrief(true);
      window.setTimeout(() => setCopiedSimBrief(false), 2200);
    } catch {
      setClipboardError(
        `Could not write to clipboard automatically. Copy manually: ${text}`,
      );
    }
  };

  const handleSelectRoute = (icao: string) => {
    setErrorBanner(null);
    const clean = icao.toUpperCase();
    if (clean === manifest.origin_icao.toUpperCase()) {
      setErrorBanner(`Cannot dispatch to origin airport (${manifest.origin_icao}).`);
      return;
    }
    const candidate = allRouteCandidates.find((r) => r.icao === clean);
    if (candidate && !candidate.in_range) {
      setErrorBanner(candidate.reason ?? `${clean} is outside aircraft range.`);
      return;
    }
    setSelectedDestIcao(clean);
  };

  const handleConfirmDepart = async () => {
    if (!canConfirmDepart) return;
    setErrorBanner(null);
    setStatusNotice(null);

    const parsedArrival =
      manifest.mode === "LIVE" && arrivalPilotIdInput.trim()
        ? Number.parseInt(arrivalPilotIdInput.trim(), 10)
        : undefined;
    if (
      manifest.mode === "LIVE" &&
      arrivalPilotIdInput.trim() &&
      !Number.isFinite(parsedArrival)
    ) {
      setErrorBanner("Arrival co-pilot ID must be a valid numeric pilot ID.");
      return;
    }

    try {
      const updated = await departCargoManifest({
        manifestId: manifest.id,
        destination_icao: selectedDestIcao.toUpperCase(),
        callsign: callsignInput.trim().toUpperCase() || undefined,
        arrival_pilot_id: parsedArrival,
      }).unwrap();
      setDispatchMeta({
        briefing: updated.briefing ?? null,
        simbriefUrl: updated.simbrief_url ?? null,
        flightawareUrl: updated.flightaware_url ?? null,
      });
      setArrivalIcaoInput(updated.destination_icao);
      setStatusNotice(
        `Dispatched ${updated.origin_icao} -> ${updated.destination_icao}. Manifest #${updated.id} is now IN FLIGHT.`,
      );
    } catch (err) {
      setErrorBanner(extractApiError(err, "Could not confirm dispatch & departure."));
    }
  };

  const activeBriefing = dispatchMeta.briefing ?? manifest?.briefing ?? null;
  const activeSimbriefUrl = dispatchMeta.simbriefUrl ?? manifest?.simbrief_url ?? null;
  const activeFlightawareUrl =
    dispatchMeta.flightawareUrl ?? manifest?.flightaware_url ?? null;

  const handleCopyBriefing = async () => {
    if (!activeBriefing) return;
    setClipboardError(null);
    try {
      await navigator.clipboard.writeText(activeBriefing);
      setCopiedBriefing(true);
      setStatusNotice("Copied cargo dispatch briefing to clipboard.");
      window.setTimeout(() => setCopiedBriefing(false), 2000);
    } catch {
      setClipboardError("Could not write to clipboard automatically.");
    }
  };

  const toggleCarryOver = (palletId: string) => {
    setCarryOverIds((prev) => {
      const next = new Set(prev);
      if (next.has(palletId)) next.delete(palletId);
      else next.add(palletId);
      return next;
    });
  };

  const handleCompleteFlight = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanArrival = arrivalIcaoInput.trim().toUpperCase();
    if (cleanArrival.length !== 4) {
      setErrorBanner("Arrival ICAO must be a 4-letter airport code.");
      return;
    }

    const parsedFpm = landingFpmInput.trim()
      ? Number.parseInt(landingFpmInput.trim(), 10)
      : undefined;
    if (landingFpmInput.trim() && !Number.isFinite(parsedFpm)) {
      setErrorBanner("Landing rate (fpm) must be a valid integer.");
      return;
    }

    const parsedDepPirep = departurePirepIdInput.trim()
      ? Number.parseInt(departurePirepIdInput.trim(), 10)
      : undefined;
    if (departurePirepIdInput.trim() && !Number.isFinite(parsedDepPirep)) {
      setErrorBanner("Departure PIREP ID must be a numeric ID.");
      return;
    }

    const parsedArrPirep =
      manifest.mode === "LIVE" && arrivalPirepIdInput.trim()
        ? Number.parseInt(arrivalPirepIdInput.trim(), 10)
        : undefined;
    if (
      manifest.mode === "LIVE" &&
      arrivalPirepIdInput.trim() &&
      !Number.isFinite(parsedArrPirep)
    ) {
      setErrorBanner("Arrival PIREP ID must be a numeric ID.");
      return;
    }

    const carryList = loadedPallets
      .filter(
        (p) =>
          p.destination_icao.toUpperCase() !== cleanArrival &&
          carryOverIds.has(p.pallet_id),
      )
      .map((p) => p.pallet_id);

    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const completed = await completeCargoManifest({
        manifestId: manifest.id,
        arrival_icao: cleanArrival,
        landing_fpm: parsedFpm,
        departure_pirep_id: parsedDepPirep,
        arrival_pirep_id: manifest.mode === "LIVE" ? parsedArrPirep : undefined,
        carry_over_pallet_ids: carryList,
      }).unwrap();
      setStatusNotice(
        `Flight completed at ${completed.destination_icao} (${completed.total_pallets} ${
          completed.total_pallets === 1 ? "pallet" : "pallets"
        } processed).`,
      );
      void refetchManifest();
    } catch (err) {
      setErrorBanner(extractApiError(err, "Could not complete cargo flight."));
    }
  };

  const displayDest =
    isLoadingStage && manifest.destination_icao === manifest.origin_icao
      ? selectedDestIcao || "TBD"
      : manifest.destination_icao;

  const sortedItems = [...manifest.items].sort((a, b) =>
    a.slot_code.localeCompare(b.slot_code),
  );
  const notocIds = new Set(manifest.notoc_items.map((item) => item.pallet_id));
  const cleanArrivalUpper = arrivalIcaoInput.trim().toUpperCase();
  const hasNotoc = manifest.has_notoc || notocIds.size > 0;

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 px-4 py-5 sm:px-6">
      {/* Header Bar */}
      <header className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          {isLoadingStage ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigate(`/cargo/dispatch/${manifest.fleet_id}`)}
              className="gap-1.5 px-2 text-muted-foreground hover:text-foreground"
            >
              <RiArrowLeftLine className="h-4 w-4" aria-hidden="true" />
              <span>Load Bay</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigate("/cargo")}
              className="gap-1.5 px-2 text-muted-foreground hover:text-foreground"
            >
              <RiArrowLeftLine className="h-4 w-4" aria-hidden="true" />
              <span>Cargo Fleet</span>
            </Button>
          )}

          <div className="h-5 w-px bg-border" />

          <div className="flex flex-wrap items-center gap-2">
            <RiRouteLine className="h-5 w-5 text-brand" aria-hidden="true" />
            <h1 className="font-mono text-base font-extrabold tracking-tight text-foreground">
              Manifest #{manifest.id}
            </h1>
            <Badge variant="outline" className="font-mono text-[11px]">
              {manifest.origin_icao} &rarr; {displayDest}
            </Badge>
            <Badge
              variant={manifest.mode === "LIVE" ? "airborne" : "burgundy"}
              className="font-mono text-[10px] font-bold"
            >
              {manifest.mode}
            </Badge>
            <StatusPill status={statusMeta.pill} label={statusMeta.label} />
            {isInFlightStage && (
              <Badge
                data-testid="oryxgate-live-badge"
                variant={gateBadge.variant}
                className="font-mono text-[10px]"
              >
                {gateBadge.label}
              </Badge>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void refetchManifest();
              if (fleetId > 0) void refetchDeck();
              if (isLoadingStage) void refetchRoutes();
            }}
            disabled={deckFetching || routesFetching}
            className="gap-1.5"
          >
            <RiRefreshLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </Button>

          {isLoadingStage && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate(`/cargo/dispatch/${manifest.fleet_id}`)}
              className="gap-1.5"
            >
              <RiEditLine className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit Deck</span>
            </Button>
          )}

          {isLoadingStage && isDeparturePilot && (
            <Button
              type="button"
              size="sm"
              loading={isDeparting}
              disabled={!canConfirmDepart}
              onClick={() => void handleConfirmDepart()}
              className="gap-1.5 bg-brand text-white hover:bg-brand-dark"
            >
              <RiFlightTakeoffLine className="h-4 w-4" aria-hidden="true" />
              <span>Confirm Dispatch &amp; Depart</span>
            </Button>
          )}

          {isInFlightStage && isAssignedPilot && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPirepModalOpen(true)}
              className="gap-1.5"
            >
              <RiFileList3Line className="h-4 w-4" aria-hidden="true" />
              <span>File PIREP</span>
            </Button>
          )}
        </div>
      </header>

      {/* Multi-Leg Chain Stepper (max 3 legs, global roaming — no OTHH return required) */}
      {(chainLegs.length > 1 || (manifest.leg_number ?? 1) < 3) && (
        <section
          aria-label="Route Chain"
          data-testid="multileg-chain-stepper"
          className="space-y-2.5 rounded-xl border border-border bg-card p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                <RiRouteLine className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Route Chain ({chainLegs.length || 1}/3 legs)</span>
              </span>
              {chainLegs.map((leg) => {
                const isCurrent = leg.id === manifest.id;
                const pirepBadge =
                  leg.departure_pirep_status === "APPROVED"
                    ? "PIREP Approved"
                    : leg.departure_pirep_status === "REJECTED"
                      ? "PIREP Rejected"
                      : leg.departure_pirep_id
                        ? `PIREP #${leg.departure_pirep_id}`
                        : null;
                return (
                  <div
                    key={leg.id}
                    className={cn(
                      "flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-mono",
                      isCurrent
                        ? "border-primary bg-primary/10 text-foreground font-bold"
                        : "border-border bg-muted/25 text-muted-foreground",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => navigate(`/cargo/flights/${leg.id}`)}
                      className="hover:underline"
                    >
                      Leg {leg.leg_number ?? 1}: {leg.origin_icao}&rarr;{leg.destination_icao}
                    </button>
                    <Badge variant="outline" className="px-1.5 py-0 text-[9px]">
                      {leg.status}
                    </Badge>
                    {leg.open_for_handoff && (
                      <Badge variant="tod" className="px-1.5 py-0 text-[9px]">
                        OPEN
                      </Badge>
                    )}
                    {pirepBadge && (
                      <Badge
                        variant={
                          leg.departure_pirep_status === "APPROVED"
                            ? "airborne"
                            : leg.departure_pirep_status === "REJECTED"
                              ? "stopped"
                              : "outline"
                        }
                        className="px-1.5 py-0 text-[9px]"
                      >
                        {pirepBadge}
                      </Badge>
                    )}
                    {leg.status === "PLANNED" &&
                      currentPilotId === leg.departure_pilot_id && (
                        <>
                          <button
                            type="button"
                            disabled={isTogglingHandoff}
                            onClick={() => {
                              void toggleHandoff({
                                manifestId: leg.id,
                                open_for_handoff: !leg.open_for_handoff,
                              })
                                .unwrap()
                                .then(() => void refetchChain())
                                .catch((err) =>
                                  setErrorBanner(
                                    extractApiError(err, "Could not update handoff."),
                                  ),
                                );
                            }}
                            className="ml-1 underline text-[10px] hover:text-foreground"
                          >
                            {leg.open_for_handoff ? "Take Back" : "Open Handoff"}
                          </button>
                          <button
                            type="button"
                            disabled={isCancellingLeg}
                            onClick={() => {
                              void cancelPlannedLeg(leg.id)
                                .unwrap()
                                .then(() => void refetchChain())
                                .catch((err) =>
                                  setErrorBanner(
                                    extractApiError(err, "Could not cancel leg."),
                                  ),
                                );
                            }}
                            className="text-destructive underline text-[10px]"
                          >
                            Cancel
                          </button>
                        </>
                      )}
                    {leg.open_for_handoff &&
                      (leg.status === "PLANNED" || leg.status === "LOADING") &&
                      currentPilotId !== leg.departure_pilot_id && (
                        <button
                          type="button"
                          disabled={isClaimingOpenLeg}
                          onClick={() => {
                            void claimOpenLeg(leg.id)
                              .unwrap()
                              .then(() => {
                                void refetchChain();
                                void refetchManifest();
                              })
                              .catch((err) =>
                                setErrorBanner(extractApiError(err, "Could not claim leg.")),
                              );
                          }}
                          className="ml-1 font-bold text-primary underline text-[10px]"
                        >
                          Claim Leg
                        </button>
                      )}
                  </div>
                );
              })}
            </div>

            {isDeparturePilot &&
              (isLoadingStage || isInFlightStage) &&
              chainLegs.length < 3 &&
              manifest.destination_icao !== manifest.origin_icao && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPlanOpen((prev) => !prev)}
                  className="h-7 gap-1 px-2.5 text-[11px]"
                >
                  <RiRouteLine className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Plan Next Leg</span>
                </Button>
              )}
          </div>

          {planOpen && chainLegs.length < 3 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const dest = nextLegDest.trim().toUpperCase();
                if (dest.length !== 4) {
                  setErrorBanner("Enter a 4-letter destination ICAO for the next leg.");
                  return;
                }
                const lastLeg = chainLegs[chainLegs.length - 1] ?? manifest;
                void planFutureLegs({
                  manifestId: lastLeg.id,
                  legs: [{ destination_icao: dest, open_for_handoff: nextLegHandoff }],
                })
                  .unwrap()
                  .then(() => {
                    setNextLegDest("");
                    setNextLegHandoff(false);
                    setPlanOpen(false);
                    setStatusNotice(`Planned next leg -> ${dest}.`);
                    void refetchChain();
                  })
                  .catch((err) =>
                    setErrorBanner(extractApiError(err, "Could not plan next leg.")),
                  );
              }}
              className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-2.5"
            >
              <span className="font-mono text-xs text-muted-foreground">
                From {(chainLegs[chainLegs.length - 1] ?? manifest).destination_icao} &rarr;
              </span>
              <Input
                mono
                maxLength={4}
                value={nextLegDest}
                onChange={(e) => setNextLegDest(e.target.value.toUpperCase())}
                placeholder="Dest ICAO"
                aria-label="Next leg destination ICAO"
                className="h-7 w-28 text-xs"
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={nextLegHandoff}
                  onChange={(e) => setNextLegHandoff(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-border accent-primary"
                />
                <span>Open for handoff</span>
              </label>
              <Button
                type="submit"
                size="sm"
                loading={isPlanningLegs}
                className="h-7 px-3 text-xs"
              >
                Add Leg
              </Button>
            </form>
          )}
        </section>
      )}

      <CargoPirepModal
        open={pirepModalOpen}
        onOpenChange={setPirepModalOpen}
        manifestId={manifest.id}
        onSubmitted={(res) => {
          setStatusNotice(
            res.dual_pilot
              ? `Submitted PIREPs #${res.departure_pirep_id} (${res.p1_flight_time}) & #${res.arrival_pirep_id} (${res.p2_flight_time}).`
              : `Submitted PIREP #${res.departure_pirep_id} (${res.p1_flight_time}).`,
          );
          void refetchManifest();
          void refetchChain();
        }}
      />

      {/* Banners */}
      {errorBanner && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex items-center gap-2">
            <RiAlertLine className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            aria-label="Dismiss error"
            className="rounded p-1 hover:bg-destructive/15"
          >
            <RiCloseLine className="h-4 w-4" />
          </button>
        </div>
      )}

      {clipboardError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive"
        >
          <div className="flex items-center gap-2">
            <RiAlertLine className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="font-mono">{clipboardError}</span>
          </div>
          <button
            type="button"
            onClick={() => setClipboardError(null)}
            aria-label="Dismiss clipboard error"
            className="rounded p-1 hover:bg-destructive/15"
          >
            <RiCloseLine className="h-4 w-4" />
          </button>
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-status-airborne/40 bg-status-airborne/10 px-4 py-3 text-sm font-medium text-status-airborne"
        >
          <div className="flex items-center gap-2">
            <RiCheckLine className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{statusNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Dismiss notice"
            className="rounded p-1 hover:bg-status-airborne/15"
          >
            <RiCloseLine className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ===================== LOADING PHASE ===================== */}
      {isLoadingStage && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
          {/* Left: Smart Route Selector */}
          <Card className="lg:col-span-5">
            <CardHeader className="border-b border-border/70 px-4 py-3">
              <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide">
                <RiRouteLine className="h-4 w-4 text-brand" aria-hidden="true" />
                <span>Smart Route Selector</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 p-4">
              <ShimmerInput
                sizeVariant="sm"
                mono
                value={routeSearch}
                onChange={(e) => setRouteSearch(e.target.value.toUpperCase())}
                onClear={() => setRouteSearch("")}
                placeholder="Filter ICAO or city..."
                aria-label="Filter route destinations"
              />

              <div className="max-h-[430px] space-y-4 overflow-y-auto pr-1">
              {routesFetching && !routeOptions ? (
                <div className="space-y-2">
                  <Skeleton className="h-16 w-full rounded-xl" />
                  <Skeleton className="h-16 w-full rounded-xl" />
                </div>
              ) : (
                (() => {
                  const q = routeSearch.trim().toLowerCase();
                  const matchesQuery = (opt: CargoRouteOptionOut) => {
                    if (!q) return true;
                    const meta = getCargoAirportMeta(opt.icao);
                    return (
                      opt.icao.toLowerCase().includes(q) ||
                      Boolean(meta?.city.toLowerCase().includes(q))
                    );
                  };
                  const rec = (routeOptions?.recommended ?? []).filter(matchesQuery);
                  const hubs = (routeOptions?.hub_stops ?? []).filter(matchesQuery);
                  const oor = (routeOptions?.out_of_range ?? []).filter(matchesQuery);
                  const hubsExpanded = showHubStops || q.length > 0;

                  return (
                    <>
                      <div className="space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          Recommended Destinations ({rec.length})
                        </p>
                        {rec.length === 0 ? (
                          <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                            {q
                              ? "No recommended destinations match your filter."
                              : "No direct destination deliveries loaded yet. Expand Hub & Fuel Stops below or load pallets on the deck."}
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {rec.map((opt) => (
                              <RouteOptionCard
                                key={opt.icao}
                                option={opt}
                                selected={selectedDestIcao === opt.icao}
                                onSelect={handleSelectRoute}
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      {hubs.length > 0 && (
                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() => setShowHubStops((prev) => !prev)}
                            aria-expanded={hubsExpanded}
                            className="flex w-full items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground"
                          >
                            <span>Hub &amp; Fuel Stops ({hubs.length})</span>
                            {hubsExpanded ? (
                              <RiArrowUpSLine className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <RiArrowDownSLine className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                          {hubsExpanded && (
                            <div className="space-y-2">
                              {hubs.map((opt) => (
                                <RouteOptionCard
                                  key={opt.icao}
                                  option={opt}
                                  selected={selectedDestIcao === opt.icao}
                                  onSelect={handleSelectRoute}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {oor.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-destructive">
                            Out of Range / Unavailable ({oor.length})
                          </p>
                          <div className="space-y-2">
                            {oor.map((opt) => (
                              <RouteOptionCard
                                key={opt.icao}
                                option={opt}
                                selected={false}
                                onSelect={handleSelectRoute}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()
              )}
              </div>
            </CardContent>
          </Card>

          {/* Right: Map Preview, Outcome Summary, Crew Panel */}
          <div className="space-y-4 lg:col-span-7">
            <Card>
              <CardHeader className="border-b border-border/70 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide">
                    <RiPlaneLine className="h-4 w-4 text-brand" aria-hidden="true" />
                    <span>Route Arc &amp; Range</span>
                  </CardTitle>
                  <span className="font-mono text-xs text-muted-foreground">
                    Max Range: {maxRangeNm.toLocaleString("en-US")} nm
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 p-4">
                <RouteMapPreview
                  originIcao={manifest.origin_icao}
                  selectedDestIcao={selectedDestIcao}
                  candidates={allRouteCandidates}
                  onSelectIcao={handleSelectRoute}
                />

                {/* Distance vs Range Bar */}
                <div className="space-y-1.5 rounded-lg border border-brand-gold/35 bg-muted/25 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-brand-gold"
                        aria-hidden="true"
                      />
                      <span>Great-Circle Distance</span>
                    </span>
                    <span className="font-mono font-bold text-foreground">
                      {selectedDistanceNm !== null ? (
                        <>
                          <span>
                            {selectedDistanceNm.toLocaleString("en-US")} /{" "}
                            {maxRangeNm.toLocaleString("en-US")} nm{" "}
                          </span>
                          <span className="text-brand-gold">({rangePct}%)</span>
                        </>
                      ) : (
                        "Select a destination airport"
                      )}
                    </span>
                  </div>
                  <Progress
                    value={rangePct}
                    indicatorClassName={
                      isSelectedOutOfRange
                        ? "bg-destructive"
                        : "bg-gradient-to-r from-[var(--cargo-progress)] via-[var(--cargo-progress)] to-brand-gold"
                    }
                  />
                </div>

                {/* Delivery vs Through-Cargo Outcome Preview */}
                <div
                  data-testid="outcome-preview"
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                >
                  <div className="rounded-lg border border-status-airborne/30 bg-status-airborne/10 p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-status-airborne">
                      Delivering at {selectedDestIcao || "Destination"}
                    </p>
                    <p className="mt-1 font-mono text-base font-extrabold text-foreground">
                      {deliverPallets.length} deliver
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {deliverWeightKg.toLocaleString("en-US")} kg unloaded on arrival
                    </p>
                  </div>

                  <div className="rounded-lg border border-border bg-muted/30 p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Through-Cargo Outcome
                    </p>
                    <p className="mt-1 font-mono text-base font-extrabold text-foreground">
                      {throughPallets.length} stay onboard / drop open
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {throughWeightKg.toLocaleString("en-US")} kg continuing or short-dropped
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Crew & Dispatch Details Card */}
            <Card>
              <CardHeader className="border-b border-border/70 px-4 py-3">
                <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide">
                  <RiTeamLine className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span>Crew Assignment &amp; Flight Filing</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="flight-callsign"
                      className="block text-xs font-semibold text-muted-foreground"
                    >
                      Flight Callsign
                    </label>
                    <Input
                      id="flight-callsign"
                      mono
                      maxLength={16}
                      placeholder={`QTR8${String(manifest.id).padStart(3, "0")}`}
                      value={callsignInput}
                      onChange={(e) => setCallsignInput(e.target.value.toUpperCase())}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {manifest.mode === "LIVE"
                        ? "Creates a timeless IF v3 Cargo schedule automatically on Depart."
                        : "Stored with your local VIRTUAL manifest and SimBrief link."}
                    </p>
                  </div>

                  {manifest.mode === "LIVE" ? (
                    <div className="space-y-1">
                      <label
                        htmlFor="flight-arrival-pilot-id"
                        className="block text-xs font-semibold text-muted-foreground"
                      >
                        Arrival Co-Pilot ID (LIVE split leg, optional)
                      </label>
                      <Input
                        id="flight-arrival-pilot-id"
                        mono
                        type="number"
                        placeholder="Co-pilot numeric ID"
                        value={arrivalPilotIdInput}
                        onChange={(e) => setArrivalPilotIdInput(e.target.value)}
                      />
                    </div>
                  ) : (
                    <div className="flex items-end">
                      <p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                        VIRTUAL flight — single-pilot leg (Pilot #{manifest.departure_pilot_id})
                      </p>
                    </div>
                  )}
                </div>

                {!isDeparturePilot && (
                  <div
                    role="note"
                    className="flex items-center gap-2 rounded-lg border border-status-tod/40 bg-status-tod/10 px-3 py-2 text-xs text-foreground"
                  >
                    <RiLockLine className="h-4 w-4 shrink-0 text-status-tod" aria-hidden="true" />
                    <span>
                      Signed in as co-pilot / observer. Only Departure Pilot #
                      {manifest.departure_pilot_id} can confirm dispatch &amp; departure.
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* ===================== IN_FLIGHT / AWAITING_PIREP PHASE ===================== */}
      {isInFlightStage && (
        <div className="space-y-4">
          {/* Separate DB vs OryxGate Live Status Banner */}
          <Card className="border-brand/40">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Active Cargo Sector &middot; {deck?.fleet.registration ?? `Fleet #${manifest.fleet_id}`}
                </p>
                <p className="font-mono text-base font-extrabold text-foreground">
                  {manifest.origin_icao} &rarr; {manifest.destination_icao} &middot;{" "}
                  {totalPalletsCount} {totalPalletsCount === 1 ? "pallet" : "pallets"} (
                  {totalWeightKg.toLocaleString("en-US")} kg)
                </p>
                <p className="font-mono text-[11px] text-muted-foreground">
                  Schedule ID: <span className="font-semibold text-foreground">{manifest.schedule_id}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={statusMeta.pill} label={`DB: ${statusMeta.label}`} />
                <Badge variant={gateBadge.variant} className="font-mono text-xs">
                  {gateBadge.label}
                </Badge>
              </div>
            </CardContent>
          </Card>

          {/* Unified Dispatch Links & Briefing Card (LIVE & VIRTUAL) */}
          {(activeSimbriefUrl || activeFlightawareUrl || activeBriefing) && (
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Flight Dispatch Links &amp; Briefing
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Pre-filled route, aircraft type, callsign, and cargo payload for this sector.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeSimbriefUrl && (
                    <a
                      href={activeSimbriefUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                    >
                      <RiExternalLinkLine className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Open in SimBrief</span>
                    </a>
                  )}
                  {activeFlightawareUrl && (
                    <a
                      href={activeFlightawareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted/60"
                    >
                      <RiRouteLine className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>FlightAware</span>
                    </a>
                  )}
                  {activeBriefing && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleCopyBriefing()}
                      className="h-8 gap-1.5 text-xs"
                    >
                      {copiedBriefing ? (
                        <RiCheckLine className="h-3.5 w-3.5 text-status-airborne" aria-hidden="true" />
                      ) : (
                        <RiFileCopyLine className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedBriefing ? "Copied Briefing" : "Copy Briefing"}</span>
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Complete Leg / Unload Card (assigned crew only) */}
          {!isAssignedPilot ? (
            <Card className="border-border bg-muted/20">
              <CardContent className="flex items-center gap-2 p-4 text-xs text-muted-foreground">
                <RiLockLine className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Read-only view. Only Departure Pilot #{manifest.departure_pilot_id}
                  {manifest.mode === "LIVE" &&
                  manifest.arrival_pilot_id !== manifest.departure_pilot_id
                    ? ` or Arrival Pilot #${manifest.arrival_pilot_id}`
                    : ""}{" "}
                  can complete and unload this flight.
                </span>
              </CardContent>
            </Card>
          ) : (
          <Card className="border-2 border-brand/40">
            <CardHeader className="border-b border-border/70 px-4 py-3">
              <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide">
                <RiFlightLandLine className="h-4 w-4 text-brand" aria-hidden="true" />
                <span>Complete Leg &amp; Unload Manifest</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              <form onSubmit={(e) => void handleCompleteFlight(e)} className="space-y-4">
                <div
                  className={cn(
                    "grid grid-cols-1 gap-3",
                    manifest.mode === "LIVE" ? "sm:grid-cols-5" : "sm:grid-cols-4",
                  )}
                >
                  <div className="space-y-1">
                    <label
                      htmlFor="flight-arrival-icao"
                      className="block text-xs font-semibold text-muted-foreground"
                    >
                      Arrival ICAO
                    </label>
                    <Input
                      id="flight-arrival-icao"
                      mono
                      maxLength={4}
                      placeholder="e.g. EBLG"
                      value={arrivalIcaoInput}
                      onChange={(e) =>
                        setArrivalIcaoInput(e.target.value.toUpperCase())
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="flight-landing-fpm"
                      className="block text-xs font-semibold text-muted-foreground"
                    >
                      Landing Rate (fpm)
                    </label>
                    <Input
                      id="flight-landing-fpm"
                      mono
                      type="number"
                      placeholder="e.g. -180"
                      value={landingFpmInput}
                      onChange={(e) => setLandingFpmInput(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="flight-dep-pirep-id"
                      className="block text-xs font-semibold text-muted-foreground"
                    >
                      {manifest.mode === "LIVE" ? "Departure PIREP ID" : "PIREP ID (optional)"}
                    </label>
                    <Input
                      id="flight-dep-pirep-id"
                      mono
                      type="number"
                      placeholder="e.g. 9042"
                      value={departurePirepIdInput}
                      onChange={(e) => setDeparturePirepIdInput(e.target.value)}
                    />
                  </div>

                  {manifest.mode === "LIVE" && (
                    <div className="space-y-1">
                      <label
                        htmlFor="flight-arr-pirep-id"
                        className="block text-xs font-semibold text-muted-foreground"
                      >
                        Arrival PIREP ID
                      </label>
                      <Input
                        id="flight-arr-pirep-id"
                        mono
                        type="number"
                        placeholder="e.g. 9048"
                        value={arrivalPirepIdInput}
                        onChange={(e) => setArrivalPirepIdInput(e.target.value)}
                      />
                    </div>
                  )}

                  <div className="flex items-end">
                    <Button
                      type="submit"
                      loading={isCompleting}
                      disabled={cleanArrivalUpper.length !== 4}
                      className="w-full gap-2 bg-brand text-white hover:bg-brand-dark"
                    >
                      <RiFlightLandLine className="h-4 w-4" aria-hidden="true" />
                      <span>Complete Flight &amp; Unload</span>
                    </Button>
                  </div>
                </div>

                {loadedPallets.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-border bg-muted/25 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Multi-Stop Carry-Over Selection
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Matching {cleanArrivalUpper || "arrival"} pallets deliver automatically;
                        check through-cargo to keep onboard for next leg.
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {loadedPallets.map((pallet) => {
                        const isFinalDest =
                          cleanArrivalUpper.length === 4 &&
                          pallet.destination_icao.toUpperCase() === cleanArrivalUpper;
                        const isCarryOver =
                          !isFinalDest && carryOverIds.has(pallet.pallet_id);

                        return (
                          <label
                            key={pallet.pallet_id}
                            className="flex cursor-pointer items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-2 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                disabled={isFinalDest}
                                checked={isCarryOver}
                                onChange={() => toggleCarryOver(pallet.pallet_id)}
                                aria-label={`Carry over ${pallet.pallet_id}`}
                                className="h-3.5 w-3.5 rounded border-border accent-primary"
                              />
                              <div className="min-w-0">
                                <div className="truncate font-mono font-bold text-foreground">
                                  {pallet.pallet_id}
                                </div>
                                <div className="truncate text-[10px] text-muted-foreground">
                                  {pallet.current_slot_code ?? "—"} &middot; Dest{" "}
                                  {pallet.destination_icao}
                                </div>
                              </div>
                            </div>

                            <Badge
                              variant={
                                isFinalDest ? "airborne" : isCarryOver ? "gold" : "outline"
                              }
                              className="shrink-0 font-mono text-[9px]"
                            >
                              {isFinalDest
                                ? "DELIVER"
                                : isCarryOver
                                  ? "CARRY OVER"
                                  : "DROP OPEN"}
                            </Badge>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </form>
            </CardContent>
          </Card>
          )}
        </div>
      )}

      {/* ===================== COMPLETED / CANCELLED POST-FLIGHT SUMMARY ===================== */}
      {isCompletedStage && (
        <Card data-testid="post-flight-summary">
          <CardHeader className="border-b border-border/70 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide">
                <RiCheckLine className="h-4 w-4 text-status-airborne" aria-hidden="true" />
                <span>Post-Flight Summary</span>
              </CardTitle>
              <Button variant="outline" size="sm" onClick={() => navigate("/cargo")}>
                Return to Cargo Fleet
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 p-4">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/25 p-4 font-mono text-xs sm:grid-cols-4">
              <div>
                <span className="text-[10px] uppercase text-muted-foreground">Sector</span>
                <p className="font-bold text-foreground">
                  {manifest.origin_icao} &rarr; {manifest.destination_icao}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-muted-foreground">Payload</span>
                <p className="font-bold text-foreground">
                  {manifest.total_pallets}{" "}
                  {manifest.total_pallets === 1 ? "pallet" : "pallets"} &middot;{" "}
                  {manifest.total_weight_kg.toLocaleString("en-US")} kg
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-muted-foreground">
                  Landing Rate
                </span>
                <p className="font-bold text-foreground">
                  {manifest.landing_fpm === null
                    ? "—"
                    : manifest.landing_fpm === 0
                      ? "0 fpm"
                      : `-${Math.abs(manifest.landing_fpm)} fpm`}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-muted-foreground">
                  Arrived UTC
                </span>
                <p className="font-bold text-foreground">
                  {formatUtcStamp(manifest.arrived_at)}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-border">
              <Table density="compact">
                <TableHeader variant="burgundy">
                  <TableRow>
                    <TableHead>Slot</TableHead>
                    <TableHead>Pallet ID</TableHead>
                    <TableHead>Slots</TableHead>
                    <TableHead>Outcome</TableHead>
                    <TableHead>Landing Check</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedItems.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-6 text-center text-xs text-muted-foreground"
                      >
                        No manifest items recorded.
                      </TableCell>
                    </TableRow>
                  ) : (
                    sortedItems.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell mono className="font-semibold">
                          {item.slot_code}
                        </TableCell>
                        <TableCell mono>{item.pallet_id}</TableCell>
                        <TableCell mono>{item.slots_required}</TableCell>
                        <TableCell>
                          <Badge
                            variant={unloadedActionBadgeVariant(item.unloaded_action)}
                            className="font-mono text-[10px]"
                          >
                            {item.unloaded_action}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={landingCheckBadgeVariant(item.landing_check)}
                            className="font-mono text-[10px]"
                          >
                            {item.landing_check}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ===================== FULL LOADSHEET & NOTOC (LOADING / IN_FLIGHT) ===================== */}
      {!isCompletedStage && (
        <Card>
          <CardHeader className="border-b border-border/70 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide">
                <RiFileList3Line className="h-4 w-4 text-brand" aria-hidden="true" />
                <span>Loadsheet &amp; NOTOC</span>
              </CardTitle>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopySimBrief()}
                className="gap-1.5"
              >
                {copiedSimBrief ? (
                  <>
                    <RiCheckLine className="h-4 w-4 text-status-airborne" aria-hidden="true" />
                    <span>Copied Payload for SimBrief</span>
                  </>
                ) : (
                  <>
                    <RiFileCopyLine className="h-4 w-4" aria-hidden="true" />
                    <span>
                      Copy Payload for SimBrief ({totalWeightKg.toLocaleString("en-US")} kg /{" "}
                      {totalWeightLbs.toLocaleString("en-US")} lbs)
                    </span>
                  </>
                )}
              </Button>
            </div>
          </CardHeader>

          <CardContent className="space-y-4 p-4">
            {hasNotoc && (
              <GlowCard variant="tod" intensity="subtle" glow={false} className="space-y-1">
                <p className="flex items-center gap-1.5 text-sm font-bold text-foreground">
                  <RiAlertLine className="h-4 w-4 text-status-tod" aria-hidden="true" />
                  <span>NOTOC Attached — Special Loads Onboard</span>
                </p>
                <p className="font-mono text-xs text-muted-foreground">
                  {notocIds.size}{" "}
                  {notocIds.size === 1 ? "special item" : "special items"} flagged for Captain signature
                </p>
              </GlowCard>
            )}

            <div className="overflow-x-auto rounded-xl border border-border">
              <Table density="compact">
                <TableHeader variant="burgundy">
                  <TableRow>
                    <TableHead>Slot</TableHead>
                    <TableHead>Pallet ID</TableHead>
                    <TableHead>Tier / Nature of Goods</TableHead>
                    <TableHead>Dest</TableHead>
                    <TableHead className="text-right">Weight (kg)</TableHead>
                    <TableHead>SHC</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadedPallets.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={6}
                        className="py-6 text-center text-xs text-muted-foreground"
                      >
                        <RiBox3Line className="mx-auto mb-1 h-5 w-5" aria-hidden="true" />
                        No pallets loaded on this manifest yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    loadedPallets.map((p) => (
                      <TableRow key={p.pallet_id}>
                        <TableCell mono className="font-semibold">
                          {p.current_slot_code ?? "—"}
                        </TableCell>
                        <TableCell mono>{p.pallet_id}</TableCell>
                        <TableCell className="text-xs">
                          {p.tier_name} &middot; {p.display_name}
                        </TableCell>
                        <TableCell mono className="font-semibold">
                          {p.destination_icao}
                        </TableCell>
                        <TableCell mono className="text-right font-semibold tabular-nums">
                          {p.weight_kg.toLocaleString("en-US")}
                        </TableCell>
                        <TableCell mono>
                          {shcForPallet(p) === "—" ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <Badge
                              variant={p.is_dangerous_goods ? "stopped" : "tod"}
                              className="font-mono text-[10px]"
                            >
                              {shcForPallet(p)}
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
