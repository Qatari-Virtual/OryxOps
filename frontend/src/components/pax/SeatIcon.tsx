import { PAX_SILHOUETTE_URL, SEAT_TYPES, type SeatTypeId } from "@/config/cabinLayouts";
import { cn } from "@/lib/utils";

export type SeatVisualState = "empty" | "occupied" | "unavailable";

export interface SeatIconProps {
  seatType: SeatTypeId;
  state?: SeatVisualState;
  label?: string;
  sizeClass?: string;
  className?: string;
}

/**
 * Theme-aware top-down aircraft seat micro-SVG rendered via CSS mask.
 * - `empty`: muted hairline seat outline
 * - `occupied`: Al-Annabi burgundy filled seat with centered `pax-silhouette.svg`
 * - `unavailable`: faded outline indicating seat beyond current demand
 */
export function SeatIcon({
  seatType,
  state = "empty",
  label,
  sizeClass = "h-5 w-5",
  className,
}: SeatIconProps) {
  const meta = SEAT_TYPES[seatType];

  return (
    <span
      role="img"
      aria-label={label ?? `${meta.label} (${state})`}
      data-seat-type={seatType}
      data-seat-state={state}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-[4px] transition-colors",
        sizeClass,
        state === "occupied" && "bg-primary/90 ring-1 ring-primary",
        state === "empty" && "bg-muted/40 ring-1 ring-border",
        state === "unavailable" && "bg-transparent opacity-35 ring-1 ring-dashed ring-border",
        className,
      )}
    >
      {/* Seat micro-SVG layer */}
      <span
        aria-hidden="true"
        className={cn(
          "block h-full w-full",
          state === "occupied"
            ? "bg-primary-foreground/35"
            : "bg-muted-foreground/80",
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
      {/* Seated passenger silhouette overlaid when occupied */}
      {state === "occupied" && (
        <span
          aria-hidden="true"
          data-testid="pax-silhouette"
          className="absolute inset-0 m-auto block h-[72%] w-[72%] bg-primary-foreground"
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
}
