import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  RiAlertLine,
  RiEarthLine,
} from "@remixicon/react";
import ReservationBar from "@/components/cargo/warehouse/ReservationBar";
import RouteBatches from "@/components/cargo/warehouse/RouteBatches";
import {
  ALL_PALLETS,
  useAirportSummaries,
  usePalletActions,
} from "@/components/cargo/warehouse/useWarehouse";
import { groupPalletsIntoBatches } from "@/components/cargo/warehouse/WarehouseBatchCard";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Page } from "@/components/layout/Page";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CARGO_AIRPORT_LIST } from "@/lib/cargoAirports";
import { useListWarehousePalletsQuery } from "@/store/api/cargoApi";
import { useAppSelector } from "@/store/hooks";
import type { DeckRule } from "@/types/cargo";

type BatchModifier =
  | "ALL"
  | "MAIN_ONLY"
  | "ANY"
  | "Q_PRIME"
  | "DG"
  | "RESERVED_BY_ME";

const MODIFIERS: Array<[BatchModifier, string]> = [
  ["ALL", "All"],
  ["MAIN_ONLY", "Main deck"],
  ["ANY", "Any deck"],
  ["Q_PRIME", "Q-Prime"],
  ["DG", "Dangerous goods"],
  ["RESERVED_BY_ME", "Mine"],
];

const DESTINATIONS = [...CARGO_AIRPORT_LIST].sort((a, b) => a.city.localeCompare(b.city));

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
  const [params] = useSearchParams();

  const [selectedAirport, setSelectedAirport] = useState<string>(params.get("airport") ?? "ALL");
  const [destination, setDestination] = useState("ALL");
  const [modifier, setModifier] = useState<BatchModifier>("ALL");
  const [search, setSearch] = useState("");
  const [productFilter, setProductFilter] = useState<string>("ALL");
  const actions = usePalletActions();

  const deckRule: DeckRule | undefined =
    modifier === "MAIN_ONLY" ? "MAIN_ONLY" : modifier === "ANY" ? "ANY" : undefined;

  const { data, isLoading, isError } = useListWarehousePalletsQuery({
    current_icao: selectedAirport === "ALL" ? undefined : selectedAirport,
    destination_icao: destination === "ALL" ? undefined : destination,
    product_id: productFilter === "ALL" ? undefined : Number(productFilter),
    deck_rule: deckRule,
    is_q_prime: modifier === "Q_PRIME" ? true : undefined,
    is_dangerous_goods: modifier === "DG" ? true : undefined,
    reserved_by_me: modifier === "RESERVED_BY_ME" ? true : undefined,
    search: search.trim() || undefined,
    page: 1,
    page_size: ALL_PALLETS,
  });

  const pallets = data?.items ?? [];
  const batches = useMemo(() => groupPalletsIntoBatches(pallets), [pallets]);
  const airports = useAirportSummaries(pallets);
  // Airports worth picking: anything in stock or with a ready aircraft, and whichever is picked.
  const choices = airports.filter(
    (a) => a.palletCount > 0 || a.readyFleet.length > 0 || a.icao === selectedAirport,
  );

  return (
    <>
      <Page
        title="Warehouse"
        className="pb-48 sm:pb-32"
        actions={
          <Button type="button" variant="outline" size="sm" onClick={() => navigate("/cargo/map")} className="gap-2">
            <RiEarthLine size={16} aria-hidden="true" />
            Cargo Map
          </Button>
        }
      >
        {actions.error && (
          <p role="alert" className="flex items-center gap-2 text-sm font-semibold text-destructive">
            <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
            {actions.error}
          </p>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Select value={selectedAirport} onValueChange={setSelectedAirport}>
            <SelectTrigger aria-label="From airport">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">From any airport</SelectItem>
              {choices.map((a) => (
                <SelectItem key={a.icao} value={a.icao}>
                  From {a.city} ({a.icao}) &middot; {a.palletCount}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={destination} onValueChange={setDestination}>
            <SelectTrigger aria-label="To airport">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">To anywhere</SelectItem>
              {DESTINATIONS.map((a) => (
                <SelectItem key={a.icao} value={a.icao}>
                  To {a.city} ({a.icao})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ShimmerInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClear={() => setSearch("")}
            placeholder="Search pallet ID or route..."
            aria-label="Search pallets or routes"
          />
          <Select value={productFilter} onValueChange={setProductFilter}>
            <SelectTrigger aria-label="Filter product tier">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All products</SelectItem>
              {PRODUCT_TIER_OPTIONS.map((t) => (
                <SelectItem key={t.id} value={String(t.id)}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Tabs variant="underline" value={modifier} onValueChange={(value) => setModifier(value as BatchModifier)}>
          <TabsList aria-label="Pallet filter" className="w-full justify-start overflow-x-auto [scrollbar-width:none]">
            {MODIFIERS.map(([key, label]) => (
              <TabsTrigger key={key} value={key} className="shrink-0">
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {isError ? (
          <p role="alert" className="py-8 text-center text-sm font-semibold text-foreground">
            Failed to load warehouse pallets. Please retry shortly.
          </p>
        ) : isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full rounded-2xl" />
            ))}
          </div>
        ) : batches.length === 0 ? (
          <p className="py-8 text-center text-sm font-semibold text-muted-foreground">No pallets match.</p>
        ) : (
          <RouteBatches batches={batches} currentPilotId={currentPilotId} actions={actions} />
        )}
      </Page>

      <div className="fixed bottom-0 left-0 right-0 z-30 lg:pl-64">
        <ReservationBar onPickAirport={setSelectedAirport} actions={actions} />
      </div>
    </>
  );
}
