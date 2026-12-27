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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill, type FlightStatus } from "@/components/ui/status-pill";
import {
  useClaimCargoFleetMutation,
  useCompleteCargoManifestMutation,
  useDepartCargoManifestMutation,
  useGetCargoDeckQuery,
  useGetCargoManifestDetailQuery,
  useListWarehousePalletsQuery,
  useLoadCargoOntoDeckMutation,
  useMoveCargoSlotMutation,
  useReleaseCargoFleetMutation,
  useUnloadCargoToWarehouseMutation,
} from "@/store/api/cargoApi";
import { useAppSelector } from "@/store/hooks";
import type {
  CargoDepartRequest,
  CargoFleetOut,
  CargoPalletOut,
} from "@/types/cargo";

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
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Skeleton className="h-80 rounded-xl lg:col-span-8 xl:col-span-9" />
        <Skeleton className="h-80 rounded-xl lg:col-span-4 xl:col-span-3" />
      </div>
    </div>
  );
}

export default function CargoDispatch() {
  const { fleetId: fleetIdParam } = useParams<{ fleetId: string }>();
  const navigate = useNavigate();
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
      page_size: 100,
    },
    { skip: !currentAirportIcao },
  );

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
  const [departCargoManifest, { isLoading: isDeparting }] =
    useDepartCargoManifestMutation();
  const [completeCargoManifest, { isLoading: isCompleting }] =
    useCompleteCargoManifestMutation();

  const [selectedPalletId, setSelectedPalletId] = React.useState<string | null>(null);
  const [activeDragPallet, setActiveDragPallet] = React.useState<CargoPalletOut | null>(null);
  const [errorBanner, setErrorBanner] = React.useState<string | null>(null);
  const [departError, setDepartError] = React.useState<string | null>(null);
  const [statusNotice, setStatusNotice] = React.useState<string | null>(null);

  // Complete flight form state
  const [arrivalIcao, setArrivalIcao] = React.useState("");
  const [landingFpmInput, setLandingFpmInput] = React.useState("");
  const [carryOverIds, setCarryOverIds] = React.useState<Set<string>>(() => new Set());
  const [completedBanner, setCompletedBanner] = React.useState<string | null>(null);

  const warehousePallets = warehouseData?.items ?? [];

  const allVisiblePallets = React.useMemo(
    () => [...(deck?.loaded_pallets ?? []), ...warehousePallets],
    [deck?.loaded_pallets, warehousePallets],
  );

  const selectedPallet = React.useMemo(
    () => allVisiblePallets.find((p) => p.pallet_id === selectedPalletId) ?? null,
    [allVisiblePallets, selectedPalletId],
  );

  React.useEffect(() => {
    if (
      deck?.manifest?.destination_icao &&
      deck.manifest.destination_icao !== deck.manifest.origin_icao
    ) {
      setArrivalIcao(deck.manifest.destination_icao);
    }
  }, [deck?.manifest?.destination_icao, deck?.manifest?.origin_icao]);

  // Prune stale carry-over selections whenever loaded pallets change
  React.useEffect(() => {
    const loadedSet = new Set((deck?.loaded_pallets ?? []).map((p) => p.pallet_id));
    setCarryOverIds((prev) => {
      const next = new Set<string>();
      for (const id of prev) {
        if (loadedSet.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [deck?.loaded_pallets]);

  const deckBusy =
    isClaiming ||
    isReleasing ||
    isLoadingCargo ||
    isMovingSlot ||
    isUnloading ||
    isDeparting ||
    isCompleting;

  const isInFlight =
    deck?.fleet.status === "IN_FLIGHT" ||
    deck?.manifest?.status === "IN_FLIGHT" ||
    deck?.manifest?.status === "AWAITING_PIREP";

  const handleLoadSingle = async (palletId: string, slotCode: string) => {
    setErrorBanner(null);
    setStatusNotice(null);
    try {
      await loadCargoOntoDeck({
        fleetId,
        items: [{ pallet_id: palletId, slot_code: slotCode }],
        auto_pack: false,
      }).unwrap();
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
      setStatusNotice(
        `Auto-packed ${palletIds.length} ${palletIds.length === 1 ? "pallet" : "pallets"} onto deck.`,
      );
    } catch (err) {
      setErrorBanner(formatDispatchError(err, "Auto-Pack could not load the selected pallets."));
    }
  };

  const handleDeckAutoPack = async () => {
    const ids = warehousePallets.map((p) => p.pallet_id);
    if (ids.length === 0) {
      setErrorBanner(`No staged warehouse pallets available at ${currentAirportIcao}.`);
      return;
    }
    await handleAutoPackIds(ids);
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

  const handleDepart = async (payload: CargoDepartRequest) => {
    if (!deck?.manifest) return;
    setDepartError(null);
    setErrorBanner(null);
    setCompletedBanner(null);
    try {
      const updated = await departCargoManifest({
        manifestId: deck.manifest.id,
        ...payload,
      }).unwrap();
      setManifestSheetOpen(false);
      setArrivalIcao(updated.destination_icao);
      setStatusNotice(
        `Manifest #${updated.id} departed ${updated.origin_icao} -> ${updated.destination_icao}.`,
      );
    } catch (err) {
      const msg = formatDispatchError(err, "Could not depart manifest.");
      setDepartError(msg);
      setErrorBanner(msg);
    }
  };

  const toggleCarryOver = (palletId: string) => {
    setCarryOverIds((prev) => {
      const next = new Set(prev);
      if (next.has(palletId)) {
        next.delete(palletId);
      } else {
        next.add(palletId);
      }
      return next;
    });
  };

  const handleCompleteLeg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deck?.manifest) return;
    const cleanArrival = arrivalIcao.trim().toUpperCase();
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

    const validCarryOver = deck.loaded_pallets
      .filter(
        (p) =>
          p.destination_icao.toUpperCase() !== cleanArrival &&
          carryOverIds.has(p.pallet_id),
      )
      .map((p) => p.pallet_id);

    setErrorBanner(null);
    setStatusNotice(null);
    try {
      const done = await completeCargoManifest({
        manifestId: deck.manifest.id,
        arrival_icao: cleanArrival,
        landing_fpm: parsedFpm,
        carry_over_pallet_ids: validCarryOver,
      }).unwrap();
      setCompletedBanner(
        `Flight completed at ${done.destination_icao} (${done.total_pallets} pallets processed${
          validCarryOver.length > 0 ? `, ${validCarryOver.length} carried over` : ""
        }).`,
      );
      setLandingFpmInput("");
      setCarryOverIds(new Set());
    } catch (err) {
      setErrorBanner(formatDispatchError(err, "Could not complete cargo flight."));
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
        <Card className="p-8 space-y-4">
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
  const cleanArrivalUpper = arrivalIcao.trim().toUpperCase();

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
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void refetchDeck();
              void refetchWarehouse();
            }}
            disabled={warehouseFetching || deckBusy}
            className="gap-1.5"
          >
            <RiRefreshLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </Button>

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

          {fleet.status === "CLAIMED" && !isInFlight && (
            <HoldToConfirmButton
              duration={1500}
              disabled={deckBusy}
              onConfirm={() => void handleReleaseClaim()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 px-3 text-xs font-semibold text-destructive hover:bg-destructive/20 disabled:opacity-50"
            >
              <span>Release Claim</span>
            </HoldToConfirmButton>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setManifestSheetOpen(true)}
            className="gap-1.5"
          >
            <RiFileList3Line className="h-4 w-4" aria-hidden="true" />
            <span>Generate Manifest &amp; NOTOC</span>
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={!manifest || (!isInFlight && deck.loaded_pallets.length === 0)}
            onClick={() => {
              if (manifest) navigate(`/cargo/flights/${manifest.id}`);
            }}
            className="gap-1.5 bg-brand text-white hover:bg-brand-dark"
          >
            <RiFlightTakeoffLine className="h-4 w-4" aria-hidden="true" />
            <span>Proceed to Dispatch</span>
          </Button>
        </div>
      </header>

      {/* Error / Status / Completion Alerts */}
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

      {completedBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-700 dark:text-emerald-300"
        >
          <div className="flex items-center gap-2">
            <RiCheckLine className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{completedBanner}</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => navigate("/cargo")}>
            Return to Cargo Fleet
          </Button>
        </div>
      )}

      {statusNotice && !completedBanner && (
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

      {/* Active In-Flight Arrival & Complete Leg Card */}
      {isInFlight && manifest && (
        <Card className="border-2 border-primary/40 bg-card shadow-sm">
          <CardHeader className="border-b border-border/70 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RiFlightLandLine
                  className="h-4 w-4 text-primary"
                  aria-hidden="true"
                />
                <CardTitle className="text-sm font-bold tracking-wide uppercase">
                  Arrival &amp; Complete Leg ({manifest.origin_icao} &rarr;{" "}
                  {manifest.destination_icao})
                </CardTitle>
              </div>
              <Badge variant="airborne" className="font-mono text-[10px]">
                {manifest.status}
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="p-4">
            <form onSubmit={(e) => void handleCompleteLeg(e)} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label
                    htmlFor="complete-arrival-icao"
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Arrival ICAO
                  </label>
                  <Input
                    id="complete-arrival-icao"
                    mono
                    maxLength={4}
                    placeholder="e.g. OTHH"
                    value={arrivalIcao}
                    onChange={(e) => setArrivalIcao(e.target.value.toUpperCase())}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="complete-landing-fpm"
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Landing Rate (fpm)
                  </label>
                  <Input
                    id="complete-landing-fpm"
                    mono
                    type="number"
                    placeholder="e.g. -180"
                    value={landingFpmInput}
                    onChange={(e) => setLandingFpmInput(e.target.value)}
                  />
                </div>

                <div className="flex items-end">
                  <Button
                    type="submit"
                    loading={isCompleting}
                    disabled={deckBusy || cleanArrivalUpper.length !== 4}
                    className="w-full gap-2 bg-brand text-white hover:bg-brand-dark"
                  >
                    <RiFlightLandLine className="h-4 w-4" aria-hidden="true" />
                    <span>Complete Cargo Flight</span>
                  </Button>
                </div>
              </div>

              {deck.loaded_pallets.length > 0 && (
                <div className="space-y-2 rounded-lg border border-border bg-muted/25 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Multi-Stop Carry-Over Selection
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Pallets matching {cleanArrivalUpper || "arrival"} are delivered automatically;
                      check through-cargo to keep onboard.
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {deck.loaded_pallets.map((pallet) => {
                      const isFinalDest =
                        cleanArrivalUpper.length === 4 &&
                        pallet.destination_icao.toUpperCase() === cleanArrivalUpper;
                      const isCarryOver = !isFinalDest && carryOverIds.has(pallet.pallet_id);

                      return (
                        <label
                          key={pallet.pallet_id}
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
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
                            variant={isFinalDest ? "airborne" : isCarryOver ? "gold" : "outline"}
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

      {/* Top Deck Schematic */}
      <B77FDeckMap
        deck={deck}
        selectedPalletId={selectedPalletId}
        activeDragPallet={activeDragPallet}
        onSelectPallet={(pallet) => setSelectedPalletId(pallet.pallet_id)}
        onLoadPallet={(palletId, slotCode) => {
          if (!isInFlight) void handleLoadSingle(palletId, slotCode);
        }}
        onMoveSlot={(palletId, toSlotCode) => {
          if (!isInFlight) void handleMoveSlot(palletId, toSlotCode);
        }}
        onAutoPack={isInFlight ? undefined : () => void handleDeckAutoPack()}
        onClearDeck={
          isInFlight
            ? undefined
            : () => void handleUnloadToWarehouse(deck.loaded_pallets.map((p) => p.pallet_id))
        }
        busy={deckBusy}
      />

      {/* Bottom Dispatch Grid: Warehouse Bays + Pallet Inspector */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8 xl:col-span-9">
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
              selectedPalletId={selectedPalletId}
              onSelectPallet={(pallet) => setSelectedPalletId(pallet.pallet_id)}
              onAutoPack={(ids) => void handleAutoPackIds(ids)}
              onDragStartPallet={(pallet) => setActiveDragPallet(pallet)}
              onDragEndPallet={() => setActiveDragPallet(null)}
              busy={deckBusy}
            />
          )}
        </div>

        <div className="space-y-3 lg:col-span-4 xl:col-span-3">
          <PalletInspector pallet={selectedPallet} />

          {selectedPallet?.status === "IN_PLANE" && !isInFlight && (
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
          )}
        </div>
      </div>

      {/* Manifest & NOTOC Slide-Over Sheet */}
      <ManifestNotocSheet
        open={manifestSheetOpen}
        onOpenChange={(open) => {
          setManifestSheetOpen(open);
          if (!open) setDepartError(null);
        }}
        deck={deck}
        manifestDetail={manifestDetail ?? null}
        captainCallsign={pilotCallsign}
        isDeparting={isDeparting}
        departError={departError}
        onDepart={isInFlight ? undefined : handleDepart}
      />
    </div>
  );
}
