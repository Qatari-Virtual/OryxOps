import * as React from "react";
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiArrowUpSLine,
  RiBox3Line,
  RiCloseLine,
  RiTimeLine,
} from "@remixicon/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill, type FlightStatus } from "@/components/ui/status-pill";
import { TimelineItem, VerticalTimeline } from "@/components/ui/timeline";
import { getCargoAssetUrl, useGetPalletEventsQuery } from "@/store/api/cargoApi";
import type { CargoPalletEventOut, CargoPalletOut } from "@/types/cargo";

export interface PalletInspectorProps {
  pallet: CargoPalletOut | null;
  defaultTimelineOpen?: boolean;
  onClose?: () => void;
  footer?: React.ReactNode;
}

function palletStatusPill(pallet: CargoPalletOut): {
  status: FlightStatus;
  label: string;
} {
  switch (pallet.status) {
    case "OPEN":
      return { status: "parked", label: "OPEN" };
    case "RESERVED":
      return { status: "tod", label: "RESERVED" };
    case "IN_PLANE":
      return { status: "radar", label: "IN PLANE" };
    case "DELIVERED":
      return { status: "airborne", label: "DELIVERED" };
    case "EXPIRED":
      return { status: "stopped", label: "EXPIRED" };
  }
}

function formatExpiry(iso: string | null): string {
  if (!iso) return "Never expires";
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return "Expired";
  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  return days > 0 ? `${days}d ${hours}h remaining` : `${hours}h remaining`;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 16).replace("T", " ")}Z`;
}

function eventStatus(
  event: CargoPalletEventOut,
  isLast: boolean,
): "completed" | "active" | "pending" | "error" {
  if (event.event_type === "EXPIRED") return "error";
  if (event.event_type === "DELIVERED") return "completed";
  return isLast ? "active" : "completed";
}

function formatEventTitle(eventType: string): string {
  return eventType
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatEventDescription(event: CargoPalletEventOut): string {
  const parts: string[] = [];
  if (event.from_location && event.to_location && event.from_location !== event.to_location) {
    parts.push(`${event.from_location} -> ${event.to_location}`);
  } else if (event.to_location) {
    parts.push(event.to_location);
  }
  if (event.note) parts.push(event.note);
  return parts.join(" · ");
}

export default function PalletInspector({
  pallet,
  defaultTimelineOpen = false,
  onClose,
  footer,
}: PalletInspectorProps) {
  const [imgError, setImgError] = React.useState(false);
  const [timelineOpen, setTimelineOpen] = React.useState(defaultTimelineOpen);

  React.useEffect(() => {
    setImgError(false);
  }, [pallet?.pallet_id, pallet?.image_id]);

  const {
    data: events = [],
    isLoading: eventsLoading,
    isError: eventsError,
  } = useGetPalletEventsQuery(pallet?.pallet_id ?? "", {
    skip: !pallet || !timelineOpen,
  });

  if (!pallet) {
    return (
      <Card className="flex h-full min-h-[320px] flex-col">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
          <CardTitle className="text-base font-bold">Pallet Inspector</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
          <RiBox3Line
            size={36}
            className="text-muted-foreground/70"
            aria-hidden="true"
          />
          <p className="text-sm font-semibold text-foreground">No pallet selected</p>
          <p className="max-w-[220px] text-xs text-muted-foreground">
            Select a pallet from the warehouse bays or an aircraft deck slot to inspect its details and history.
          </p>
        </CardContent>
      </Card>
    );
  }

  const pill = palletStatusPill(pallet);
  const handlingParts: string[] = [];
  if (pallet.notoc_code) handlingParts.push(pallet.notoc_code);
  if (pallet.is_dangerous_goods) handlingParts.push("Dangerous Goods (CAO)");
  if (pallet.is_q_prime) handlingParts.push("Q-Prime (VIC)");

  return (
    <Card className="flex shrink-0 flex-col overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base font-bold">Pallet Details</CardTitle>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pallet inspector"
            className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RiCloseLine size={16} aria-hidden="true" />
          </button>
        )}
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-4">
        <div className="flex h-48 w-full items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/25 p-2">
          {!imgError ? (
            <img
              src={getCargoAssetUrl(pallet.image_id)}
              alt={pallet.display_name}
              className="h-full w-full object-contain drop-shadow-sm"
              onError={() => setImgError(true)}
            />
          ) : (
            <div
              data-testid="pallet-image-fallback"
              className="flex flex-col items-center gap-1.5 text-muted-foreground"
            >
              <RiBox3Line size={40} aria-hidden="true" />
              <span className="font-mono text-[11px]">{pallet.image_id}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-sm font-extrabold text-foreground">
            {pallet.pallet_id}
          </span>
          <StatusPill status={pill.status} label={pill.label} />
        </div>

        <dl className="space-y-2 text-xs">
          <div className="flex items-start justify-between gap-3">
            <dt className="text-muted-foreground">Product</dt>
            <dd className="text-right font-semibold text-foreground">
              {pallet.tier_name} &middot; {pallet.display_name}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Deck Rule</dt>
            <dd>
              <Badge
                variant={pallet.effective_deck_rule === "MAIN_ONLY" ? "tod" : "outline"}
                className="font-mono text-[10px]"
              >
                {pallet.effective_deck_rule}
              </Badge>
            </dd>
          </div>

          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Weight</dt>
            <dd className="font-mono font-semibold text-foreground tabular-nums">
              {pallet.weight_kg.toLocaleString()} kg
            </dd>
          </div>

          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Footprint</dt>
            <dd className="font-mono font-semibold text-foreground tabular-nums">
              {pallet.slots_required} {pallet.slots_required === 1 ? "slot" : "slots"}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Route</dt>
            <dd className="inline-flex items-center gap-1 font-mono font-semibold text-foreground">
              <span>{pallet.origin_icao}</span>
              <RiArrowRightLine size={12} aria-hidden="true" />
              <span>{pallet.destination_icao}</span>
            </dd>
          </div>

          {pallet.current_slot_code && (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Assigned Slot</dt>
              <dd className="font-mono font-semibold text-primary">
                {pallet.current_slot_code}
              </dd>
            </div>
          )}

          {handlingParts.length > 0 && (
            <div className="flex items-start justify-between gap-3">
              <dt className="text-muted-foreground">Handling</dt>
              <dd className="text-right font-mono text-[11px] font-semibold text-foreground">
                {handlingParts.join(" · ")}
              </dd>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <dt className="inline-flex items-center gap-1 text-muted-foreground">
              <RiTimeLine size={12} aria-hidden="true" />
              <span>Expiry</span>
            </dt>
            <dd className="font-mono text-foreground">{formatExpiry(pallet.expires_at)}</dd>
          </div>
        </dl>

        <div className="mt-auto border-t border-border pt-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full justify-between px-2"
            aria-expanded={timelineOpen}
            onClick={() => setTimelineOpen((open) => !open)}
          >
            <span className="text-xs font-semibold">Event Timeline</span>
            {timelineOpen ? (
              <RiArrowUpSLine size={16} aria-hidden="true" />
            ) : (
              <RiArrowDownSLine size={16} aria-hidden="true" />
            )}
          </Button>

          {timelineOpen && (
            <div className="mt-3 max-h-64 overflow-y-auto pr-1">
              {eventsLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-14 w-full rounded-xl" />
                  <Skeleton className="h-14 w-full rounded-xl" />
                </div>
              ) : eventsError ? (
                <p className="py-2 text-xs text-destructive">
                  Could not load tracking events for this pallet.
                </p>
              ) : events.length === 0 ? (
                <p className="py-2 text-xs text-muted-foreground">
                  No tracking events recorded yet.
                </p>
              ) : (
                <VerticalTimeline className="space-y-3">
                  {events.map((event, idx) => (
                    <TimelineItem
                      key={event.id}
                      title={formatEventTitle(event.event_type)}
                      description={formatEventDescription(event) || undefined}
                      timestamp={formatTimestamp(event.created_at)}
                      status={eventStatus(event, idx === events.length - 1)}
                      className="p-3"
                    />
                  ))}
                </VerticalTimeline>
              )}
            </div>
          )}
        </div>

        {footer && (
          <div className="border-t border-border pt-3">{footer}</div>
        )}
      </CardContent>
    </Card>
  );
}
