import * as React from "react";
import { createPortal } from "react-dom";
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
import B77FDeckMap, { type DeckViewMode } from "@/components/cargo/B77FDeckMap";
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
  formatExpiryCountdown,
  getBatchOwnershipCounts,
  isPalletLoadableByPilot,
  isPalletReservedByPilot,
  type WarehouseBatch,
} from "@/lib/cargoBatches";
import { getCargoFlagUrl } from "@/lib/cargoAirports";
import { cn } from "@/lib/utils";
import {
  getCargoAssetUrl,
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
import type { CargoFleetOut, CargoPalletOut } from "@/types/cargo";

const WAREHOUSE_PAGE_SIZE = 100;
const MAX_WAREHOUSE_PAGES = 5;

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
    <div className="space-y-3 px-4 py-4 sm:px-5">
      <Skeleton className="h-56 w-full rounded-xl" />
      <Skeleton className="h-12 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </div>
  );
}

export default function CargoDispatch() {
  const { fleetId: fleetIdParam } = useParams<{ fleetId: string }>();
  const navigate = useNavigate();
  const currentPilotId = useAppSelector((state) => state.auth.user?.id);
  const pilotCallsign = useAppSelector(
    (state) => state.auth.user?.callsign ?? state.auth.user?.username ?? undefined,
  );

  // Portal into Layout's global top bar (`#layout-header-slot`) when mounted
  const [headerSlot, setHeaderSlot] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => {
    setHeaderSlot(document.getElementById("layout-header-slot"));
  }, []);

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
  const [inspectedBatch, setInspectedBatch] = React.useState<WarehouseBatch | null>(null);
  const [deckViewMode, setDeckViewMode] = React.useState<DeckViewMode>("compact");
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

  // Keep inspected batch pallets synchronized after load/unload mutations
  const activeBatchPallets = React.useMemo(() => {
    if (!inspectedBatch) return [];
    const ids = new Set(inspectedBatch.pallets.map((p) => p.pallet_id));
    return warehousePallets.filter((p) => ids.has(p.pallet_id));
  }, [inspectedBatch, warehousePallets]);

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

  const closeInspectorSheet = () => {
    setSelectedPalletId(null);
    setInspectedBatch(null);
  };

  const handleSelectBatch = (batch: WarehouseBatch) => {
    setInspectedBatch(batch);
    const rep =
      batch.pallets.find((p) => isPalletReservedByPilot(p, currentPilotId)) ??
      batch.pallets.find((p) => p.status === "OPEN") ??
      batch.pallets[0];
    setSelectedPalletId(rep?.pallet_id ?? null);
  };

  const handleLoadSingle = async (palletId: string, slotCode: string) => {
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      await loadCargoOntoDeck({
        fleetId,
        items: [{ pallet_id: palletId, slot_code: slotCode }],
        auto_pack: false,
      }).unwrap();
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
      setStatusNotice(
        `Loaded ${palletIds.length} ${palletIds.length === 1 ? "pallet" : "pallets"} onto deck.`,
      );
    } catch (err) {
      setErrorBanner(formatDispatchError(err, "Could not load the selected pallets."));
    }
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
        closeInspectorSheet();
      }
      setStatusNotice(
        palletIds.length === 1
          ? `Returned ${palletIds[0]} to ${currentAirportIcao}.`
          : `Cleared ${palletIds.length} pallets back to ${currentAirportIcao}.`,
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

  // Compact single-line header bar — portaled into Layout's top header when available
  const headerBarContent = (
    <div className="flex w-full min-w-0 items-center justify-between gap-2 whitespace-nowrap">
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => navigate("/cargo")}
          className="h-8 shrink-0 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          <RiArrowLeftLine className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Fleet</span>
        </Button>

        <div className="h-4 w-px shrink-0 bg-border" />

        <RiPlaneLine className="hidden h-4 w-4 shrink-0 text-primary sm:block" aria-hidden="true" />
        <span className="shrink-0 font-mono text-sm font-extrabold tracking-tight text-foreground">
          {fleet.registration}
        </span>
        <Badge variant="outline" className="hidden shrink-0 font-mono text-[10px] md:inline-flex">
          {fleet.type_icao}
        </Badge>
        <Badge
          variant={fleet.mode === "LIVE" ? "airborne" : "burgundy"}
          className="hidden shrink-0 font-mono text-[10px] font-bold sm:inline-flex"
        >
          {fleet.mode}
        </Badge>
        <StatusPill status={pill.status} label={pill.label} className="hidden shrink-0 xl:inline-flex" />

        <span className="hidden shrink-0 items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] font-bold text-foreground md:inline-flex">
          <RiMapPin2Line className="h-3 w-3 text-primary" aria-hidden="true" />
          {fleet.current_icao}
        </span>

        <span
          title={`Claim status: ${claimCountdown}`}
          className={cn(
            "hidden shrink-0 items-center gap-1 font-mono text-[11px] 2xl:inline-flex",
            claimCountdown === "Expired" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          <RiTimeLine className="h-3 w-3" aria-hidden="true" />
          <span>{claimCountdown}</span>
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {fleet.status === "CLAIMED" && !isInFlight && (
          <HoldToConfirmButton
            duration={1500}
            disabled={deckBusy}
            onConfirm={() => void handleReleaseClaim()}
            className="inline-flex h-8 items-center rounded-md border border-border bg-transparent px-2.5 text-xs font-medium text-muted-foreground hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
          >
            <span>Release</span>
          </HoldToConfirmButton>
        )}

        {fleet.status === "READY" && (
          <Button
            type="button"
            size="sm"
            loading={isClaiming}
            disabled={deckBusy}
            onClick={() => void handleClaim()}
            className="h-8 gap-1 text-xs"
          >
            <RiCheckLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Claim</span>
          </Button>
        )}

        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Refresh"
          title="Refresh deck and cargo"
          onClick={() => {
            void refetchDeck();
            void refetchWarehouse();
          }}
          disabled={warehouseFetching || deckBusy}
          className="h-8 w-8 px-0"
        >
          <RiRefreshLine className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Open Loadsheet and NOTOC"
          onClick={() => setManifestSheetOpen(true)}
          className="h-8 gap-1.5 px-2.5 text-xs"
        >
          <RiFileList3Line className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Loadsheet</span>
        </Button>

        <Button
          type="button"
          size="sm"
          disabled={!manifest || (!isInFlight && loadedCount === 0)}
          onClick={() => {
            if (manifest) navigate(`/cargo/flights/${manifest.id}`);
          }}
          className="h-8 gap-1.5 px-3 text-xs font-semibold"
        >
          <RiFlightTakeoffLine className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{loadedCount > 0 ? `Dispatch (${loadedCount})` : "Dispatch"}</span>
        </Button>
      </div>
    </div>
  );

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
        <span>Unload {selectedPallet.pallet_id}</span>
      </Button>
    ) : undefined;

  return (
    <div
      className={cn(
        "flex flex-col gap-2 px-3 py-2 sm:px-4",
        deckViewMode !== "preview" && "lg:h-[calc(100vh-3.5rem)] lg:overflow-hidden",
      )}
    >
      {/* Global header portal when inside Layout, inline fallback in isolated views/tests */}
      {headerSlot
        ? createPortal(headerBarContent, headerSlot)
        : (
          <header className="shrink-0 rounded-xl border border-border bg-card px-3 py-2">
            {headerBarContent}
          </header>
        )}

      {/* Pinned Top Section: Alerts + In-Flight Banner + Aircraft Load Bay */}
      <div className="shrink-0 space-y-2.5">
        {errorBanner && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2 text-xs text-destructive"
          >
            <div className="flex items-center gap-2">
              <RiAlertLine className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              aria-label="Dismiss error"
              className="rounded p-0.5 hover:bg-destructive/15"
            >
              <RiCloseLine className="h-4 w-4" />
            </button>
          </div>
        )}

        {statusNotice && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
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

        {isInFlight && manifest && (
          <Card className="border-primary/40 bg-card">
            <CardContent className="flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <RiFlightLandLine className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <p className="text-xs font-bold uppercase tracking-wide text-foreground">
                  Active Flight ({manifest.origin_icao} &rarr; {manifest.destination_icao})
                </p>
                <Badge variant="airborne" className="font-mono text-[10px]">
                  {manifest.status}
                </Badge>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => navigate(`/cargo/flights/${manifest.id}`)}
                className="h-8 shrink-0 gap-1.5 text-xs"
              >
                <RiFlightTakeoffLine className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open Dispatch Center</span>
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Single pinned Aircraft Load Bay (Split / Zoom / Vertical Preview) */}
        <B77FDeckMap
          compact
          viewMode={deckViewMode}
          onViewModeChange={setDeckViewMode}
          deck={deck}
          selectedPalletId={selectedPalletId}
          activeDragPallet={activeDragPallet}
          onSelectPallet={(pallet) => {
            setInspectedBatch(null);
            setSelectedPalletId(pallet.pallet_id);
          }}
          onLoadPallet={(palletId, slotCode) => {
            if (!isInFlight) void handleLoadSingle(palletId, slotCode);
          }}
          onMoveSlot={(palletId, toSlotCode) => {
            if (!isInFlight) void handleMoveSlot(palletId, toSlotCode);
          }}
          onClearDeck={
            isInFlight
              ? undefined
              : () => void handleUnloadToWarehouse(deck.loaded_pallets.map((p) => p.pallet_id))
          }
          busy={deckBusy}
        />
      </div>

      {/* Independently Scrollable Cargo Grid underneath the pinned Aircraft Deck (hidden in plane-only Preview) */}
      {deckViewMode !== "preview" && (
      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        {isInFlight ? (
          <Card className="p-6 text-center">
            <RiBox3Line
              size={28}
              className="mx-auto mb-2 text-muted-foreground"
              aria-hidden="true"
            />
            <p className="text-sm font-semibold text-foreground">
              Loading locked while aircraft is {fleet.status}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Complete the active leg in the Flight Dispatch Center to resume loading.
            </p>
          </Card>
        ) : (
          <WarehouseBayGrid
            pallets={warehousePallets}
            airportIcao={currentAirportIcao}
            currentPilotId={currentPilotId}
            selectedPalletId={selectedPalletId}
            onSelectBatch={handleSelectBatch}
            onSelectPallet={(pallet) => {
              setInspectedBatch(null);
              setSelectedPalletId(pallet.pallet_id);
            }}
            onAutoPack={(ids) => void handleAutoPackIds(ids)}
            onDragStartPallet={(pallet) => setActiveDragPallet(pallet)}
            onDragEndPallet={() => setActiveDragPallet(null)}
            busy={deckBusy}
            totalAvailableCount={warehouseData?.total}
            isLoadingMore={isLoadingMorePages}
          />
        )}
      </div>
      )}

      {/* On-demand Details Sheet (Batch summary without individual pallet clutter, or loaded slot Inspector) */}
      <Sheet
        open={Boolean(selectedPallet || inspectedBatch)}
        onOpenChange={(open) => {
          if (!open) closeInspectorSheet();
        }}
      >
        <SheetContent side="right" className="flex flex-col gap-4 overflow-y-auto p-5 sm:max-w-md">
          {inspectedBatch ? (
            (() => {
              const totalKg = activeBatchPallets.reduce((sum, p) => sum + p.weight_kg, 0);
              const avgKg =
                activeBatchPallets.length > 0
                  ? Math.round(totalKg / activeBatchPallets.length)
                  : 0;
              const loadableIds = activeBatchPallets
                .filter((p) => isPalletLoadableByPilot(p, currentPilotId))
                .map((p) => p.pallet_id);
              const ownership = getBatchOwnershipCounts(
                { ...inspectedBatch, pallets: activeBatchPallets },
                currentPilotId,
              );
              const slotsPerPallet = activeBatchPallets[0]?.slots_required ?? 1;
              const earliestExpiry = activeBatchPallets.reduce<string | null>(
                (earliest, p) =>
                  p.expires_at && (!earliest || p.expires_at < earliest)
                    ? p.expires_at
                    : earliest,
                null,
              );
              const expiryLabel = formatExpiryCountdown(earliestExpiry);
              const flagUrl = getCargoFlagUrl(inspectedBatch.destinationIcao);
              const handling: string[] = [];
              if (inspectedBatch.notocCode) handling.push(inspectedBatch.notocCode);
              if (inspectedBatch.isDangerousGoods) handling.push("Dangerous Goods (CAO)");
              if (inspectedBatch.isQPrime) handling.push("Q-Prime (VIC)");

              return (
                <>
                  <SheetHeader className="pr-8">
                    <SheetTitle>{inspectedBatch.displayName}</SheetTitle>
                    <SheetDescription>
                      {inspectedBatch.tierName} &middot; Batch Summary
                    </SheetDescription>
                  </SheetHeader>

                  <div className="flex h-52 w-full shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/25 p-3">
                    <img
                      src={getCargoAssetUrl(inspectedBatch.imageId)}
                      alt={inspectedBatch.displayName}
                      className="h-full w-full object-contain drop-shadow-sm"
                    />
                  </div>

                  <dl className="space-y-2.5 rounded-xl border border-border bg-card p-4 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Destination</dt>
                      <dd className="inline-flex items-center gap-1.5 font-mono font-bold text-foreground">
                        {flagUrl && (
                          <img
                            src={flagUrl}
                            alt={inspectedBatch.destinationIcao}
                            className="h-3 w-4 rounded-[2px] object-cover"
                          />
                        )}
                        <span>{inspectedBatch.destinationIcao}</span>
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Available Count</dt>
                      <dd className="font-mono font-semibold text-foreground tabular-nums">
                        {activeBatchPallets.length}{" "}
                        {activeBatchPallets.length === 1 ? "pallet" : "pallets"}
                        {ownership.reservedByMe > 0 ? ` (${ownership.reservedByMe} yours)` : ""}
                        {ownership.reservedByOther > 0 ? ` (${ownership.reservedByOther} held)` : ""}
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Total Weight</dt>
                      <dd className="font-mono font-semibold text-foreground tabular-nums">
                        {totalKg.toLocaleString("en-US")} kg
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Avg per Pallet</dt>
                      <dd className="font-mono font-semibold text-foreground tabular-nums">
                        {avgKg.toLocaleString("en-US")} kg
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Deck Rule</dt>
                      <dd>
                        <Badge
                          variant={inspectedBatch.deckRule === "MAIN_ONLY" ? "stopped" : "outline"}
                          className="font-mono text-[10px]"
                        >
                          {inspectedBatch.deckRule}
                        </Badge>
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Footprint</dt>
                      <dd className="font-mono font-semibold text-foreground tabular-nums">
                        {slotsPerPallet} {slotsPerPallet === 1 ? "slot" : "slots"} / pallet
                      </dd>
                    </div>

                    {handling.length > 0 && (
                      <div className="flex items-start justify-between gap-3">
                        <dt className="text-muted-foreground">Handling</dt>
                        <dd className="text-right font-mono text-[11px] font-semibold text-foreground">
                          {handling.join(" · ")}
                        </dd>
                      </div>
                    )}

                    {expiryLabel && (
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-muted-foreground">Earliest Expiry</dt>
                        <dd className="font-mono font-semibold text-foreground">
                          {expiryLabel}
                        </dd>
                      </div>
                    )}
                  </dl>

                  {!isInFlight && loadableIds.length > 0 && (
                    <Button
                      type="button"
                      disabled={deckBusy}
                      loading={isLoadingCargo}
                      onClick={() => {
                        void handleAutoPackIds(loadableIds);
                        closeInspectorSheet();
                      }}
                      className="w-full"
                    >
                      Load All ({loadableIds.length})
                    </Button>
                  )}
                </>
              );
            })()
          ) : (
            <>
              <SheetHeader className="pr-8">
                <SheetTitle>Pallet Details</SheetTitle>
                <SheetDescription>
                  Inspect pallet specs, tracking history, or return onboard cargo.
                </SheetDescription>
              </SheetHeader>

              <PalletInspector pallet={selectedPallet} footer={inspectorFooter} />
            </>
          )}
        </SheetContent>
      </Sheet>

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
