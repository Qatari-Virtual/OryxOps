import { useMemo, useState } from "react";
import { RiAlertLine } from "@remixicon/react";

import CargoWarehouseMap from "@/components/cargo/warehouse/CargoWarehouseMap";
import ReservationBar from "@/components/cargo/warehouse/ReservationBar";
import RouteBatches from "@/components/cargo/warehouse/RouteBatches";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ALL_PALLETS, useAirportSummaries, usePalletActions } from "@/components/cargo/warehouse/useWarehouse";
import { groupPalletsIntoBatches } from "@/lib/cargoBatches";
import { useListWarehousePalletsQuery } from "@/store/api/cargoApi";
import { useAppSelector } from "@/store/hooks";

/** Product tiers in the order of their ids, which start at 1. */
const PRODUCTS = ["QR General", "QR Fresh", "QR Pharma", "QR Courier", "QR Mail", "QR TechLift", "QR SecureLift", "QR Masterpiece", "QR Live", "QR Aerospace", "QR EnergyLift", "QR Drive"];

export default function CargoMap() {
  const currentPilotId = useAppSelector((state) => state.auth.user?.id);
  const [airport, setAirport] = useState("ALL");
  const [search, setSearch] = useState("");
  const [product, setProduct] = useState("ALL");
  const actions = usePalletActions();
  const open = airport !== "ALL";
  const { currentData: data } = useListWarehousePalletsQuery(
    {
      current_icao: airport,
      search: search.trim() || undefined,
      product_id: product === "ALL" ? undefined : Number(product),
      page: 1,
      page_size: ALL_PALLETS,
    },
    { skip: !open },
  );
  const batches = useMemo(() => groupPalletsIntoBatches(data?.items ?? []), [data]);
  const airports = useAirportSummaries();

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col">
      <div className="relative min-h-0 flex-1">
        <CargoWarehouseMap
          airports={airports}
          selectedAirport={airport}
          batches={open ? batches : []}
          renderBatches={(listed) => <RouteBatches batches={listed} currentPilotId={currentPilotId} actions={actions} />}
          onSelectAirport={setAirport}
          filters={
            <div className="grid grid-cols-2 gap-2">
              <ShimmerInput
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onClear={() => setSearch("")}
                placeholder="Search..."
                aria-label="Search pallets or routes"
              />
              <Select value={product} onValueChange={setProduct}>
                <SelectTrigger aria-label="Filter product tier">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All products</SelectItem>
                  {PRODUCTS.map((name, index) => (
                    <SelectItem key={name} value={String(index + 1)}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          }
        />
        {actions.error && (
          <p role="alert" className="absolute inset-x-4 bottom-4 z-20 mx-auto flex max-w-md items-center gap-2 rounded-xl border border-destructive bg-card px-4 py-3 text-sm font-semibold text-destructive">
            <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
            {actions.error}
          </p>
        )}
      </div>
      <ReservationBar onPickAirport={setAirport} actions={actions} />
    </div>
  );
}
