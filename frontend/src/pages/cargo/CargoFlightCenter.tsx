import type { FlightStatus } from "@/components/ui/status-pill";
import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  RiAlertLine,
  RiArrowDownSLine,
  RiArrowLeftLine,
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
  RiPlaneLine,
  RiRefreshLine,
} from "@remixicon/react";
import { Section, Stat } from "@/components/layout/Page";
import { Airport } from "@/components/ops/Airport";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import PaperManifestSheet from "@/components/cargo/PaperManifestSheet";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { getCargoAirportMeta } from "@/lib/cargoAirports";
import { cn } from "@/lib/utils";
import {
  projectCargoCoords,
  WORLD_COUNTRY_PATHS,
} from "@/lib/worldMapPaths";
import { CargoPirepModal } from "@/components/cargo/CargoPirepModal";
import { CargoFlightResultDialog } from "@/components/cargo/CargoFlightResultDialog";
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
  ManifestStatus,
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
      return { pill: "radar", label: "Planned" };
    case "LOADING":
      return { pill: "tod", label: "Loading" };
    case "IN_FLIGHT":
      return { pill: "airborne", label: "In flight" };
    case "AWAITING_PIREP":
      return { pill: "radar", label: "Awaiting PIREP" };
    case "COMPLETED":
      return { pill: "airborne", label: "Completed" };
    case "CANCELLED":
      return { pill: "stopped", label: "Cancelled" };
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
      label: `Stopped${live.callsign ? ` · ${live.callsign}` : ""}`,
    };
  }
  if (live.is_actively_flying) {
    return {
      variant: "airborne",
      label: `Airborne${live.callsign ? ` · ${live.callsign}` : ""}`,
    };
  }
  return {
    variant: "radar",
    label: `${live.state.replace(/_/g, " ")}${live.callsign ? ` · ${live.callsign}` : ""}`,
  };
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
                    " font-bold select-none",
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
            className="fill-foreground font-extrabold select-none"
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
      aria-pressed={selected}
      onClick={() => onSelect(option.icao)}
      className={cn(
        "flex w-full items-center gap-3 border-t border-border py-3 text-left md:rounded-2xl md:border md:bg-card md:px-4",
        disabled ? "cursor-not-allowed opacity-70" : "hover:bg-muted/40",
        selected && "bg-muted/50 md:border-primary",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-2xl font-black leading-none tracking-tight text-foreground">{option.icao}</span>
          {meta && <span className="text-sm text-primary [font-family:var(--font-artistic)]">{meta.city}</span>}
        </p>
        <p className="mt-1.5 text-sm tabular-nums text-muted-foreground">
          {option.pallet_count > 0
            ? `${option.pallet_count} ${option.pallet_count === 1 ? "pallet" : "pallets"} \u00b7 ${(option.total_weight_kg / 1000).toFixed(1)} t`
            : "Fuel stop"}
          {option.distance_nm !== null && ` \u00b7 ${option.distance_nm.toLocaleString("en-US")} nm`}
        </p>
        {option.has_q_prime && (
          <p className="inline-flex items-center gap-1 text-sm font-semibold text-amber-600 dark:text-amber-400">
            <RiFlashlightLine className="size-4" aria-hidden="true" />
            Q-Prime
          </p>
        )}
        {option.reason && <p className="text-sm font-semibold text-destructive">{option.reason}</p>}
      </div>
      {disabled ? (
        <RiLockLine className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      ) : (
        selected && <RiCheckLine className="size-5 shrink-0 text-primary" aria-hidden="true" />
      )}
    </button>
  );
}

