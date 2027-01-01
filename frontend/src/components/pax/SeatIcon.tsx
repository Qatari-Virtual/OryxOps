import * as React from "react";
import { PAX_SILHOUETTE_URL, SEAT_TYPES, type SeatTypeId } from "@/config/cabinLayouts";
import { cn } from "@/lib/utils";

export type SeatVisualState = "empty" | "occupied" | "unavailable";

export interface SeatIconProps {
  seatType: SeatTypeId;
  state?: SeatVisualState;
  /** Optional short seat letter (e.g. "A") rendered subtly on empty seats when legible. */
  seatLetter?: string;
  /** Marks exit/bulkhead seats with a subtle amber leading-edge bar. */
  extraLegroom?: boolean;
  label?: string;
  sizeClass?: string;
  className?: string;
}

/**
 * Theme-aware top-down aircraft seat micro-SVG (natively nose-UP).
 * - `empty`: clean card background with crisp seat outline and optional seat letter
 * - `occupied`: Al-Annabi burgundy seat shell with crisp white seated pax silhouette
 * - `unavailable`: faded dashed outline indicating seat beyond current demand
 */
export const SeatIcon = React.memo(function SeatIcon({
  seatType,
  state = "empty",
  seatLetter,
  extraLegroom = false,
  label,
  sizeClass = "h-7 w-7",
  className,
}: SeatIconProps) {
  const meta = SEAT_TYPES[seatType];

  return (
    <span
      role="img"
      aria-label={label ?? `${meta.label} (${state})`}
      data-seat-type={seatType}
      data-seat-state={state}
      data-extra-legroom={extraLegroom ? "true" : undefined}
      title={label ?? `${meta.label} (${state})`}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-[5px] transition-colors",
        sizeClass,
        state === "occupied" && "bg-primary text-primary-foreground shadow-xs",
        state === "empty" && "bg-card border border-border/80 text-muted-foreground",
        state === "unavailable" && "bg-transparent border border-dashed border-border opacity-35",
        extraLegroom && state !== "unavailable" && "border-t-2 border-t-amber-500",
        className,
      )}
    >
      {/* Sculpted seat micro-SVG layer */}
      <span
        aria-hidden="true"
        className={cn(
          "block h-[92%] w-[92%]",
          state === "occupied"
            ? "bg-primary-foreground/30"
            : "bg-muted-foreground/75",
        )}
        style={{
          WebkitMaskImage: `url('${meta.svgUrl}')`,
          maskImage: `url('${meta.svgUrl}')`,
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      />

      {/* Seat letter hint on empty seats */}
      {state === "empty" && seatLetter && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center pb-[18%] text-[8.5px] font-bold leading-none text-foreground/70"
        >
          {seatLetter}
        </span>
      )}

      {/* Seated passenger silhouette overlaid on occupied seats */}
      {state === "occupied" && (
        <span
          aria-hidden="true"
          data-testid="pax-silhouette"
          className="pointer-events-none absolute inset-0 m-auto mb-[18%] block h-[64%] w-[64%] bg-primary-foreground"
          style={{
            WebkitMaskImage: `url('${PAX_SILHOUETTE_URL}')`,
            maskImage: `url('${PAX_SILHOUETTE_URL}')`,
            WebkitMaskSize: "contain",
            maskSize: "contain",
            WebkitMaskRepeat: "no-repeat",
            maskRepeat: "no-repeat",
            WebkitMaskPosition: "center",
            maskPosition: "center",
          }}
        />
      )}
    </span>
  );
});
