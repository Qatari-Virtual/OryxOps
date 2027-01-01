import { useMemo, useState } from "react";

import {
  CARGO_AIRPORT_LIST,
  getCargoAirportMeta,
  registerCargoAirportMeta,
} from "@/lib/cargoAirports";
import {
  useGetCargoAirportsMetaQuery,
  useListCargoFleetQuery,
  useListWarehousePalletsQuery,
  useReservePalletMutation,
  useUnreservePalletMutation,
} from "@/store/api/cargoApi";
import type { AirportTier, CargoFleetOut, CargoPalletOut } from "@/types/cargo";

/** The Warehouse list and the Cargo Map share the reservation rules below. */

export const MAX_RESERVATIONS = 60;
/** The warehouse is shown whole, so this is the endpoint's ceiling rather than a page. */
export const ALL_PALLETS = 10_000;

export interface AirportSummary {
  icao: string;
  city: string;
  tier: AirportTier;
  palletCount: number;
  readyFleet: CargoFleetOut[];
  lat: number;
  lon: number;
}

/** The pilot's own reserved pallets. */
export function useMyReservations() {
  const { data } = useListWarehousePalletsQuery({
    reserved_by_me: true,
    status: "RESERVED",
    page: 1,
    page_size: ALL_PALLETS,
  });
  const pallets = data?.items ?? [];
  const count = data?.total ?? pallets.length;
  return { pallets, count, remaining: Math.max(0, MAX_RESERVATIONS - count) };
}

export function usePalletActions() {
  const [error, setError] = useState<string | null>(null);
  const [busyPalletIds, setBusyPalletIds] = useState<Set<string>>(new Set());
  const [reservePallet] = useReservePalletMutation();
  const [unreservePallet] = useUnreservePalletMutation();

  const setBusy = (ids: string[], busy: boolean) =>
    setBusyPalletIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (busy) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const run = async (ids: string[], failure: string, action: () => Promise<void>) => {
    if (ids.length === 0) return;
    setError(null);
    setBusy(ids, true);
    try {
      await action();
    } catch {
      setError(failure);
    } finally {
      setBusy(ids, false);
    }
  };

  return {
    error,
    setError,
    busyPalletIds,
    reserve: (id: string) =>
      run([id], `Could not reserve pallet ${id}. Check the 60-pallet limit.`, async () => {
        await reservePallet(id).unwrap();
      }),
    unreserve: (id: string) =>
      run([id], `Could not unreserve pallet ${id}.`, async () => {
        await unreservePallet(id).unwrap();
      }),
    reserveAll: (ids: string[]) =>
      run(ids, "Batch reservation stopped before all pallets could be reserved.", async () => {
        for (const id of ids) await reservePallet(id).unwrap();
      }),
  };
}

/** Every known airport with its pallets and ready aircraft, the busiest first. */
export function useAirportSummaries(fallback: CargoPalletOut[] = []): AirportSummary[] {
  // No location filter, so the counts hold while one airport is picked.
  const { data } = useListWarehousePalletsQuery({ page: 1, page_size: ALL_PALLETS });
  const { data: fleet = [] } = useListCargoFleetQuery();
  const { data: liveAirports = [] } = useGetCargoAirportsMetaQuery();
  const baseline = data?.items ?? fallback;

  return useMemo(() => {
    if (liveAirports.length > 0) {
      registerCargoAirportMeta(liveAirports);
    }
    const counts = new Map<string, number>();
    for (const p of baseline) {
      const loc = p.current_icao ?? p.origin_icao;
      counts.set(loc, (counts.get(loc) ?? 0) + 1);
    }

    const baseList = liveAirports.length > 0 ? liveAirports : CARGO_AIRPORT_LIST;
    const icaos = new Set([...baseList.map((a) => a.icao), ...counts.keys()]);
    const summaries: AirportSummary[] = [];
    for (const icao of icaos) {
      const meta = getCargoAirportMeta(icao);
      if (!meta) continue;
      summaries.push({
        icao,
        city: meta.city ?? icao,
        tier: meta.tier ?? "SPOKE",
        palletCount: counts.get(icao) ?? 0,
        readyFleet: fleet.filter((f) => f.status === "READY" && f.current_icao === icao),
        lat: meta.lat,
        lon: meta.lon,
      });
    }
    return summaries.sort(
      (a, b) =>
        b.palletCount - a.palletCount ||
        b.readyFleet.length - a.readyFleet.length ||
        a.icao.localeCompare(b.icao),
    );
  }, [baseline, fleet, liveAirports]);
}
