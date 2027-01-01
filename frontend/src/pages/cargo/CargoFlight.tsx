import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { RiArrowLeftLine } from "@remixicon/react";

import { Page } from "@/components/layout/Page";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getCargoAirportMeta } from "@/lib/cargoAirports";
import { useGetCargoDeckQuery, useOpenCargoManifestMutation } from "@/store/api/cargoApi";
import CargoDispatch from "./CargoDispatch";
import CargoFlightCenter from "./CargoFlightCenter";

const STEPS = [
  ["load", "Load & Deliver"],
  ["depart", "Depart"],
  ["fly", "Fly"],
] as const;
type Step = (typeof STEPS)[number][0];

/** `/cargo/dispatch/:fleetId` was the load bay; old links land on the flight page. */
export function CargoDispatchRedirect() {
  const { fleetId } = useParams();
  const { search } = useLocation();
  return <Navigate replace to={`/cargo/flight/${fleetId}${search}`} />;
}

/** One flight from start to finish: load & deliver, depart, fly. */
export default function CargoFlight() {
  const fleetId = Number(useParams().fleetId);
  const valid = Number.isInteger(fleetId) && fleetId > 0;
  const [params, setParams] = useSearchParams();
  const { data: deck } = useGetCargoDeckQuery(fleetId, { skip: !valid });
  const [openManifest, { isLoading: isOpening }] = useOpenCargoManifestMutation();
  const [error, setError] = useState<string | null>(null);

  const manifest = deck?.manifest;
  const airborne =
    deck?.fleet.status === "IN_FLIGHT" || manifest?.status === "IN_FLIGHT" || manifest?.status === "AWAITING_PIREP";
  const due = (deck?.loaded_pallets ?? []).some((p) => p.destination_icao === deck?.fleet.current_icao);
  const reached: Step = airborne ? "fly" : "load";

  // Kept after the flight ends, so that its result stays on screen once the deck lets go of it.
  const [lastManifestId, setLastManifestId] = useState<number | null>(null);
  useEffect(() => {
    if (manifest) setLastManifestId(manifest.id);
  }, [manifest]);
  const manifestId = manifest?.id ?? lastManifestId;

  const rawStep = params.get("step");
  const isLegacyUnloadStep = rawStep === "deliver" || rawStep === "unload";
  const asked = isLegacyUnloadStep
    ? "load"
    : STEPS.find(([key]) => key === rawStep)?.[0];
  // Departing turns the departure view into the flight itself.
  const step: Step = !asked ? reached : asked === "depart" && airborne ? "fly" : asked;
  const bayMode: "load" | "unload" = isLegacyUnloadStep
    ? "unload"
    : rawStep === "load"
      ? "load"
      : due
        ? "unload"
        : "load";

  // Stay on the flight while it is filed and approved, rather than jumping away.
  useEffect(() => {
    if (!asked && reached === "fly") setParams({ step: "fly" }, { replace: true });
  }, [asked, reached, setParams]);

  const open = async () => {
    setError(null);
    try {
      await openManifest(fleetId).unwrap();
    } catch {
      setError("Could not prepare the departure. Claim the aircraft and check the deck first.");
    }
  };

  const fleet = deck?.fleet;
  const city = fleet ? getCargoAirportMeta(fleet.current_icao ?? "")?.city : undefined;

  return (
    <Page
      title={fleet?.registration ?? "Cargo flight"}
      className="max-w-6xl"
      actions={
        <Link to="/cargo" className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
          <RiArrowLeftLine className="size-4" aria-hidden="true" />
          Cargo
        </Link>
      }
    >
      {fleet?.current_icao && (
        <p className="text-base font-bold text-foreground">
          {fleet.current_icao}{" "}
          <span className="font-normal text-primary [font-family:var(--font-artistic)]">{city}</span>
        </p>
      )}

      <Tabs variant="underline" value={step} onValueChange={(value) => setParams({ step: value })}>
        <TabsList aria-label="Flight steps" className="w-full justify-start">
          {STEPS.map(([key, label], index) => (
            <TabsTrigger key={key} value={key} disabled={key === "fly" && !airborne && step !== "fly"}>
              <span className="mr-1.5 tabular-nums opacity-60">{index + 1}</span>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {step === "load" || !valid ? (
        <CargoDispatch
          mode={bayMode}
          onModeChange={(nextMode) =>
            setParams(
              { step: nextMode === "unload" ? "deliver" : "load" },
              { replace: true },
            )
          }
        />
      ) : manifestId ? (
        <CargoFlightCenter manifestId={manifestId} embedded />
      ) : (
        <div className="space-y-3 py-8 text-center">
          <p className="text-sm text-muted-foreground">
            Pick a destination and depart once the deck is loaded. Flying empty is allowed.
          </p>
          <Button type="button" loading={isOpening} onClick={() => void open()}>
            Plan departure
          </Button>
          {error && (
            <p role="alert" className="text-sm font-semibold text-destructive">
              {error}
            </p>
          )}
        </div>
      )}
    </Page>
  );
}
