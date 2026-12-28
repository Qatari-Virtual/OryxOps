import * as React from "react";
import { RiAlertLine, RiCheckLine, RiFileList3Line, RiLockLine, RiPlaneLine } from "@remixicon/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  useGetCargoManifestLandingCheckQuery,
  useGetCargoPirepSuggestionQuery,
  useSubmitCargoManifestPirepMutation,
} from "@/store/api/cargoApi";
import type { CargoPirepSubmitOut, CargoRecentFlightOption } from "@/types/cargo";

interface CargoPirepModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  manifestId: number;
  onSubmitted?: (result: CargoPirepSubmitOut, landingFpm: number | null) => void;
}

function fmtMins(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function CargoPirepModal({
  open,
  onOpenChange,
  manifestId,
  onSubmitted,
}: CargoPirepModalProps) {
  const { data: suggestion, isFetching } = useGetCargoPirepSuggestionQuery(manifestId, {
    skip: !open || manifestId <= 0,
  });
  const { data: landingCheck } = useGetCargoManifestLandingCheckQuery(manifestId, {
    skip: !open || manifestId <= 0,
  });
  const [submitPirep, { isLoading: isSubmitting }] = useSubmitCargoManifestPirepMutation();

  const [selectedFlightId, setSelectedFlightId] = React.useState<string | null>(null);
  const [flightNum, setFlightNum] = React.useState("");
  const [flightDate, setFlightDate] = React.useState("");
  const [hours, setHours] = React.useState("0");
  const [minutes, setMinutes] = React.useState("0");
  const [fuelUsed, setFuelUsed] = React.useState("0");
  const [landingFpm, setLandingFpm] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const recentFlights = suggestion?.recent_flights ?? [];
  const selectedFlight = React.useMemo(
    () => recentFlights.find((f) => f.flight_id === selectedFlightId) ?? null,
    [recentFlights, selectedFlightId],
  );
  const hasRouteMismatch = Boolean(selectedFlight && !selectedFlight.matches_route);
  const isRouteMatch = selectedFlight
    ? Boolean(selectedFlight.matches_route)
    : suggestion?.source === "IF_V3" || suggestion?.source === "ORYXGATE";
  const isLandingRateFromApi =
    isRouteMatch && typeof landingCheck?.landing_fpm === "number";

  React.useEffect(() => {
    if (isLandingRateFromApi && landingCheck?.landing_fpm != null) {
      setLandingFpm(String(Math.round(Math.abs(landingCheck.landing_fpm))));
    }
  }, [isLandingRateFromApi, landingCheck?.landing_fpm]);

  const applyFlightOption = React.useCallback((fl: CargoRecentFlightOption) => {
    setSelectedFlightId(fl.flight_id);
    if (fl.flight_date) setFlightDate(fl.flight_date);
    if (fl.duration_minutes && fl.duration_minutes > 0) {
      setHours(String(Math.floor(fl.duration_minutes / 60)));
      setMinutes(String(fl.duration_minutes % 60));
    }
    if (typeof fl.fuel_used_kg === "number" && fl.fuel_used_kg >= 0) {
      setFuelUsed(String(Math.round(fl.fuel_used_kg)));
    }
    setErrorMsg(null);
  }, []);

  React.useEffect(() => {
    if (!suggestion) return;
    setFlightNum(suggestion.flight_num);
    setFlightDate(suggestion.flight_date);
    setSelectedFlightId(null);

    if (suggestion.suggested_minutes && suggestion.suggested_minutes > 0) {
      setHours(String(Math.floor(suggestion.suggested_minutes / 60)));
      setMinutes(String(suggestion.suggested_minutes % 60));
    }
    if (typeof suggestion.suggested_fuel_kg === "number" && suggestion.suggested_fuel_kg >= 0) {
      setFuelUsed(String(Math.round(suggestion.suggested_fuel_kg)));
    }

    const exact = suggestion.recent_flights?.find((f) => f.matches_route);
    if (exact) {
      setSelectedFlightId(exact.flight_id);
    }
    setErrorMsg(null);
  }, [suggestion]);

  const isAutoDetected = isRouteMatch;

  const totalMinutes =
    (Number.parseInt(hours || "0", 10) || 0) * 60 +
    (Number.parseInt(minutes || "0", 10) || 0);
  const p1Mins = suggestion?.dual_pilot ? Math.ceil(totalMinutes / 2) : totalMinutes;
  const p2Mins = suggestion?.dual_pilot ? totalMinutes - p1Mins : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (totalMinutes <= 0) {
      setErrorMsg("Flight duration must be greater than 00:00.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(flightDate.trim())) {
      setErrorMsg("Date must use YYYY-MM-DD format.");
      return;
    }
    const parsedFpm =
      landingFpm.trim() !== ""
        ? Math.round(Math.abs(Number.parseFloat(landingFpm)))
        : null;
    try {
      const res = await submitPirep({
        manifestId,
        total_minutes: totalMinutes,
        flight_date: flightDate.trim(),
        fuel_used: Number.parseFloat(fuelUsed || "0") || 0,
        flight_num: flightNum.trim().toUpperCase() || undefined,
        landing_fpm:
          parsedFpm !== null && Number.isFinite(parsedFpm) ? -Math.abs(parsedFpm) : null,
      }).unwrap();
      onSubmitted?.(res, Number.isFinite(parsedFpm) ? parsedFpm : null);
      onOpenChange(false);
    } catch (err) {
      const detail =
        typeof err === "object" && err !== null && "data" in err
          ? (err as { data?: { detail?: string } }).data?.detail
          : null;
      setErrorMsg(detail || "Could not submit PIREP to CrewCenter.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <RiFileList3Line className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>File Cargo PIREP</span>
          </DialogTitle>
          <DialogDescription>
            Select your completed flight below (auto-filled like ACARS) or edit before submitting.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {suggestion && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs">
              <span className="font-mono font-bold text-foreground">
                {suggestion.departure} &rarr; {suggestion.arrival} &middot; {suggestion.aircraft_icao}
              </span>
              <Badge variant={isAutoDetected ? "airborne" : "outline"} className="font-mono text-[10px]">
                {isFetching
                  ? "Checking Flights..."
                  : isAutoDetected
                    ? "Flight Auto-Detected"
                    : "Manual Entry"}
              </Badge>
            </div>
          )}

          {/* ACARS-Style Recent Infinite Flight Picker (mirrors Oryxie) */}
          {recentFlights.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Recent Completed Flights
              </p>
              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
                {recentFlights.map((fl) => {
                  const isSelected = selectedFlightId === fl.flight_id;
                  return (
                    <button
                      key={fl.flight_id}
                      type="button"
                      onClick={() => applyFlightOption(fl)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                        isSelected
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border bg-card text-foreground hover:bg-muted/50",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <RiPlaneLine
                          className={cn(
                            "h-3.5 w-3.5 shrink-0",
                            isSelected ? "text-primary" : "text-muted-foreground",
                          )}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-mono font-bold">
                            <span>
                              {fl.origin_icao ?? "—"} &rarr; {fl.destination_icao ?? "—"}
                            </span>
                            {fl.matches_route ? (
                              <Badge variant="airborne" className="px-1.5 py-0 text-[9px]">
                                MATCH
                              </Badge>
                            ) : (
                              <Badge variant="stopped" className="px-1.5 py-0 text-[9px]">
                                MISMATCH
                              </Badge>
                            )}
                          </div>
                          <div className="truncate font-mono text-[10px] text-muted-foreground">
                            {fl.flight_date ?? "—"}
                            {fl.callsign ? ` · ${fl.callsign}` : ""}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right font-mono text-[11px]">
                        <div className="font-bold text-foreground">
                          {fl.duration_minutes ? fmtMins(fl.duration_minutes) : "—"}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {typeof fl.fuel_used_kg === "number"
                            ? `${Math.round(fl.fuel_used_kg).toLocaleString("en-US")} kg`
                            : "—"}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {hasRouteMismatch && selectedFlight && suggestion && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
            >
              <RiAlertLine className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Selected flight ({selectedFlight.origin_icao ?? "—"} &rarr;{" "}
                {selectedFlight.destination_icao ?? "—"}) does not match required route (
                {suggestion.departure} &rarr; {suggestion.arrival}). Landing rate stays manual.
              </span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <RiAlertLine className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="pirep-flight-num" className="block text-xs font-semibold text-muted-foreground">
                Flight Number
              </label>
              <Input
                id="pirep-flight-num"
                mono
                value={flightNum}
                onChange={(e) => setFlightNum(e.target.value.toUpperCase())}
                placeholder="QTR8012"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="pirep-date" className="block text-xs font-semibold text-muted-foreground">
                Date (UTC)
              </label>
              <Input
                id="pirep-date"
                mono
                value={flightDate}
                onChange={(e) => setFlightDate(e.target.value)}
                placeholder="YYYY-MM-DD"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="space-y-1">
              <label htmlFor="pirep-hours" className="block text-xs font-semibold text-muted-foreground">
                Hours
              </label>
              <Input
                id="pirep-hours"
                mono
                type="number"
                min={0}
                max={23}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="pirep-minutes" className="block text-xs font-semibold text-muted-foreground">
                Minutes
              </label>
              <Input
                id="pirep-minutes"
                mono
                type="number"
                min={0}
                max={59}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="pirep-fuel" className="block text-xs font-semibold text-muted-foreground">
                Fuel (kg)
              </label>
              <Input
                id="pirep-fuel"
                mono
                type="number"
                min={0}
                value={fuelUsed}
                onChange={(e) => setFuelUsed(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="pirep-landing-fpm"
                className="flex items-center justify-between gap-1 text-xs font-semibold text-muted-foreground"
              >
                <span>Landing (fpm)</span>
                {isLandingRateFromApi && (
                  <span
                    className="inline-flex items-center gap-0.5 rounded bg-muted px-1 py-0.5 font-mono text-[9px] font-bold text-foreground"
                    title="Auto-filled from telemetry and locked"
                  >
                    <RiLockLine className="h-2.5 w-2.5" aria-hidden="true" />
                    API
                  </span>
                )}
              </label>
              <Input
                id="pirep-landing-fpm"
                data-testid="pirep-landing-fpm-input"
                mono
                type="number"
                min={0}
                max={2000}
                placeholder="e.g. 180"
                value={landingFpm}
                readOnly={isLandingRateFromApi}
                disabled={isLandingRateFromApi}
                onChange={(e) => {
                  if (!isLandingRateFromApi) setLandingFpm(e.target.value);
                }}
                className={cn(isLandingRateFromApi && "cursor-not-allowed opacity-80")}
              />
            </div>
          </div>

          <p className="font-mono text-[10.5px] text-muted-foreground">
            Max allowed landing rate:{" "}
            <span className="font-bold text-foreground">
              -{Math.abs(landingCheck?.governing_max_fpm ?? 500)} fpm
            </span>
          </p>

          {suggestion?.dual_pilot && totalMinutes > 0 && (
            <div className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-[11px] text-muted-foreground">
              <span className="font-semibold text-foreground">Dual-pilot 50/50 split (LIVE): </span>
              <span className="font-mono">
                Captain #{suggestion.departure_pilot_id} = {fmtMins(p1Mins)} &middot; FO #{suggestion.arrival_pilot_id} = {fmtMins(p2Mins)}
              </span>
            </div>
          )}

          <DialogFooter className="pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              loading={isSubmitting}
              disabled={isFetching || totalMinutes <= 0}
              className="gap-1.5"
            >
              <RiCheckLine className="h-4 w-4" aria-hidden="true" />
              <span>Submit PIREP</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
