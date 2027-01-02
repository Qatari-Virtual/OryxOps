import * as React from "react";
import { PAX_SILHOUETTE_URL, SEAT_TYPES, type SeatTypeId } from "@/config/cabinLayouts";
import { cn } from "@/lib/utils";

export type SeatVisualState = "empty" | "occupied" | "unavailable";

export interface SeatIconProps {
  seatType: SeatTypeId;
  state?: SeatVisualState;
  /** Orientation of seat & passenger: `"up"` for library swatches, `"left"` for horizontal nose-LEFT cabin maps. */
  facing?: "up" | "left";
  label?: string;
  sizeClass?: string;
  className?: string;
}

/**
 * Theme-aware top-down aircraft seat micro-SVG.
 * - Seats ALWAYS keep their fixed cabin color (`--pax-seat-economy`, `--pax-seat-business`, `--pax-seat-first`),
 *   matching Qatar Airways seat maps — empty seats are colored sculpted seats, never blank wireframe boxes.
 * - `occupied`: keeps the exact same cabin-colored seat underneath and overlays `pax-silhouette.svg`
 *   in one dedicated high-contrast passenger color (`--pax-figure`).
 * - `unavailable`: same sculpted seat silhouette faded gently (`opacity-25`).
 */
export const SeatIcon = React.memo(function SeatIcon({
  seatType,
  state = "empty",
  facing = "up",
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
      data-seat-color={meta.colorVar}
      data-seat-facing={facing}
      title={label ?? `${meta.label} (${state})`}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center transition-opacity",
        sizeClass,
        facing === "left" && "-rotate-90",
        state === "unavailable" && "opacity-25",
        className,
      )}
    >
      {/* Solid cabin-colored sculpted seat SVG layer */}
      <span
        aria-hidden="true"
        className="block h-full w-full"
        style={{
          backgroundColor: meta.colorVar,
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

      {/* Dedicated fixed-color passenger silhouette overlaid when occupied */}
      {state === "occupied" && (
        <span
          aria-hidden="true"
          data-testid="pax-silhouette"
          className="pointer-events-none absolute inset-0 m-auto mb-[16%] block h-[68%] w-[68%]"
          style={{
            backgroundColor: "var(--pax-figure)",
            filter: "drop-shadow(0 0 1px var(--pax-figure-halo)) drop-shadow(0 0 0.6px var(--pax-figure-halo))",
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