export default function CargoFlightCenter({
  manifestId: givenManifestId,
  embedded = false,
}: {
  manifestId?: number;
  /** Inside the flight page, which already names the aircraft and leads back. */
  embedded?: boolean;
}) {
  const { manifestId: manifestIdParam } = useParams<{ manifestId: string }>();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const currentUser = useAppSelector((state) => state.auth.user);

  const manifestId = givenManifestId ?? Number(manifestIdParam);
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

  const isManifestDualPilot = Boolean(
    manifest &&
      manifest.mode === "LIVE" &&
      manifest.arrival_pilot_id !== manifest.departure_pilot_id,
  );
  const isManifestPirepApproved = Boolean(
    manifest &&
      manifest.departure_pirep_status === "APPROVED" &&
      (!isManifestDualPilot || manifest.arrival_pirep_status === "APPROVED"),
  );

  React.useEffect(() => {
    if (isManifestPirepApproved) {
      invalidateAfterApproval();
    }
  }, [isManifestPirepApproved, invalidateAfterApproval]);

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
          Back to Cargo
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
              Back to Cargo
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
  const isPirepApproved = isManifestPirepApproved;
  const origMeta = getCargoAirportMeta(manifest.origin_icao);
  const destMeta = displayDest !== "TBD" ? getCargoAirportMeta(displayDest) : null;

  return (
    <div className={cn("space-y-4", !embedded && "mx-auto max-w-6xl px-4 py-5 sm:px-6")}>
      {/* Hero Header matching My Scheduled Flights (oryx-print-hidden so Print Sheet outputs ONLY the white manifest) */}
      <section className="oryx-print-hidden space-y-3">
        {!embedded && (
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
                <span>Cargo</span>
              </button>
            )}
            <h1 className="whitespace-nowrap text-5xl font-black leading-none text-foreground sm:text-6xl lg:text-7xl">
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
        )}

        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="font-bold text-foreground">QTR8{String(manifest.id).padStart(3, "0")}</span>
          <span className="text-muted-foreground">{manifest.mode === "LIVE" ? "Live" : "Virtual"}</span>
          <span className="font-semibold text-primary">{statusMeta.label}</span>
          {isInFlightStage && gateBadge && (
            <span data-testid="live-status-badge" className="font-semibold text-emerald-700 dark:text-emerald-400">
              {gateBadge.label}
            </span>
          )}
          {isInFlightStage && activeSimbriefUrl && (
            <a
              href={activeSimbriefUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              Open in SimBrief
              <RiExternalLinkLine className="size-4" aria-hidden="true" />
            </a>
          )}
        </p>
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
          <Airport code={manifest.origin_icao} city={origMeta?.city ?? null} country={origMeta?.country ?? null} />
          <div className="mt-3 flex items-center gap-2 text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            <RiPlaneLine className="size-4 rotate-90" aria-hidden="true" />
            <span className="h-px flex-1 bg-border" />
          </div>
          <Airport code={displayDest} city={destMeta?.city ?? null} country={destMeta?.country ?? null} arrival />
        </div>

        {/* Action Row */}
        <div className="flex flex-wrap items-center gap-2 empty:hidden">
            {manifest.status === "COMPLETED" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="view-flight-result-btn"
                onClick={() => {
                  if (isInFlightStage) void refetchLandingCheck();
                  setFlightResultOpen(true);
                }}
                className="gap-1.5 max-sm:w-full"
              >
                <RiCheckLine className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                <span>Flight Result</span>
              </Button>
            )}

            {isInFlightStage && isAssignedPilot && manifest.status === "AWAITING_PIREP" && (
              <div className="flex flex-wrap items-center gap-2">
                <p
                  data-testid="awaiting-approval-card"
                  className={cn(
                    "inline-flex items-center gap-1 text-sm font-semibold",
                    isPirepRejected ? "text-destructive" : "text-amber-600 dark:text-amber-400",
                  )}
                >
                  <RiAlertLine className="size-4" aria-hidden="true" />
                  {isPirepApproved
                    ? `PIREP Approved${manifest.departure_pirep_id ? ` #${manifest.departure_pirep_id}` : ""}`
                    : isPirepRejected
                      ? `PIREP Rejected${manifest.departure_pirep_id ? ` #${manifest.departure_pirep_id}` : ""}`
                      : `Waiting for Staff Approval${manifest.departure_pirep_id ? ` (#${manifest.departure_pirep_id})` : ""}`}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="refresh-pirep-status-btn"
                  onClick={async () => {
                    const res = await refetchManifest();
                    void refetchChain();
                    if (isInFlightStage) void refetchLandingCheck();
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
                  className="gap-1.5 max-sm:w-full"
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
                    className="gap-1.5 max-sm:w-full"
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
                className="gap-1.5 max-sm:w-full"
              >
                <RiFileList3Line className="h-4 w-4" aria-hidden="true" />
                <span>File PIREP</span>
              </Button>
            )}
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
              ? `Submitted PIREPs #${res.departure_pirep_id ?? "pending"} (${res.p1_flight_time}) & #${res.arrival_pirep_id ?? "pending"} (${res.p2_flight_time}) — awaiting staff approval.`
              : `Submitted PIREP #${res.departure_pirep_id ?? "pending"} (${res.p1_flight_time}) — awaiting staff approval.`,
          );
          void refetchManifest();
          void refetchChain();
          void refetchLandingCheck();
        }}
      />

      {/* Flight Result Dialog (Stitch PIREP Validation + Cargo Reputation design) */}
      <CargoFlightResultDialog
        open={flightResultOpen}
        onOpenChange={setFlightResultOpen}
        manifest={manifest}
        manifestDetail={manifest}
        liveLandingCheck={liveLandingCheck}
        loadedPallets={loadedPallets}
        registration={registration}
        aircraftIcao={aircraftIcao}
        manualLandingFpm={manualLandingFpm}
        isRefreshing={isLandingFetching}
        onRefresh={async () => {
          const res = await refetchManifest();
          void refetchChain();
          if (isInFlightStage) void refetchLandingCheck();
          if (res.data?.departure_pirep_status === "APPROVED") {
            invalidateAfterApproval();
          }
        }}
        onGoToUnloadBay={() => {
          invalidateAfterApproval();
          navigate(`/cargo/dispatch/${manifest.fleet_id}`);
        }}
        onRefilePirep={() => setPirepModalOpen(true)}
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
            <span className="">{clipboardError}</span>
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
        <div className="space-y-5">
          <Section title="Destination" note={`Range ${maxRangeNm.toLocaleString("en-US")} nm`}>
            <ShimmerInput
              sizeVariant="sm"
              value={routeSearch}
              onChange={(e) => setRouteSearch(e.target.value.toUpperCase())}
              onClear={() => setRouteSearch("")}
              placeholder="ICAO or city"
              aria-label="Filter route destinations"
            />
            {routesFetching && !routeOptions ? (
              <div className="space-y-2">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : (
              (() => {
                const q = routeSearch.trim().toLowerCase();
                const matchesQuery = (opt: CargoRouteOptionOut) => {
                  if (!q) return true;
                  const meta = getCargoAirportMeta(opt.icao);
                  return opt.icao.toLowerCase().includes(q) || Boolean(meta?.city.toLowerCase().includes(q));
                };
                const rec = (routeOptions?.recommended ?? []).filter(matchesQuery);
                const hubs = (routeOptions?.hub_stops ?? []).filter(matchesQuery);
                const oor = (routeOptions?.out_of_range ?? []).filter(matchesQuery);
                const hubsExpanded = showHubStops || q.length > 0;
                const row = (opt: CargoRouteOptionOut, selected: boolean) => (
                  <RouteOptionCard key={opt.icao} option={opt} selected={selected} onSelect={handleSelectRoute} />
                );

                return (
                  <div className="md:space-y-3">
                    {rec.length === 0 ? (
                      <p className="py-3 text-sm text-muted-foreground">
                        {q ? "No match." : "Nothing on board has a direct destination."}
                      </p>
                    ) : (
                      rec.map((opt) => row(opt, selectedDestIcao === opt.icao))
                    )}
                    {hubs.length > 0 && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setShowHubStops((prev) => !prev)}
                          aria-expanded={hubsExpanded}
                          className="gap-1.5"
                        >
                          Hub &amp; Fuel Stops ({hubs.length})
                          {hubsExpanded ? (
                            <RiArrowUpSLine className="size-4" aria-hidden="true" />
                          ) : (
                            <RiArrowDownSLine className="size-4" aria-hidden="true" />
                          )}
                        </Button>
                        {hubsExpanded && hubs.map((opt) => row(opt, selectedDestIcao === opt.icao))}
                      </>
                    )}
                    {oor.map((opt) => row(opt, false))}
                  </div>
                );
              })()
            )}
          </Section>

          <RouteMapPreview
            originIcao={manifest.origin_icao}
            selectedDestIcao={selectedDestIcao}
            candidates={allRouteCandidates}
            onSelectIcao={handleSelectRoute}
          />

          {selectedDistanceNm !== null && (
            <div className="space-y-1">
              <p className="text-sm tabular-nums text-muted-foreground">
                {selectedDistanceNm.toLocaleString("en-US")} of {maxRangeNm.toLocaleString("en-US")} nm
              </p>
              <Progress value={rangePct} indicatorClassName={isSelectedOutOfRange ? "bg-destructive" : "bg-primary"} />
            </div>
          )}

          <div data-testid="outcome-preview" className="flex flex-wrap gap-x-4 text-sm font-semibold tabular-nums">
            <p className="text-emerald-700 dark:text-emerald-400">
              {deliverPallets.length} delivered here \u00b7 {(deliverWeightKg / 1000).toFixed(1)} t
            </p>
            <p className="text-muted-foreground">
              {throughPallets.length} stay on board \u00b7 {(throughWeightKg / 1000).toFixed(1)} t
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-semibold text-foreground">
              Flight Callsign
              <Input
                id="flight-callsign"
                maxLength={16}
                placeholder={`QTR8${String(manifest.id).padStart(3, "0")}`}
                value={callsignInput}
                onChange={(e) => setCallsignInput(e.target.value.toUpperCase())}
              />
            </label>
            {manifest.mode === "LIVE" && (
              <label className="space-y-1 text-sm font-semibold text-foreground">
                Arrival Co-Pilot ID (optional)
                <Input
                  id="flight-arrival-pilot-id"
                  type="number"
                  value={arrivalPilotIdInput}
                  onChange={(e) => setArrivalPilotIdInput(e.target.value)}
                />
              </label>
            )}
          </div>

          {!isDeparturePilot && (
            <p role="note" className="flex items-center gap-2 text-sm font-semibold text-amber-600 dark:text-amber-400">
              <RiLockLine className="size-4 shrink-0" aria-hidden="true" />
              Signed in as co-pilot / observer. Only Departure Pilot #{manifest.departure_pilot_id} can depart.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            {!embedded && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate(`/cargo/dispatch/${manifest.fleet_id}`)}
                className="gap-1.5 max-sm:w-full"
              >
                <RiEditLine className="size-4" aria-hidden="true" />
                Edit Deck
              </Button>
            )}
            {isDeparturePilot && (
              <Button
                type="button"
                size="sm"
                loading={isDeparting}
                disabled={!canConfirmDepart}
                onClick={() => void handleConfirmDepart()}
                className="gap-1.5 max-sm:w-full"
              >
                <RiFlightTakeoffLine className="size-4" aria-hidden="true" />
                Confirm Dispatch &amp; Depart
              </Button>
            )}
          </div>
        </div>
      )}

      {/* ===================== IN_FLIGHT / AWAITING_PIREP PHASE (Compact strip — paper sheet below) ===================== */}
      {isInFlightStage && (
        <div className="oryx-print-hidden space-y-2.5">
          {!isAssignedPilot && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <RiLockLine className="size-4 shrink-0" aria-hidden="true" />
              Read-only view. Only the assigned flight crew can file a PIREP for this flight.
            </p>
          )}

          {liveLandingCheck?.available && liveLandingCheck.landing_fpm !== null && (
            <p data-testid="live-landing-check" className="flex flex-wrap items-center gap-x-2 text-sm tabular-nums">
              <span className="font-bold text-foreground">Detected Landing: {liveLandingCheck.landing_fpm} fpm</span>
              {liveLandingCheck.landing_count > 1 && (
                <span className="text-muted-foreground">
                  (Hardest of {liveLandingCheck.landing_count} landings)
                </span>
              )}
              {liveLandingCheck.max_g_force !== null && (
                <span className="text-muted-foreground">&middot; {liveLandingCheck.max_g_force.toFixed(2)}G</span>
              )}
              {liveLandingCheck.governing_max_fpm !== null && (
                <span className="text-muted-foreground">
                  &middot; Limit -{liveLandingCheck.governing_max_fpm} fpm
                </span>
              )}
              <span
                className={cn(
                  "font-semibold",
                  liveLandingCheck.status === "PASS" || liveLandingCheck.status === "OK"
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-destructive",
                )}
              >
                {liveLandingCheck.status}
              </span>
            </p>
          )}
        </div>
      )}

      {/* ===================== COMPLETED / CANCELLED POST-FLIGHT SUMMARY ===================== */}
      {isCompletedStage && (
        <div data-testid="post-flight-summary" className="space-y-5">
          <Card className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
            <Stat label="Pallets" value={manifest.total_pallets} />
            <Stat label="Weight" value={`${(manifest.total_weight_kg / 1000).toFixed(1)} t`} />
            <Stat
              label="Landing rate"
              value={
                manifest.landing_fpm === null
                  ? "\u2014"
                  : manifest.landing_fpm === 0
                    ? "0 fpm"
                    : `-${Math.abs(manifest.landing_fpm)} fpm`
              }
            />
            <Stat label="Arrived" value={<span className="text-sm">{formatUtcStamp(manifest.arrived_at)}</span>} />
          </Card>

          <Section title="Cargo">
            {sortedItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">No manifest items recorded.</p>
            ) : (
              <ul>
                {sortedItems.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-x-3 border-t border-border py-2 text-sm">
                    <span className="w-14 font-bold">{item.slot_code}</span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{item.pallet_id}</span>
                    <span className="font-semibold">{item.unloaded_action}</span>
                    <span className="text-muted-foreground">{item.landing_check}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <div className="flex flex-wrap justify-end gap-2">
            {manifest.status === "COMPLETED" && isPirepApproved && (
              <Button
                size="sm"
                onClick={() => navigate(`/cargo/dispatch/${manifest.fleet_id}`)}
                className="gap-1.5 max-sm:w-full"
              >
                <RiBox3Line className="size-4" aria-hidden="true" />
                Open Load / Unload Bay
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => navigate("/cargo")} className="max-sm:w-full">
              Return to Cargo Fleet
            </Button>
          </div>
        </div>
      )}

      {/* ===================== PAPER AIR CARGO MANIFEST & NOTOC ===================== */}
      {!isLoadingStage && !isCompletedStage && deck && (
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
