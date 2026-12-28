import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  RiAlertLine,
  RiArrowLeftSLine,
  RiArrowRightLine,
  RiArrowRightSLine,
  RiBox3Line,
  RiListCheck2,
  RiMap2Line,
  RiPlaneLine,
  RiStackLine,
} from "@remixicon/react";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import CargoWarehouseMap, {
  type AirportSummary,
} from "@/components/cargo/warehouse/CargoWarehouseMap";
import WarehouseBatchCard, {
  groupPalletsIntoBatches,
} from "@/components/cargo/warehouse/WarehouseBatchCard";
import {
  CARGO_AIRPORT_LIST,
  getCargoAirportMeta,
} from "@/lib/cargoAirports";
import { cn } from "@/lib/utils";
import {
  useClaimCargoFleetMutation,
  useListCargoFleetQuery,
  useListWarehousePalletsQuery,
  useReservePalletMutation,
  useUnreservePalletMutation,
} from "@/store/api/cargoApi";
import { useAppSelector } from "@/store/hooks";
import type { AirportTier, CargoPalletOut, DeckRule } from "@/types/cargo";

const MAX_RESERVATIONS = 60;
const PAGE_SIZE = 100;

type ViewMode = "list" | "map";
type BatchModifier =
  | "ALL"
  | "MAIN_ONLY"
  | "ANY"
  | "Q_PRIME"
  | "DG"
  | "RESERVED_BY_ME";

const PRODUCT_TIER_OPTIONS = [
  { id: 1, name: "QR General" },
  { id: 2, name: "QR Fresh" },
  { id: 3, name: "QR Pharma" },
  { id: 4, name: "QR Courier" },
  { id: 5, name: "QR Mail" },
  { id: 6, name: "QR TechLift" },
  { id: 7, name: "QR SecureLift" },
  { id: 8, name: "QR Masterpiece" },
  { id: 9, name: "QR Live" },
  { id: 10, name: "QR Aerospace" },
  { id: 11, name: "QR EnergyLift" },
  { id: 12, name: "QR Drive" },
];

