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
import PaperManifestSheet from "@/components/cargo/PaperManifestSheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { getCargoAirportMeta, getCargoFlagUrl } from "@/lib/cargoAirports";
import { cn } from "@/lib/utils";
import {
  projectCargoCoords,
  WORLD_COUNTRY_PATHS,
} from "@/lib/worldMapPaths";
import { CargoPirepModal } from "@/components/cargo/CargoPirepModal";
import { aircraftPhoto } from "@/components/ops/FlightAssignment";
import {
  useCancelPlannedCargoLegMutation,
  useClaimOpenCargoLegMutation,
  useCompleteCargoManifestMutation,
  useDepartCargoManifestMutation,
  useGetCargoDeckQuery,
  useGetCargoManifestChainQuery,
  useGetCargoManifestDetailQuery,
  useGetCargoManifestLandingCheckQuery,
  useGetCargoManifestRouteOptionsQuery,
  usePlanCargoFutureLegsMutation,
  useToggleCargoLegHandoffMutation,
} from "@/store/api/cargoApi";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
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

function liveStatusBadge(live?: CargoLiveStatusOut | null): {
  variant: "airborne" | "radar" | "stopped" | "outline";
  label: string;
} | null {
  if (!live || !live.state) {
    return null;
  }
  if (live.is_stopped) {
    return {
      variant: "stopped",
      label: `STOPPED${live.callsign ? ` · ${live.callsign}` : ""}`,
    };
  }
  if (live.is_actively_flying) {
    return {
      variant: "airborne",
      label: `AIRBORNE${live.callsign ? ` · ${live.callsign}` : ""}`,
    };
  }
  return {
    variant: "radar",
    label: `${live.state.replace(/_/g, " ")}${live.callsign ? ` · ${live.callsign}` : ""}`,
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
  const dispatch = useAppDispatch();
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
  const [flightResultOpen, setFlightResultOpen] = React.useState(false);
  const [manualLandingFpm, setManualLandingFpm] = React.useState<number | null>(null);
  const [planOpen, setPlanOpen] = React.useState(false);
  const [nextLegDest, setNextLegDest] = React.useState("");
  const [nextLegHandoff, setNextLegHandoff] = React.useState(false);

  const { data: chainLegs = [], refetch: refetchChain } = useGetCargoManifestChainQuery(
    manifestId,
    { skip: !validManifestId },
  );
  const invalidateAfterApproval = React.useCallback(() => {
    dispatch(
      oryxOpsApi.util.invalidateTags([
        { type: "CargoFleet", id: "LIST" },
        { type: "CargoDeck", id: fleetId },
        { type: "CargoWarehouse", id: "LIST" },
      ]),
    );
    if (fleetId > 0) void refetchDeck();
  }, [dispatch, fleetId, refetchDeck]);

  React.useEffect(() => {
    if (
      manifest?.status === "COMPLETED" ||
      manifest?.departure_pirep_status === "APPROVED"
    ) {
      invalidateAfterApproval();
    }
  }, [manifest?.status, manifest?.departure_pirep_status, invalidateAfterApproval]);

  const {
    data: liveLandingCheck,
    refetch: refetchLandingCheck,
    isFetching: isLandingFetching,
  } = useGetCargoManifestLandingCheckQuery(manifestId, {
    skip: !manifest || (manifest.status !== "IN_FLIGHT" && manifest.status !== "AWAITING_PIREP"),
  });
  const [planFutureLegs, { isLoading: isPlanningLegs }] = usePlanCargoFutureLegsMutation();
  const [toggleHandoff, { isLoading: isTogglingHandoff }] = useToggleCargoLegHandoffMutation();
  const [claimOpenLeg, { isLoading: isClaimingOpenLeg }] = useClaimOpenCargoLegMutation();
  const [cancelPlannedLeg, { isLoading: isCancellingLeg }] = useCancelPlannedCargoLegMutation();
  const [arrivalIcaoInput, setArrivalIcaoInput] = React.useState("");
  const [landingFpmInput, setLandingFpmInput] = React.useState("");
  const [routeSearch, setRouteSearch] = React.useState("");
  const [showHubStops, setShowHubStops] = React.useState(false);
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
  const gateBadge = liveStatusBadge(deck?.fleet.live_status);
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
    selectedDestIcao.length === 4 &&
    !isSelectedOrigin &&
    !isSelectedOutOfRange;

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

    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const completed = await completeCargoManifest({
        manifestId: manifest.id,
        arrival_icao: cleanArrival,
        landing_fpm: parsedFpm,
        carry_over_pallet_ids: [],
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

  const registration = deck?.fleet.registration ?? `Fleet #${manifest.fleet_id}`;
  const aircraftIcao = deck?.fleet.type_icao ?? "B77F";
  const heroPhoto = aircraftPhoto(aircraftIcao, "Qatar Airways", aircraftIcao);
  const isPirepRejected = manifest.departure_pirep_status === "REJECTED";
  const isPirepApproved = manifest.departure_pirep_status === "APPROVED";
  const origFlag = getCargoFlagUrl(manifest.origin_icao);
  const destFlag = displayDest !== "TBD" ? getCargoFlagUrl(displayDest) : null;
  const origMeta = getCargoAirportMeta(manifest.origin_icao);
  const destMeta = displayDest !== "TBD" ? getCargoAirportMeta(displayDest) : null;

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 px-4 py-5 sm:px-6">
      {/* Hero Header matching My Scheduled Flights (oryx-print-hidden so Print Sheet outputs ONLY the white manifest) */}
      <section className="oryx-print-hidden space-y-3">
        {/* Top Row: Back link + Giant Registration + Side-profile Aircraft Photo */}
        <div className="flex flex-col overflow-x-clip px-1 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
          <div className="shrink-0 space-y-1">
            {isLoadingStage ? (
              <button
                type="button"
                onClick={() => navigate(`/cargo/dispatch/${manifest.fleet_id}`)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
              >
                <RiArrowLeftLine className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Load Bay</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate("/cargo")}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
              >
                <RiArrowLeftLine className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cargo Fleet</span>
              </button>
            )}
            <h1 className="whitespace-nowrap text-5xl font-black leading-none tracking-wider text-foreground sm:text-6xl lg:text-7xl">
              {registration}
            </h1>
          </div>

          {heroPhoto && (
            <div className="relative w-full min-w-0 max-w-xs sm:max-w-sm lg:max-w-md lg:-mb-3">
              <img
                src={heroPhoto}
                alt={aircraftIcao}
                className="w-full drop-shadow-lg"
              />
            </div>
          )}
        </div>

        {/* Route Strip Card (matches FlightAssignment leg card) */}
        <div className="rounded-2xl border border-border bg-card px-4 py-3 shadow-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="font-mono text-base font-bold tracking-tight text-foreground sm:text-lg">
              QTR8{String(manifest.id).padStart(3, "0")}
            </span>
            <Badge
              variant={manifest.mode === "LIVE" ? "airborne" : "burgundy"}
              className="font-mono text-[10px] font-bold"
            >
              {manifest.mode}
            </Badge>
            <StatusPill status={statusMeta.pill} label={statusMeta.label} />
            {isInFlightStage && gateBadge && (
              <Badge
                data-testid="live-status-badge"
                variant={gateBadge.variant}
                className="font-mono text-[10px]"
              >
                {gateBadge.label}
              </Badge>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1">
              {isInFlightStage && activeSimbriefUrl && (
                <a
                  href={activeSimbriefUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  <span>Open in SimBrief</span>
                  <RiExternalLinkLine className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 items-center gap-x-3 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-end md:gap-6">
            {/* Origin */}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {origFlag && (
                  <img
                    src={origFlag}
                    alt={manifest.origin_icao}
                    className="h-5 w-[30px] shrink-0 rounded-[3px] object-cover ring-1 ring-foreground/20 sm:h-6 sm:w-9"
                  />
                )}
                <p className="font-mono text-2xl font-bold leading-none tracking-tight text-foreground sm:text-3xl">
                  {manifest.origin_icao}
                </p>
              </div>
              {origMeta?.city && (
                <p className="mt-1 truncate font-[family-name:var(--font-artistic)] text-xl leading-tight text-primary sm:text-2xl">
                  {origMeta.city}
                </p>
              )}
            </div>

            {/* Route Progress Bar */}
            <div className="order-last col-span-2 mt-2 min-w-0 md:order-none md:col-span-1 md:mt-0 md:pb-2.5">
              <div className="relative flex h-1.5 items-center rounded-full bg-muted-foreground/25">
                <span
                  className={cn(
                    "h-full rounded-full transition-all",
                    manifest.status === "COMPLETED"
                      ? "w-full bg-emerald-500"
                      : isInFlightStage
                        ? "w-2/3 bg-primary"
                        : "w-1/12 bg-primary/50",
                  )}
                />
                <span
                  className={cn(
                    "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-card p-1 shadow ring-1",
                    manifest.status === "COMPLETED"
                      ? "left-full text-emerald-500 ring-emerald-500"
                      : isInFlightStage
                        ? "left-2/3 text-primary ring-primary"
                        : "left-[8%] text-primary ring-primary/60",
                  )}
                >
                  <RiPlaneLine className="h-3.5 w-3.5 rotate-90" aria-hidden="true" />
                </span>
              </div>
            </div>

            {/* Destination */}
            <div className="min-w-0 justify-self-end text-right">
              <div className="flex flex-row-reverse items-center gap-2">
                {destFlag && (
                  <img
                    src={destFlag}
                    alt={displayDest}
                    className="h-5 w-[30px] shrink-0 rounded-[3px] object-cover ring-1 ring-foreground/20 sm:h-6 sm:w-9"
                  />
                )}
                <p className="font-mono text-2xl font-bold leading-none tracking-tight text-foreground sm:text-3xl">
                  {displayDest}
                </p>
              </div>
              {destMeta?.city && (
                <p className="mt-1 truncate font-[family-name:var(--font-artistic)] text-xl leading-tight text-primary sm:text-2xl">
                  {destMeta.city}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {isLoadingStage && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate(`/cargo/dispatch/${manifest.fleet_id}`)}
                className="h-9 gap-1.5 rounded-xl px-4"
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
                className="h-9 gap-1.5 rounded-xl bg-brand px-4 text-white hover:bg-brand-dark"
              >
                <RiFlightTakeoffLine className="h-4 w-4" aria-hidden="true" />
                <span>Confirm Dispatch &amp; Depart</span>
              </Button>
            )}

            {manifest.status === "COMPLETED" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="view-flight-result-btn"
                onClick={() => {
                  void refetchLandingCheck();
                  setFlightResultOpen(true);
                }}
                className="h-9 gap-1.5 rounded-xl px-4 text-xs font-semibold"
              >
                <RiCheckLine className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                <span>Flight Result</span>
              </Button>
            )}

            {isInFlightStage && isAssignedPilot && manifest.status === "AWAITING_PIREP" && (
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  data-testid="awaiting-approval-card"
                  variant={isPirepRejected ? "stopped" : "tod"}
                  className="h-9 gap-1.5 rounded-xl px-3.5 font-mono text-xs"
                >
                  <RiAlertLine className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {isPirepApproved
                      ? `PIREP Approved${manifest.departure_pirep_id ? ` #${manifest.departure_pirep_id}` : ""}`
                      : isPirepRejected
                        ? `PIREP Rejected${manifest.departure_pirep_id ? ` #${manifest.departure_pirep_id}` : ""}`
                        : `Waiting for Staff Approval${manifest.departure_pirep_id ? ` (#${manifest.departure_pirep_id})` : ""}`}
                  </span>
                </Badge>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="refresh-pirep-status-btn"
                  onClick={async () => {
                    const res = await refetchManifest();
                    void refetchChain();
                    void refetchLandingCheck();
                    const latest = res.data;
                    if (latest?.departure_pirep_status === "APPROVED") {
                      setErrorBanner(null);
                      invalidateAfterApproval();
                      setFlightResultOpen(true);
                    } else if (latest?.departure_pirep_status === "REJECTED") {
                      setStatusNotice(null);
                      setErrorBanner(
                        `PIREP${latest.departure_pirep_id ? ` #${latest.departure_pirep_id}` : ""} was rejected — please re-file.`,
                      );
                    } else if (latest?.departure_pirep_id) {
                      setErrorBanner(null);
                      setStatusNotice(
                        `PIREP #${latest.departure_pirep_id} is still pending staff approval.`,
                      );
                    } else {
                      setErrorBanner(null);
                      setStatusNotice("No linked PIREP ID found yet — try again in a moment.");
                    }
                  }}
                  className="h-9 gap-1.5 rounded-xl px-3 text-xs"
                >
                  <RiRefreshLine
                    className={cn("h-3.5 w-3.5", isLandingFetching && "animate-spin")}
                    aria-hidden="true"
                  />
                  <span>Refresh</span>
                </Button>
                {isPirepRejected && (
                  <Button
                    type="button"
                    size="sm"
                    data-testid="refile-pirep-btn"
                    onClick={() => setPirepModalOpen(true)}
                    className="h-9 gap-1.5 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-dark"
                  >
                    <RiFileList3Line className="h-4 w-4" aria-hidden="true" />
                    <span>Re-file PIREP</span>
                  </Button>
                )}
              </div>
            )}

            {isInFlightStage && isAssignedPilot && manifest.status !== "AWAITING_PIREP" && (
              <Button
                type="button"
                size="sm"
                onClick={() => setPirepModalOpen(true)}
                className="h-9 gap-1.5 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-dark"
              >
                <RiFileList3Line className="h-4 w-4" aria-hidden="true" />
                <span>File PIREP</span>
              </Button>
            )}
          </div>
        </div>
      </section>

      <CargoPirepModal
        open={pirepModalOpen}
        onOpenChange={setPirepModalOpen}
        manifestId={manifest.id}
        onSubmitted={(res, submittedFpm) => {
          setManualLandingFpm(submittedFpm);
          setStatusNotice(
            res.dual_pilot
              ? `Submitted PIREPs #${res.departure_pirep_id} (${res.p1_flight_time}) & #${res.arrival_pirep_id} (${res.p2_flight_time}).`
              : `Submitted PIREP #${res.departure_pirep_id} (${res.p1_flight_time}).`,
          );
          void refetchManifest();
          void refetchChain();
          void refetchLandingCheck();
          setFlightResultOpen(true);
        }}
      />

      {/* Flight Result Dialog (PIREP approval status + landing rate pass/fail) */}
      <Dialog open={flightResultOpen} onOpenChange={setFlightResultOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RiPlaneLine className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>Flight Result</span>
            </DialogTitle>
            <DialogDescription>
              {manifest.origin_icao} &rarr; {manifest.destination_icao} &middot; PIREP status and landing rate check.
            </DialogDescription>
          </DialogHeader>

          {(() => {
            const effectiveFpm =
              typeof liveLandingCheck?.landing_fpm === "number"
                ? Math.round(Math.abs(liveLandingCheck.landing_fpm))
                : typeof manifest.landing_fpm === "number"
                  ? Math.round(Math.abs(manifest.landing_fpm))
                  : manualLandingFpm;
            const maxFpm =
              typeof liveLandingCheck?.governing_max_fpm === "number"
                ? Math.abs(liveLandingCheck.governing_max_fpm)
                : 500;
            const isPass =
              liveLandingCheck?.status === "PASS" ||
              liveLandingCheck?.status === "OK" ||
              (effectiveFpm != null && maxFpm != null && effectiveFpm <= maxFpm);
            const isFail =
              liveLandingCheck?.status === "FAIL" ||
              (effectiveFpm != null && maxFpm != null && effectiveFpm > maxFpm);
            const pirepStatus = manifest.departure_pirep_status ?? "PENDING";

            return (
              <div className="space-y-3">
                {/* PIREP Status Row */}
                <div className="flex items-center justify-between rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      PIREP Status
                    </p>
                    <p className="font-mono text-xs font-semibold text-foreground">
                      {manifest.departure_pirep_id ? `#${manifest.departure_pirep_id}` : "Pending"}
                      {manifest.arrival_pirep_id &&
                      manifest.arrival_pirep_id !== manifest.departure_pirep_id
                        ? ` · #${manifest.arrival_pirep_id}`
                        : ""}
                    </p>
                  </div>
                  <Badge
                    variant={
                      pirepStatus === "APPROVED"
                        ? "airborne"
                        : pirepStatus === "REJECTED"
                          ? "stopped"
                          : "tod"
                    }
                    className="font-mono text-[11px]"
                  >
                    {pirepStatus}
                  </Badge>
                </div>

                {/* Landing Rate Result Row */}
                <div
                  className={cn(
                    "flex items-center justify-between rounded-xl border px-3.5 py-3",
                    isFail
                      ? "border-destructive/40 bg-destructive/10"
                      : isPass
                        ? "border-[var(--status-approved-border)] bg-[var(--status-approved-bg)]"
                        : "border-border bg-muted/30",
                  )}
                >
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Landing Rate
                    </p>
                    <p className="font-mono text-base font-bold text-foreground tabular-nums">
                      {effectiveFpm != null ? `-${effectiveFpm} fpm` : "Not recorded"}
                    </p>
                    {maxFpm != null && (
                      <p className="font-mono text-[10.5px] text-muted-foreground">
                        Limit: -{maxFpm} fpm
                      </p>
                    )}
                  </div>
                  <Badge
                    variant={isFail ? "stopped" : isPass ? "airborne" : "outline"}
                    className="font-mono text-xs font-bold"
                  >
                    {isFail ? "FAILED" : isPass ? "PASSED" : "PENDING"}
                  </Badge>
                </div>
              </div>
            );
          })()}

          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={async () => {
                const res = await refetchManifest();
                void refetchChain();
                void refetchLandingCheck();
                if (res.data?.departure_pirep_status === "APPROVED") {
                  invalidateAfterApproval();
                }
              }}
              className="gap-1.5"
            >
              <RiRefreshLine
                className={cn("h-3.5 w-3.5", isLandingFetching && "animate-spin")}
                aria-hidden="true"
              />
              <span>Check Again</span>
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFlightResultOpen(false)}
              >
                Close
              </Button>
              {manifest.status === "COMPLETED" && (
                <Button
                  type="button"
                  size="sm"
                  data-testid="goto-unload-bay-btn"
                  onClick={() => {
                    invalidateAfterApproval();
                    setFlightResultOpen(false);
                    navigate(`/cargo/dispatch/${manifest.fleet_id}`);
                  }}
                  className="gap-1.5 bg-brand text-white hover:bg-brand-dark"
                >
                  <RiBox3Line className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Go to Unload Bay ({manifest.destination_icao})</span>
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
                        ? "Creates your Infinite Flight Cargo flight automatically on Depart."
                        : "Stored with your flight briefing and SimBrief link."}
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

      {/* ===================== IN_FLIGHT / AWAITING_PIREP PHASE (Compact strip — paper sheet below) ===================== */}
      {isInFlightStage && (
        <div className="oryx-print-hidden space-y-2.5">
          {!isAssignedPilot && (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-3.5 py-2 text-xs text-muted-foreground">
              <RiLockLine className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Read-only view. Only the assigned flight crew can file a PIREP for this flight.
              </span>
            </div>
          )}

          {liveLandingCheck?.available && liveLandingCheck.landing_fpm !== null && (
            <div
              data-testid="live-landing-check"
              className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 font-mono text-xs"
            >
              <span className="font-bold text-foreground">
                Detected Landing: {liveLandingCheck.landing_fpm} fpm
              </span>
              {liveLandingCheck.landing_count > 1 && (
                <span className="text-muted-foreground">
                  (Hardest of {liveLandingCheck.landing_count} landings)
                </span>
              )}
              {liveLandingCheck.max_g_force !== null && (
                <span className="text-muted-foreground">
                  &middot; {liveLandingCheck.max_g_force.toFixed(2)}G
                </span>
              )}
              {liveLandingCheck.governing_max_fpm !== null && (
                <span className="text-muted-foreground">
                  &middot; Limit -{liveLandingCheck.governing_max_fpm} fpm
                </span>
              )}
              <Badge
                variant={
                  liveLandingCheck.status === "PASS" || liveLandingCheck.status === "OK"
                    ? "airborne"
                    : "stopped"
                }
                className="font-mono text-[10px]"
              >
                {liveLandingCheck.status}
              </Badge>
            </div>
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
              <div className="flex flex-wrap items-center gap-2">
                {manifest.status === "COMPLETED" && (
                  <Button
                    size="sm"
                    onClick={() => navigate(`/cargo/dispatch/${manifest.fleet_id}`)}
                    className="gap-1.5 bg-brand text-white hover:bg-brand-dark"
                  >
                    <RiBox3Line className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open Load / Unload Bay</span>
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => navigate("/cargo")}>
                  Return to Cargo Fleet
                </Button>
              </div>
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

      {/* ===================== PAPER AIR CARGO MANIFEST & NOTOC ===================== */}
      {!isCompletedStage && deck && (
        <PaperManifestSheet
          deck={deck}
          manifestDetail={manifest}
          destinationOverride={displayDest !== "TBD" ? displayDest : undefined}
          callsignOverride={callsignInput.trim() || undefined}
        />
      )}
    </div>
  );
}
