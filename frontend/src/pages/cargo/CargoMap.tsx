import { useMemo, useState } from "react";
import { RiAlertLine } from "@remixicon/react";

import CargoWarehouseMap from "@/components/cargo/warehouse/CargoWarehouseMap";
import ReservationBar from "@/components/cargo/warehouse/ReservationBar";
import RouteBatches from "@/components/cargo/warehouse/RouteBatches";
import { ALL_PALLETS, useAirportSummaries, usePalletActions } from "@/components/cargo/warehouse/useWarehouse";
import { groupPalletsIntoBatches } from "@/lib/cargoBatches";
import { useListWarehousePalletsQuery } from "@/store/api/cargoApi";
import { useAppSelector } from "@/store/hooks";

export default function CargoMap() {
  const currentPilotId = useAppSelector((state) => state.auth.user?.id);
  const [airport, setAirport] = useState("ALL");
  const actions = usePalletActions();
  const open = airport !== "ALL";
  const { currentData: data } = useListWarehousePalletsQuery(
    { current_icao: airport, page: 1, page_size: ALL_PALLETS },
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
