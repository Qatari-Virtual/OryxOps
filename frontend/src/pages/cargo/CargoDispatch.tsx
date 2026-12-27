import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  RiAlertLine,
  RiArrowLeftLine,
  RiBox3Line,
  RiCheckLine,
  RiCloseLine,
  RiFileList3Line,
  RiFlightLandLine,
  RiFlightTakeoffLine,
  RiMapPin2Line,
  RiPlaneLine,
  RiRefreshLine,
  RiTimeLine,
  RiUploadLine,
} from "@remixicon/react";
import B77FDeckMap from "@/components/cargo/B77FDeckMap";
import ManifestNotocSheet from "@/components/cargo/ManifestNotocSheet";
import PalletInspector from "@/components/cargo/PalletInspector";
import WarehouseBayGrid from "@/components/cargo/WarehouseBayGrid";
import { HoldToConfirmButton } from "@/components/kokonut/hold-to-confirm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill, type FlightStatus } from "@/components/ui/status-pill";
import {
  isPalletLoadableByPilot,
  isPalletReservedByPilot,
} from "@/lib/cargoBatches";
import {
  useClaimCargoFleetMutation,
  useGetCargoDeckQuery,
  useGetCargoManifestDetailQuery,
  useLazyListWarehousePalletsQuery,
  useListWarehousePalletsQuery,
  useLoadCargoOntoDeckMutation,
  useMoveCargoSlotMutation,
  useReleaseCargoFleetMutation,
  useUnloadCargoToWarehouseMutation,
} from "@/store/api/cargoApi";
import { useAppSelector } from "@/store/hooks";
import type {
  CargoFleetOut,
  CargoPalletOut,
} from "@/types/cargo";

const WAREHOUSE_PAGE_SIZE = 100;
const MAX_WAREHOUSE_PAGES = 5;

function useIsDesktop(): boolean {
  const getMatch = () => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return true;
    }
    return window.matchMedia("(min-width: 1024px)").matches;
  };

  const [isDesktop, setIsDesktop] = React.useState(getMatch);

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return isDesktop;
}

