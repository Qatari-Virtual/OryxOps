import * as React from "react";
import { RiAlertLine, RiCheckLine, RiFileList3Line } from "@remixicon/react";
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
import {
  useGetCargoPirepSuggestionQuery,
  useSubmitCargoManifestPirepMutation,
} from "@/store/api/cargoApi";
import type { CargoPirepSubmitOut } from "@/types/cargo";

interface CargoPirepModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  manifestId: number;
  onSubmitted?: (result: CargoPirepSubmitOut) => void;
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
  const [submitPirep, { isLoading: isSubmitting }] = useSubmitCargoManifestPirepMutation();

  const [flightNum, setFlightNum] = React.useState("");
  const [flightDate, setFlightDate] = React.useState("");
  const [hours, setHours] = React.useState("0");
  const [minutes, setMinutes] = React.useState("0");
  const [fuelUsed, setFuelUsed] = React.useState("0");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!suggestion) return;
    setFlightNum(suggestion.flight_num);
    setFlightDate(suggestion.flight_date);
    if (suggestion.suggested_minutes && suggestion.suggested_minutes > 0) {
      setHours(String(Math.floor(suggestion.suggested_minutes / 60)));
      setMinutes(String(suggestion.suggested_minutes % 60));
    }
    setErrorMsg(null);
  }, [suggestion]);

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
    try {
      const res = await submitPirep({
        manifestId,
        total_minutes: totalMinutes,
        flight_date: flightDate.trim(),
        fuel_used: Number.parseFloat(fuelUsed || "0") || 0,
        flight_num: flightNum.trim().toUpperCase() || undefined,
      }).unwrap();
      onSubmitted?.(res);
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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <RiFileList3Line className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>File Cargo PIREP</span>
          </DialogTitle>
          <DialogDescription>
            Submit your completed leg straight to CrewCenter via OryxGate.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {suggestion && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs">
              <span className="font-mono font-bold text-foreground">
                {suggestion.departure} &rarr; {suggestion.arrival} &middot; {suggestion.aircraft_icao}
              </span>
              <Badge variant={suggestion.source === "ORYXGATE" ? "airborne" : "outline"} className="font-mono text-[10px]">
                {suggestion.source === "ORYXGATE" ? "Auto-filled via OryxGate" : "Manual Entry"}
              </Badge>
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

          <div className="grid grid-cols-3 gap-3">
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
          </div>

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
