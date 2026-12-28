import * as React from "react";
import {
  RiFileList3Line,
  RiFlightTakeoffLine,
} from "@remixicon/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type {
  CargoDeckOut,
  CargoDepartRequest,
  CargoManifestDetailOut,
} from "@/types/cargo";
import PaperManifestSheet from "./PaperManifestSheet";

export interface ManifestNotocSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deck: CargoDeckOut;
  manifestDetail?: CargoManifestDetailOut | null;
  captainCallsign?: string;
  isDeparting?: boolean;
  departError?: string | null;
  onDepart?: (payload: CargoDepartRequest) => Promise<void> | void;
}

export default function ManifestNotocSheet({
  open,
  onOpenChange,
  deck,
  manifestDetail,
  isDeparting = false,
  departError = null,
  onDepart,
}: ManifestNotocSheetProps) {
  const manifest = manifestDetail ?? deck.manifest;
  const pallets = deck.loaded_pallets;

  const [destinationIcao, setDestinationIcao] = React.useState(
    manifest?.destination_icao && manifest.destination_icao !== manifest.origin_icao
      ? manifest.destination_icao
      : "",
  );
  const [arrivalPilotId, setArrivalPilotId] = React.useState("");

  React.useEffect(() => {
    if (manifest?.destination_icao && manifest.destination_icao !== manifest.origin_icao) {
      setDestinationIcao(manifest.destination_icao);
    }
  }, [manifest?.destination_icao, manifest?.origin_icao]);

  const handleDepartSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onDepart) return;
    const cleanDest = destinationIcao.trim().toUpperCase();
    if (cleanDest.length !== 4) return;
    const parsedArrival =
      deck.fleet.mode === "LIVE" && arrivalPilotId.trim()
        ? Number(arrivalPilotId.trim())
        : undefined;
    await onDepart({
      destination_icao: cleanDest,
      arrival_pilot_id:
        parsedArrival && Number.isFinite(parsedArrival) ? parsedArrival : undefined,
    });
  };

  const canDepart =
    Boolean(onDepart) &&
    manifest?.status === "LOADING" &&
    pallets.length > 0 &&
    destinationIcao.trim().length === 4;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-3xl"
      >
        <SheetHeader className="oryx-print-hidden border-b border-border bg-brand-dark px-6 py-4 text-white">
          <div className="flex items-center gap-3 pr-6">
            <img
              src="/assets/cargo/QRV_Cargo_Logo_White.webp"
              alt="Qatari Virtual Cargo"
              className="h-9 w-auto shrink-0 object-contain"
            />
            <div>
              <SheetTitle className="text-base font-extrabold tracking-tight text-white">
                Loadsheet &amp; Manifest
              </SheetTitle>
              <SheetDescription className="font-mono text-xs text-white/75">
                {deck.fleet.registration} &middot; {deck.fleet.type_icao} ({deck.fleet.mode})
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 space-y-5 p-4 sm:p-6">
          <PaperManifestSheet
            deck={deck}
            manifestDetail={manifestDetail}
            destinationOverride={destinationIcao.trim() || undefined}
          />

          {/* Optional Confirm Load / Depart Form when triggered from Load Bay */}
          {onDepart && manifest?.status === "LOADING" && (
            <form
              onSubmit={(e) => void handleDepartSubmit(e)}
              className="space-y-3 rounded-xl border border-border bg-muted/20 p-4 print:hidden"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Confirm Load &amp; Depart
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="manifest-dest-icao"
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Destination ICAO
                  </label>
                  <Input
                    id="manifest-dest-icao"
                    mono
                    maxLength={4}
                    placeholder="e.g. OTHH"
                    value={destinationIcao}
                    onChange={(e) =>
                      setDestinationIcao(e.target.value.toUpperCase())
                    }
                  />
                </div>

                {deck.fleet.mode === "LIVE" && (
                  <div className="space-y-1">
                    <label
                      htmlFor="manifest-arrival-pilot"
                      className="block text-xs font-semibold text-muted-foreground"
                    >
                      Arrival Pilot ID (optional)
                    </label>
                    <Input
                      id="manifest-arrival-pilot"
                      mono
                      placeholder="Co-pilot ID for split leg"
                      value={arrivalPilotId}
                      onChange={(e) => setArrivalPilotId(e.target.value)}
                    />
                  </div>
                )}
              </div>

              {departError && (
                <p role="alert" className="text-xs text-destructive">
                  {departError}
                </p>
              )}

              <Button
                type="submit"
                className="w-full gap-2"
                loading={isDeparting}
                disabled={!canDepart}
              >
                <RiFlightTakeoffLine size={16} aria-hidden="true" />
                <span>Confirm Load / Depart</span>
              </Button>
            </form>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