function formatDispatchError(error: unknown, fallback: string): string {
  const err = error as {
    status?: unknown;
    data?: { detail?: unknown };
  };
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

function formatClaimCountdown(iso: string | null, status: string): string {
  if (status === "IN_FLIGHT") return "In Flight";
  if (!iso) return "Unclaimed";
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return "Expired";
  const totalMins = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hours}h ${String(mins).padStart(2, "0")}m`;
}

function fleetStatusPill(fleet: CargoFleetOut): {
  status: FlightStatus;
  label: string;
} {
  if (fleet.live_status?.is_stopped) return { status: "stopped", label: "STOPPED" };
  if (fleet.status === "IN_FLIGHT") return { status: "airborne", label: "IN FLIGHT" };
  if (fleet.status === "CLAIMED") return { status: "tod", label: "CLAIMED" };
  if (fleet.status === "MAINTENANCE") return { status: "stopped", label: "MAINT" };
  return { status: "parked", label: "READY" };
}

function DispatchSkeleton() {
  return (
    <div className="mx-auto max-w-[1600px] space-y-4 px-4 py-6 sm:px-6">
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-72 w-full rounded-xl" />
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}

export default function CargoDispatch() {
  const { fleetId: fleetIdParam } = useParams<{ fleetId: string }>();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
  const currentPilotId = useAppSelector((state) => state.auth.user?.id);
  const pilotCallsign = useAppSelector(
    (state) => state.auth.user?.callsign ?? state.auth.user?.username ?? undefined,
  );

  const fleetId = Number(fleetIdParam);
  const validFleetId = Number.isInteger(fleetId) && fleetId > 0;

  const {
    data: deck,
    isLoading: deckLoading,
    isError: deckError,
    error: deckFetchError,
    refetch: refetchDeck,
  } = useGetCargoDeckQuery(fleetId, { skip: !validFleetId });

  const currentAirportIcao = deck?.fleet.current_icao ?? "";

  const {
    data: warehouseData,
    isFetching: warehouseFetching,
    refetch: refetchWarehouse,
  } = useListWarehousePalletsQuery(
    {
      current_icao: currentAirportIcao,
      status: "ALL_WAREHOUSE",
      page: 1,
      page_size: WAREHOUSE_PAGE_SIZE,
    },
    { skip: !currentAirportIcao },
  );

  const [triggerListWarehousePage] = useLazyListWarehousePalletsQuery();

  const [extraPagesState, setExtraPagesState] = React.useState<{
    key: string;
    items: CargoPalletOut[];
    loading: boolean;
  }>({ key: "", items: [], loading: false });

  const page1Key = React.useMemo(() => {
    if (!currentAirportIcao || !warehouseData) return "";
    return `${currentAirportIcao}:${warehouseData.total}:${warehouseData.items.map((p) => p.pallet_id).join(",")}`;
  }, [currentAirportIcao, warehouseData]);

  // Automatically fetch pages 2..N when an airport warehouse exceeds 100 pallets (e.g. OTHH HUB)
  React.useEffect(() => {
    if (!warehouseData || !currentAirportIcao) return;
    if (warehouseData.total <= warehouseData.items.length) return;

    const totalPages = Math.min(
      MAX_WAREHOUSE_PAGES,
      Math.ceil(warehouseData.total / WAREHOUSE_PAGE_SIZE),
    );
    if (totalPages <= 1) return;

    let cancelled = false;
    setExtraPagesState({ key: page1Key, items: [], loading: true });

    const fetchRemaining = async () => {
      const collected: CargoPalletOut[] = [];
      for (let page = 2; page <= totalPages; page += 1) {
        try {
          const result = await triggerListWarehousePage({
            current_icao: currentAirportIcao,
            status: "ALL_WAREHOUSE",
            page,
            page_size: WAREHOUSE_PAGE_SIZE,
          }).unwrap();
          if (cancelled) return;
          collected.push(...result.items);
        } catch {
          if (cancelled) return;
          break;
        }
      }
      if (!cancelled) {
        setExtraPagesState({ key: page1Key, items: collected, loading: false });
      }
    };

    void fetchRemaining();
    return () => {
      cancelled = true;
    };
  }, [warehouseData, currentAirportIcao, page1Key, triggerListWarehousePage]);

  const warehousePallets = React.useMemo(() => {
    const page1 = warehouseData?.items ?? [];
    if (extraPagesState.key !== page1Key || extraPagesState.items.length === 0) {
      return page1;
    }
    const seen = new Set(page1.map((p) => p.pallet_id));
    const merged = [...page1];
    for (const item of extraPagesState.items) {
      if (!seen.has(item.pallet_id)) {
        seen.add(item.pallet_id);
        merged.push(item);
      }
    }
    return merged;
  }, [warehouseData?.items, extraPagesState, page1Key]);

  const isLoadingMorePages =
    extraPagesState.key === page1Key && extraPagesState.loading;

  const [manifestSheetOpen, setManifestSheetOpen] = React.useState(false);
  const manifestId = deck?.manifest?.id ?? 0;

  const { data: manifestDetail } = useGetCargoManifestDetailQuery(manifestId, {
    skip: !manifestSheetOpen || manifestId <= 0,
  });

  const [claimCargoFleet, { isLoading: isClaiming }] = useClaimCargoFleetMutation();
  const [releaseCargoFleet, { isLoading: isReleasing }] = useReleaseCargoFleetMutation();
  const [loadCargoOntoDeck, { isLoading: isLoadingCargo }] = useLoadCargoOntoDeckMutation();
  const [moveCargoSlot, { isLoading: isMovingSlot }] = useMoveCargoSlotMutation();
  const [unloadCargoToWarehouse, { isLoading: isUnloading }] =
    useUnloadCargoToWarehouseMutation();

  const [selectedPalletId, setSelectedPalletId] = React.useState<string | null>(null);
  const [armedPalletId, setArmedPalletId] = React.useState<string | null>(null);
  const [activeDestinationFilter, setActiveDestinationFilter] = React.useState<string | null>(null);
  const [activeDragPallet, setActiveDragPallet] = React.useState<CargoPalletOut | null>(null);
  const [errorBanner, setErrorBanner] = React.useState<string | null>(null);
  const [statusNotice, setStatusNotice] = React.useState<string | null>(null);

  const allVisiblePallets = React.useMemo(
    () => [...(deck?.loaded_pallets ?? []), ...warehousePallets],
    [deck?.loaded_pallets, warehousePallets],
  );

  const selectedPallet = React.useMemo(
    () => allVisiblePallets.find((p) => p.pallet_id === selectedPalletId) ?? null,
    [allVisiblePallets, selectedPalletId],
  );

  const armedPallet = React.useMemo(
    () => warehousePallets.find((p) => p.pallet_id === armedPalletId) ?? null,
    [warehousePallets, armedPalletId],
  );

  // Cancel click-to-place arming with Escape when the Loadsheet dialog is not open
  React.useEffect(() => {
    if (!armedPalletId || manifestSheetOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setArmedPalletId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [armedPalletId, manifestSheetOpen]);

  const deckBusy =
    isClaiming ||
    isReleasing ||
    isLoadingCargo ||
    isMovingSlot ||
    isUnloading;

  const isInFlight =
    deck?.fleet.status === "IN_FLIGHT" ||
    deck?.manifest?.status === "IN_FLIGHT" ||
    deck?.manifest?.status === "AWAITING_PIREP";

  const smartAutoPackTargets = React.useMemo(() => {
    const destFiltered = activeDestinationFilter
      ? warehousePallets.filter((p) => p.destination_icao === activeDestinationFilter)
      : warehousePallets;
    const reserved = destFiltered.filter((p) => isPalletReservedByPilot(p, currentPilotId));
    if (reserved.length > 0) {
      return {
        label: `Auto-Pack Reserved (${reserved.length})`,
        ids: reserved.map((p) => p.pallet_id),
      };
    }
    const loadable = destFiltered.filter((p) => isPalletLoadableByPilot(p, currentPilotId));
    return {
      label: activeDestinationFilter
        ? `Auto-Pack ${activeDestinationFilter} (${loadable.length})`
        : `Auto-Pack Available (${loadable.length})`,
      ids: loadable.map((p) => p.pallet_id),
    };
  }, [warehousePallets, activeDestinationFilter, currentPilotId]);

  const handleLoadSingle = async (palletId: string, slotCode: string) => {
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      await loadCargoOntoDeck({
        fleetId,
        items: [{ pallet_id: palletId, slot_code: slotCode }],
        auto_pack: false,
      }).unwrap();
      setArmedPalletId(null);
      setSelectedPalletId(palletId);
      setStatusNotice(`Loaded ${palletId} into ${slotCode}.`);
    } catch (err) {
      setErrorBanner(formatDispatchError(err, `Could not load ${palletId} into ${slotCode}.`));
    }
  };

  const handleAutoPackIds = async (palletIds: string[]) => {
    if (palletIds.length === 0) return;
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      await loadCargoOntoDeck({
        fleetId,
        items: palletIds.map((pallet_id) => ({ pallet_id })),
        auto_pack: true,
      }).unwrap();
      setArmedPalletId(null);
      setStatusNotice(
        `Auto-packed ${palletIds.length} ${palletIds.length === 1 ? "pallet" : "pallets"} onto deck.`,
      );
    } catch (err) {
      setErrorBanner(formatDispatchError(err, "Auto-Pack could not load the selected pallets."));
    }
  };

  const handleDeckAutoPack = async () => {
    if (smartAutoPackTargets.ids.length === 0) {
      setErrorBanner(`No loadable pallets available at ${currentAirportIcao}.`);
      return;
    }
    await handleAutoPackIds(smartAutoPackTargets.ids);
  };

  const handleMoveSlot = async (palletId: string, toSlotCode: string) => {
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      await moveCargoSlot({
        fleetId,
        pallet_id: palletId,
        to_slot_code: toSlotCode,
      }).unwrap();
      setSelectedPalletId(palletId);
      setStatusNotice(`Moved ${palletId} to ${toSlotCode}.`);
    } catch (err) {
      setErrorBanner(formatDispatchError(err, `Could not move ${palletId} to ${toSlotCode}.`));
    }
  };

  const handleUnloadToWarehouse = async (palletIds: string[]) => {
    if (palletIds.length === 0) return;
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      await unloadCargoToWarehouse({
        fleetId,
        pallet_ids: palletIds,
      }).unwrap();
      if (selectedPalletId && palletIds.includes(selectedPalletId)) {
        setSelectedPalletId(null);
      }
      setStatusNotice(
        palletIds.length === 1
          ? `Returned ${palletIds[0]} to ${currentAirportIcao} warehouse.`
          : `Cleared ${palletIds.length} pallets back to ${currentAirportIcao} warehouse.`,
      );
    } catch (err) {
      setErrorBanner(
        formatDispatchError(err, "Could not unload selected cargo back to warehouse."),
      );
    }
  };

  const handleClaim = async () => {
    setErrorBanner(null);
    try {
      await claimCargoFleet({ fleetId }).unwrap();
      setStatusNotice(`Claimed ${deck?.fleet.registration ?? "aircraft"} for loading.`);
    } catch (err) {
      setErrorBanner(formatDispatchError(err, "Could not claim this aircraft."));
    }
  };

  const handleReleaseClaim = async () => {
    setErrorBanner(null);
    try {
      await releaseCargoFleet(fleetId).unwrap();
      navigate("/cargo");
    } catch (err) {
      setErrorBanner(formatDispatchError(err, "Could not release aircraft claim."));
    }
  };

  if (!validFleetId) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-center">
        <RiAlertLine size={32} className="mx-auto mb-3 text-destructive" aria-hidden="true" />
        <h1 className="text-xl font-bold text-foreground">Invalid cargo aircraft ID</h1>
        <Button className="mt-4" variant="outline" onClick={() => navigate("/cargo")}>
          Back to Cargo Fleet
        </Button>
      </div>
    );
  }

  if (deckLoading) {
    return <DispatchSkeleton />;
  }

  if (deckError || !deck) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-center">
        <Card className="space-y-4 p-8">
          <RiAlertLine size={32} className="mx-auto text-destructive" aria-hidden="true" />
          <div className="space-y-1">
            <h1 className="text-xl font-bold text-foreground">Unable to open Cargo Dispatch</h1>
            <p className="text-sm text-muted-foreground">
              {formatDispatchError(deckFetchError, "Could not load the aircraft deck state.")}
            </p>
          </div>
          <div className="flex justify-center gap-2">
            <Button variant="outline" onClick={() => navigate("/cargo")}>
              Back to Cargo Fleet
            </Button>
            <Button onClick={() => void refetchDeck()}>Retry</Button>
          </div>
        </Card>
      </div>
    );
  }

  const { fleet, manifest } = deck;
  const pill = fleetStatusPill(fleet);
  const claimCountdown = formatClaimCountdown(fleet.claim_expires_at, fleet.status);
  const loadedCount = deck.loaded_pallets.length;

  const inspectorFooter =
    selectedPallet?.status === "IN_PLANE" && !isInFlight ? (
      <Button
        type="button"
        variant="outline"
        disabled={deckBusy}
        loading={isUnloading}
        onClick={() => void handleUnloadToWarehouse([selectedPallet.pallet_id])}
        className="w-full gap-2 border-destructive/40 text-destructive hover:bg-destructive/10"
      >
        <RiUploadLine className="h-4 w-4" aria-hidden="true" />
        <span>Unload {selectedPallet.pallet_id} to Warehouse</span>
      </Button>
    ) : undefined;

  return (
    <div className="mx-auto max-w-[1600px] space-y-4 px-4 py-5 sm:px-6">
      {/* Top Dispatch Command Bar */}
      <header className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => navigate("/cargo")}
            className="gap-1.5 px-2 text-muted-foreground hover:text-foreground"
          >
            <RiArrowLeftLine className="h-4 w-4" aria-hidden="true" />
            <span>Fleet</span>
          </Button>

          <div className="h-5 w-px bg-border" />

          <div className="flex items-center gap-2">
            <RiPlaneLine className="h-5 w-5 text-primary" aria-hidden="true" />
            <span className="font-mono text-base font-extrabold tracking-tight text-foreground">
              {fleet.registration}
            </span>
            <Badge variant="outline" className="font-mono text-[11px]">
              {fleet.type_icao}
            </Badge>
            <Badge
              variant={fleet.mode === "LIVE" ? "airborne" : "burgundy"}
              className="font-mono text-[10px] font-bold"
            >
              {fleet.mode}
            </Badge>
            <StatusPill status={pill.status} label={pill.label} />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 font-medium">
              <RiMapPin2Line className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>Stand:</span>
              <strong className="font-mono text-foreground">{fleet.current_icao}</strong>
            </span>

            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 font-medium">
              <RiTimeLine className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Claim:</span>
              <strong className="font-mono text-foreground">{claimCountdown}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {fleet.status === "CLAIMED" && !isInFlight && (
            <>
              <HoldToConfirmButton
                duration={1500}
                disabled={deckBusy}
                onConfirm={() => void handleReleaseClaim()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-transparent px-2.5 text-xs font-medium text-muted-foreground hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
              >
                <span>Release Claim</span>
              </HoldToConfirmButton>
              <div className="hidden h-5 w-px bg-border sm:block" />
            </>
          )}

          {fleet.status === "READY" && (
            <Button
              type="button"
              size="sm"
              loading={isClaiming}
              disabled={deckBusy}
              onClick={() => void handleClaim()}
              className="gap-1.5 bg-brand text-white hover:bg-brand-dark"
            >
              <RiCheckLine className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Claim Aircraft</span>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Refresh"
            title="Refresh deck and warehouse"
            onClick={() => {
              void refetchDeck();
              void refetchWarehouse();
            }}
            disabled={warehouseFetching || deckBusy}
            className="h-8 w-8 px-0"
          >
            <RiRefreshLine className="h-4 w-4" aria-hidden="true" />
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Open Loadsheet and NOTOC"
            onClick={() => setManifestSheetOpen(true)}
            className="h-8 gap-1.5"
          >
            <RiFileList3Line className="h-4 w-4" aria-hidden="true" />
            <span>Loadsheet</span>
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={!manifest || (!isInFlight && loadedCount === 0)}
            onClick={() => {
              if (manifest) navigate(`/cargo/flights/${manifest.id}`);
            }}
            className="h-8 gap-1.5 bg-brand text-white hover:bg-brand-dark"
          >
            <RiFlightTakeoffLine className="h-4 w-4" aria-hidden="true" />
            <span>
              {loadedCount > 0
                ? `Proceed to Dispatch (${loadedCount})`
                : "Proceed to Dispatch"}
            </span>
          </Button>
        </div>
      </header>

      {/* Error / Status Alerts */}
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

      {statusNotice && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3.5 py-2 text-xs text-muted-foreground">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Dismiss notice"
            className="rounded p-0.5 hover:text-foreground"
          >
            <RiCloseLine className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Active In-Flight Notice (single completion workflow lives in Flight Dispatch Center) */}
      {isInFlight && manifest && (
        <Card className="border-2 border-primary/40 bg-card shadow-sm">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <RiFlightLandLine
                className="mt-0.5 h-5 w-5 shrink-0 text-primary"
                aria-hidden="true"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold tracking-wide text-foreground uppercase">
                    Active Flight ({manifest.origin_icao} &rarr; {manifest.destination_icao})
                  </p>
                  <Badge variant="airborne" className="font-mono text-[10px]">
                    {manifest.status}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Manage arrival, PIREP IDs, landing rate, and multi-stop carry-over inside the Flight Dispatch Center.
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => navigate(`/cargo/flights/${manifest.id}`)}
              className="shrink-0 gap-1.5 bg-brand text-white hover:bg-brand-dark"
            >
              <RiFlightTakeoffLine className="h-4 w-4" aria-hidden="true" />
              <span>Open Dispatch Center</span>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Top Deck Schematic */}
      <B77FDeckMap
        deck={deck}
        selectedPalletId={selectedPalletId}
        activeDragPallet={activeDragPallet}
        armedPallet={isInFlight ? null : armedPallet}
        onClearArmedPallet={() => setArmedPalletId(null)}
        activeDestinationFilter={activeDestinationFilter}
        onClickDestination={(icao) =>
          setActiveDestinationFilter((prev) => (prev === icao ? null : icao))
        }
        onSelectPallet={(pallet) => setSelectedPalletId(pallet.pallet_id)}
        onLoadPallet={(palletId, slotCode) => {
          if (!isInFlight) void handleLoadSingle(palletId, slotCode);
        }}
        onMoveSlot={(palletId, toSlotCode) => {
          if (!isInFlight) void handleMoveSlot(palletId, toSlotCode);
        }}
        onAutoPack={isInFlight ? undefined : () => void handleDeckAutoPack()}
        autoPackLabel={smartAutoPackTargets.label}
        autoPackDisabled={smartAutoPackTargets.ids.length === 0}
        onClearDeck={
          isInFlight
            ? undefined
            : () => void handleUnloadToWarehouse(deck.loaded_pallets.map((p) => p.pallet_id))
        }
        busy={deckBusy}
      />

      {/* Bottom Dispatch Area: Full-Width Batch Staging + Collapsible Inspector */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <div
          className={
            isDesktop && selectedPallet
              ? "lg:col-span-8 xl:col-span-9"
              : "lg:col-span-12"
          }
        >
          {isInFlight ? (
            <Card className="border border-border bg-card p-6 text-center">
              <RiBox3Line
                size={28}
                className="mx-auto mb-2 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="text-sm font-semibold text-foreground">
                Warehouse loading locked while aircraft is {fleet.status}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Complete the active leg above upon arrival to resume loading operations.
              </p>
            </Card>
          ) : (
            <WarehouseBayGrid
              pallets={warehousePallets}
              airportIcao={currentAirportIcao}
              currentPilotId={currentPilotId}
              selectedPalletId={selectedPalletId}
              armedPalletId={armedPalletId}
              activeDestinationFilter={activeDestinationFilter}
              onDestinationFilterChange={setActiveDestinationFilter}
              onSelectPallet={(pallet) => setSelectedPalletId(pallet.pallet_id)}
              onArmPallet={(pallet) => setArmedPalletId(pallet?.pallet_id ?? null)}
              onAutoPack={(ids) => void handleAutoPackIds(ids)}
              onDragStartPallet={(pallet) => setActiveDragPallet(pallet)}
              onDragEndPallet={() => setActiveDragPallet(null)}
              busy={deckBusy}
              totalAvailableCount={warehouseData?.total}
              isLoadingMore={isLoadingMorePages}
            />
          )}
        </div>

        {isDesktop && selectedPallet && (
          <aside className="lg:sticky lg:top-4 lg:col-span-4 xl:col-span-3">
            <PalletInspector
              pallet={selectedPallet}
              onClose={() => setSelectedPalletId(null)}
              footer={inspectorFooter}
            />
          </aside>
        )}
      </div>

      {/* Mobile/Tablet Slide-Over Inspector Sheet (never mounted alongside desktop rail) */}
      {!isDesktop && (
        <Sheet
          open={Boolean(selectedPallet)}
          onOpenChange={(open) => {
            if (!open) setSelectedPalletId(null);
          }}
        >
          <SheetContent side="right" className="overflow-y-auto p-4">
            <SheetHeader className="mb-3 pr-8">
              <SheetTitle>Pallet Details</SheetTitle>
              <SheetDescription>
                Inspect pallet specifications, history, or return onboard cargo to warehouse.
              </SheetDescription>
            </SheetHeader>
            <PalletInspector pallet={selectedPallet} footer={inspectorFooter} />
          </SheetContent>
        </Sheet>
      )}

      {/* Loadsheet & NOTOC Slide-Over Preview Sheet (depart lives in /cargo/flights/:manifestId) */}
      <ManifestNotocSheet
        open={manifestSheetOpen}
        onOpenChange={setManifestSheetOpen}
        deck={deck}
        manifestDetail={manifestDetail ?? null}
        captainCallsign={pilotCallsign}
        isDeparting={false}
      />
    </div>
  );
}