export default function CargoWarehouse() {
  const navigate = useNavigate();
  const currentPilotId = useAppSelector((state) => state.auth.user?.id);

  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [selectedAirport, setSelectedAirport] = useState<string>("ALL");
  const [airportSearch, setAirportSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<"ALL" | AirportTier>("ALL");

  const [modifier, setModifier] = useState<BatchModifier>("ALL");
  const [search, setSearch] = useState("");
  const [originFilter, setOriginFilter] = useState("");
  const [destFilter, setDestFilter] = useState("");
  const [productFilter, setProductFilter] = useState<string>("ALL");
  const [page, setPage] = useState(1);

  const [reviewOpen, setReviewOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyPalletIds, setBusyPalletIds] = useState<Set<string>>(new Set());

  const deckRuleParam: DeckRule | undefined =
    modifier === "MAIN_ONLY"
      ? "MAIN_ONLY"
      : modifier === "ANY"
        ? "ANY"
        : undefined;

  const queryParams = useMemo(
    () => ({
      current_icao: selectedAirport === "ALL" ? undefined : selectedAirport,
      origin_icao: originFilter.trim().toUpperCase() || undefined,
      destination_icao: destFilter.trim().toUpperCase() || undefined,
      product_id: productFilter === "ALL" ? undefined : Number(productFilter),
      deck_rule: deckRuleParam,
      is_q_prime: modifier === "Q_PRIME" ? true : undefined,
      is_dangerous_goods: modifier === "DG" ? true : undefined,
      reserved_by_me: modifier === "RESERVED_BY_ME" ? true : undefined,
      search: search.trim() || undefined,
      page,
      page_size: PAGE_SIZE,
    }),
    [
      selectedAirport,
      originFilter,
      destFilter,
      productFilter,
      deckRuleParam,
      modifier,
      search,
      page,
    ],
  );

  const {
    data: warehouseData,
    isLoading,
    isFetching,
    isError,
  } = useListWarehousePalletsQuery(queryParams);

  // Global baseline query (no location filter) keeps sidebar counts intact when drilled into one airport
  const { data: globalSummaryData } = useListWarehousePalletsQuery({
    page: 1,
    page_size: PAGE_SIZE,
  });

  // Current pilot's personal reservations for sticky bottom tray (X / 60 Pallets)
  const { data: myReservedData } = useListWarehousePalletsQuery({
    reserved_by_me: true,
    status: "RESERVED",
    page: 1,
    page_size: PAGE_SIZE,
  });

  const { data: fleet = [] } = useListCargoFleetQuery();

  const [reservePallet] = useReservePalletMutation();
  const [unreservePallet] = useUnreservePalletMutation();
  const [claimCargoFleet, { isLoading: isClaiming }] =
    useClaimCargoFleetMutation();

  const pallets = warehouseData?.items ?? [];
  const totalPallets = warehouseData?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalPallets / PAGE_SIZE));
  const myReservedPallets = myReservedData?.items ?? [];
  const myReservedCount = myReservedData?.total ?? myReservedPallets.length;
  const remainingCap = Math.max(0, MAX_RESERVATIONS - myReservedCount);

  const batches = useMemo(() => groupPalletsIntoBatches(pallets), [pallets]);

  // Aggregate per-airport counts & ready aircraft for Sidebar and Map pins
  const allAirportSummaries: AirportSummary[] = useMemo(() => {
    const counts = new Map<string, number>();
    const baseline = globalSummaryData?.items ?? pallets;
    for (const p of baseline) {
      const loc = p.current_icao ?? p.origin_icao;
      counts.set(loc, (counts.get(loc) ?? 0) + 1);
    }

    const readyByAirport = new Map<string, typeof fleet>();
    for (const f of fleet) {
      if (f.status === "READY") {
        const list = readyByAirport.get(f.current_icao) ?? [];
        list.push(f);
        readyByAirport.set(f.current_icao, list);
      }
    }

    const merged = new Map<string, AirportSummary>();
    for (const meta of CARGO_AIRPORT_LIST) {
      merged.set(meta.icao, {
        icao: meta.icao,
        city: meta.city,
        tier: meta.tier,
        palletCount: counts.get(meta.icao) ?? 0,
        readyFleet: readyByAirport.get(meta.icao) ?? [],
        lat: meta.lat,
        lon: meta.lon,
      });
    }

    // Include any runtime airports returned by API even if not in static catalog
    for (const [icao, cnt] of counts.entries()) {
      if (!merged.has(icao)) {
        const meta = getCargoAirportMeta(icao);
        merged.set(icao, {
          icao,
          city: meta?.city ?? icao,
          tier: meta?.tier ?? "SPOKE",
          palletCount: cnt,
          readyFleet: readyByAirport.get(icao) ?? [],
          lat: meta?.lat ?? 25.2731,
          lon: meta?.lon ?? 51.6081,
        });
      }
    }

    return Array.from(merged.values()).sort((a, b) => {
      if (b.palletCount !== a.palletCount) return b.palletCount - a.palletCount;
      if (b.readyFleet.length !== a.readyFleet.length) {
        return b.readyFleet.length - a.readyFleet.length;
      }
      return a.icao.localeCompare(b.icao);
    });
  }, [globalSummaryData?.items, pallets, fleet]);

  const filteredAirports = useMemo(() => {
    const q = airportSearch.trim().toLowerCase();
    return allAirportSummaries.filter((ap) => {
      if (tierFilter !== "ALL" && ap.tier !== tierFilter) return false;
      if (
        q &&
        !ap.icao.toLowerCase().includes(q) &&
        !ap.city.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allAirportSummaries, airportSearch, tierFilter]);

  const reservationBreakdown = useMemo(() => {
    const byAirport = new Map<
      string,
      { icao: string; count: number; weightKg: number }
    >();
    for (const p of myReservedPallets) {
      const loc = p.current_icao ?? p.origin_icao;
      const cur = byAirport.get(loc);
      if (cur) {
        cur.count += 1;
        cur.weightKg += p.weight_kg;
      } else {
        byAirport.set(loc, { icao: loc, count: 1, weightKg: p.weight_kg });
      }
    }
    return Array.from(byAirport.values()).sort((a, b) => b.count - a.count);
  }, [myReservedPallets]);

  // Determine best aircraft to Claim & Load for bottom bar CTA
  const targetIcaoForClaim =
    selectedAirport !== "ALL"
      ? selectedAirport
      : reservationBreakdown[0]?.icao ?? "OTHH";

  const claimedByMeAtTarget = useMemo(
    () =>
      fleet.find(
        (f) =>
          f.current_icao === targetIcaoForClaim &&
          (f.status === "CLAIMED" || f.status === "IN_FLIGHT") &&
          currentPilotId !== undefined &&
          f.claimed_by_pilot_id === currentPilotId,
      ) ?? null,
    [fleet, targetIcaoForClaim, currentPilotId],
  );

  const readyFrameAtTarget = useMemo(
    () =>
      fleet.find(
        (f) => f.current_icao === targetIcaoForClaim && f.status === "READY",
      ) ??
      fleet.find((f) => f.status === "READY") ??
      null,
    [fleet, targetIcaoForClaim],
  );

  const setBusy = (ids: string[], busy: boolean) => {
    setBusyPalletIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (busy) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const handleReserve = async (palletId: string) => {
    setActionError(null);
    setBusy([palletId], true);
    try {
      await reservePallet(palletId).unwrap();
    } catch {
      setActionError(`Could not reserve pallet ${palletId}. Check the 60-pallet limit.`);
    } finally {
      setBusy([palletId], false);
    }
  };

  const handleUnreserve = async (palletId: string) => {
    setActionError(null);
    setBusy([palletId], true);
    try {
      await unreservePallet(palletId).unwrap();
    } catch {
      setActionError(`Could not unreserve pallet ${palletId}.`);
    } finally {
      setBusy([palletId], false);
    }
  };

  const handleReserveAllOpen = async (palletIds: string[]) => {
    if (palletIds.length === 0) return;
    setActionError(null);
    setBusy(palletIds, true);
    try {
      for (const id of palletIds) {
        await reservePallet(id).unwrap();
      }
    } catch {
      setActionError("Batch reservation stopped before all pallets could be reserved.");
    } finally {
      setBusy(palletIds, false);
    }
  };

  const handleClaimAndLoad = async () => {
    setActionError(null);
    if (claimedByMeAtTarget) {
      navigate(`/cargo/dispatch/${claimedByMeAtTarget.id}`);
      return;
    }
    if (!readyFrameAtTarget) {
      navigate("/cargo");
      return;
    }
    try {
      await claimCargoFleet({ fleetId: readyFrameAtTarget.id }).unwrap();
      navigate(`/cargo/dispatch/${readyFrameAtTarget.id}`);
    } catch {
      setActionError(
        `Could not claim ${readyFrameAtTarget.registration}. Pick another ready B77F on Cargo Fleet.`,
      );
    }
  };

  const selectedAirportMeta =
    selectedAirport === "ALL"
      ? null
      : allAirportSummaries.find((a) => a.icao === selectedAirport) ?? {
          icao: selectedAirport,
          city: getCargoAirportMeta(selectedAirport)?.city ?? selectedAirport,
          tier: getCargoAirportMeta(selectedAirport)?.tier ?? "MAJOR",
          palletCount: pallets.length,
          readyFleet: [],
          lat: 25.2731,
          lon: 51.6081,
        };

  const modifierButtons: Array<{ key: BatchModifier; label: string }> = [
    { key: "ALL", label: "All Batches" },
    { key: "MAIN_ONLY", label: "MAIN_ONLY" },
    { key: "ANY", label: "ANY DECK" },
    { key: "Q_PRIME", label: "Q-Prime" },
    { key: "DG", label: "DG (CAO)" },
    { key: "RESERVED_BY_ME", label: "My Reserved" },
  ];

  const modifierPillsNode = (
    <div className="flex flex-wrap items-center gap-1.5">
      {modifierButtons.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          onClick={() => {
            setModifier(key);
            setPage(1);
          }}
          className={cn(
            "rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors",
            modifier === key
              ? "border-primary/40 bg-primary/10 text-primary"
              : "border-border bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 pb-28 pt-6 sm:px-6">
      {/* Top Page Header & List / Map Switch */}
      <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <img
              src="/assets/cargo/QRV_Cargo_Logo.webp"
              alt="Qatari Virtual Cargo"
              className="h-10 w-auto shrink-0 object-contain dark:hidden"
            />
            <img
              src="/assets/cargo/QRV_Cargo_Logo_White.webp"
              alt="Qatari Virtual Cargo"
              className="hidden h-10 w-auto shrink-0 object-contain dark:block"
            />
            <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
              Global Warehouse
            </h1>
            <Badge variant="burgundy" className="font-mono">
              59 AIRPORTS
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Browse open freight across the Qatar Airways Cargo network and
            reserve up to 60 pallets ahead of dispatch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-muted/60 p-1">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                viewMode === "list"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <RiListCheck2 size={14} aria-hidden="true" />
              <span>List View</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("map")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                viewMode === "map"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <RiMap2Line size={14} aria-hidden="true" />
              <span>Map View</span>
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => navigate("/cargo")}
            className="gap-1.5"
          >
            <RiPlaneLine size={15} aria-hidden="true" />
            <span>Ready Fleet</span>
          </Button>
        </div>
      </header>

      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <RiAlertLine size={16} className="flex-shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {isError && (
        <Card className="border-red-500/40 bg-red-500/5 p-4 text-sm text-red-600 dark:text-red-400">
          Failed to load warehouse pallets. Please retry shortly.
        </Card>
      )}

      {viewMode === "map" ? (
        <CargoWarehouseMap
          airports={filteredAirports}
          selectedAirport={selectedAirport}
          onSelectAirport={(icao) => {
            setSelectedAirport(icao);
            setPage(1);
          }}
          airportSearch={airportSearch}
          onAirportSearchChange={setAirportSearch}
          tierFilter={tierFilter}
          onTierFilterChange={setTierFilter}
          batches={batches}
          palletsAtAirport={pallets}
          currentPilotId={currentPilotId}
          remainingCap={remainingCap}
          busyPalletIds={busyPalletIds}
          onReserve={handleReserve}
          onUnreserve={handleUnreserve}
          onReserveAllOpen={handleReserveAllOpen}
          modifierSlot={modifierPillsNode}
        />
      ) : (
        /* LIST VIEW — Matches Image 3 split layout */
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Airport Directory Sidebar */}
          <aside className="space-y-3 lg:col-span-4 xl:col-span-3">
            <Card className="space-y-3 p-3.5">
              <ShimmerInput
                value={airportSearch}
                onChange={(e) => setAirportSearch(e.target.value)}
                onClear={() => setAirportSearch("")}
                placeholder="Search ICAO or city..."
                aria-label="Search sidebar airports"
              />

              <div className="grid grid-cols-4 gap-1 rounded-xl border border-border bg-muted/50 p-1">
                {(["ALL", "HUB", "MAJOR", "SPOKE"] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setTierFilter(tier)}
                    className={cn(
                      "rounded-lg py-1 text-[11px] font-semibold transition-colors",
                      tierFilter === tier
                        ? "bg-card text-primary shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {tier === "ALL" ? "All" : tier}
                  </button>
                ))}
              </div>

              <div className="max-h-[540px] space-y-2 overflow-y-auto pr-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAirport("ALL");
                    setPage(1);
                  }}
                  className={cn(
                    "w-full rounded-xl border p-3 text-left transition-colors",
                    selectedAirport === "ALL"
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card hover:border-primary/40",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-foreground">
                      All Network Airports
                    </span>
                    <Badge variant="outline" className="font-mono">
                      GLOBAL
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Browse every active station
                  </p>
                </button>

                {filteredAirports.map((ap) => {
                  const isActive = selectedAirport === ap.icao;
                  return (
                    <button
                      key={ap.icao}
                      type="button"
                      onClick={() => {
                        setSelectedAirport(ap.icao);
                        setPage(1);
                      }}
                      className={cn(
                        "w-full rounded-xl border p-3 text-left transition-colors",
                        isActive
                          ? "border-primary bg-primary/5"
                          : "border-border bg-card hover:border-primary/40",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-foreground">
                          <span className="font-mono">{ap.icao}</span> &mdash;{" "}
                          {ap.city}
                        </span>
                        <Badge
                          variant={ap.tier === "HUB" ? "burgundy" : "outline"}
                          className="font-mono"
                        >
                          {ap.tier}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {ap.palletCount} Pallets &middot; {ap.readyFleet.length}{" "}
                        B77F Ready
                      </p>
                    </button>
                  );
                })}
              </div>
            </Card>
          </aside>

          {/* Right Main Batch Panel */}
          <section className="space-y-4 lg:col-span-8 xl:col-span-9">
            <Card className="space-y-4 p-4 sm:p-5">
              {/* Station Heading */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-extrabold text-foreground">
                      {selectedAirportMeta ? (
                        <>
                          <span className="font-mono">
                            {selectedAirportMeta.icao}
                          </span>{" "}
                          &mdash; {selectedAirportMeta.city}
                        </>
                      ) : (
                        "All Network Airports"
                      )}
                    </h2>
                    {selectedAirportMeta && (
                      <Badge
                        variant={
                          selectedAirportMeta.tier === "HUB"
                            ? "burgundy"
                            : "outline"
                        }
                        className="font-mono"
                      >
                        {selectedAirportMeta.tier}
                      </Badge>
                    )}
                    {selectedAirportMeta &&
                      selectedAirportMeta.readyFleet.length > 0 && (
                        <Badge variant="airborne" className="gap-1 font-mono">
                          <RiPlaneLine size={12} aria-hidden="true" />
                          {selectedAirportMeta.readyFleet.length} B77F Ready (
                          {selectedAirportMeta.readyFleet[0].registration})
                        </Badge>
                      )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {totalPallets} pallets grouped into {batches.length} AWB{" "}
                    {batches.length === 1 ? "batch" : "batches"}
                  </p>
                </div>
              </div>

              {/* Query Filter Controls (matching every filter param of Issue #144) */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                <ShimmerInput
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  onClear={() => {
                    setSearch("");
                    setPage(1);
                  }}
                  placeholder="Search pallet ID or route..."
                  aria-label="Search pallets or routes"
                />

                <Input
                  value={originFilter}
                  onChange={(e) => {
                    setOriginFilter(e.target.value.toUpperCase());
                    setPage(1);
                  }}
                  placeholder="Origin ICAO (optional)"
                  aria-label="Origin ICAO"
                  maxLength={4}
                  className="font-mono uppercase"
                />

                <Input
                  value={destFilter}
                  onChange={(e) => {
                    setDestFilter(e.target.value.toUpperCase());
                    setPage(1);
                  }}
                  placeholder="Destination ICAO (optional)"
                  aria-label="Destination ICAO"
                  maxLength={4}
                  className="font-mono uppercase"
                />

                <Select
                  value={productFilter}
                  onValueChange={(value) => {
                    setProductFilter(value);
                    setPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Filter product tier">
                    <SelectValue placeholder="All Product Tiers" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Product Tiers</SelectItem>
                    {PRODUCT_TIER_OPTIONS.map((t) => (
                      <SelectItem key={t.id} value={String(t.id)}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {modifierPillsNode}
            </Card>

            {isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-28 w-full rounded-xl" />
                <Skeleton className="h-28 w-full rounded-xl" />
                <Skeleton className="h-28 w-full rounded-xl" />
              </div>
            ) : batches.length === 0 ? (
              <Card className="p-10 text-center text-sm text-muted-foreground">
                <RiBox3Line
                  size={28}
                  className="mx-auto mb-2 text-muted-foreground"
                  aria-hidden="true"
                />
                No open or reserved pallets match the active filters.
              </Card>
            ) : (
              <div className="space-y-3">
                {batches.map((batch) => (
                  <WarehouseBatchCard
                    key={batch.key}
                    batch={batch}
                    currentPilotId={currentPilotId}
                    remainingCap={remainingCap}
                    busyPalletIds={busyPalletIds}
                    onReserve={handleReserve}
                    onUnreserve={handleUnreserve}
                    onReserveAllOpen={handleReserveAllOpen}
                  />
                ))}
              </div>
            )}

            {totalPages > 1 && (
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Page {page} of {totalPages} ({totalPallets} total)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page <= 1 || isFetching}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <RiArrowLeftSLine size={15} aria-hidden="true" />
                    <span>Previous</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages || isFetching}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    <span>Next</span>
                    <RiArrowRightSLine size={15} aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sticky Bottom Reservation Bar — Matches Images 3 & 4 */}
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-card/95 px-4 py-3 shadow-lg backdrop-blur lg:pl-64">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-[180px]">
              <div className="text-xs font-bold text-foreground">
                My Reservations: {myReservedCount} / {MAX_RESERVATIONS} Pallets
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((myReservedCount / MAX_RESERVATIONS) * 100))}%`,
                  }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {reservationBreakdown.slice(0, 3).map((item) => (
                <button
                  key={item.icao}
                  type="button"
                  onClick={() => {
                    setSelectedAirport(item.icao);
                    setPage(1);
                  }}
                  className="rounded-full border border-border bg-muted/50 px-3 py-1 text-xs font-semibold tabular-nums text-foreground hover:border-primary/40"
                >
                  {item.icao} ({item.count} &middot;{" "}
                  {item.weightKg.toLocaleString()} kg)
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReviewOpen(true)}
            >
              Review List
            </Button>

            <Button
              type="button"
              size="sm"
              disabled={isClaiming}
              onClick={handleClaimAndLoad}
              className="gap-1.5"
            >
              <span>
                {claimedByMeAtTarget
                  ? `Open ${claimedByMeAtTarget.registration} at ${claimedByMeAtTarget.current_icao}`
                  : readyFrameAtTarget
                    ? `Claim ${readyFrameAtTarget.registration} & Load at ${readyFrameAtTarget.current_icao}`
                    : "Open Cargo Fleet"}
              </span>
              <RiArrowRightLine size={15} aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

      {/* Review Reserved Pallets Drawer */}
      <Sheet open={reviewOpen} onOpenChange={setReviewOpen}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-4 overflow-y-auto sm:max-w-md"
        >
          <SheetHeader>
            <SheetTitle>
              My Reserved Pallets ({myReservedCount} / {MAX_RESERVATIONS})
            </SheetTitle>
            <SheetDescription>
              Reservations hold pallets in your queue for up to 7 days until you
              load them onto a B77F freighter.
            </SheetDescription>
          </SheetHeader>

          {myReservedPallets.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              You have no reserved pallets yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {myReservedPallets.map((pallet: CargoPalletOut) => (
                <div
                  key={pallet.pallet_id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-bold text-foreground">
                      {pallet.pallet_id}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {pallet.display_name} &middot;{" "}
                      <span className="font-mono">
                        {pallet.current_icao ?? pallet.origin_icao} &rarr;{" "}
                        {pallet.destination_icao}
                      </span>{" "}
                      &middot; {pallet.weight_kg.toLocaleString()} kg
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busyPalletIds.has(pallet.pallet_id)}
                    onClick={() => handleUnreserve(pallet.pallet_id)}
                  >
                    Unreserve
                  </Button>
                </div>
              ))}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
