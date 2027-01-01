import { cn } from "@/lib/utils";

/**
 * Airbus A321neo-ACF Main Cabin cropped fuselage CAD blueprint (`viewBox="176 456 484 71"`).
 * - Built from the exact closed Airbus A321neo ACAP (Jul 2026, p.74) outer hull contour.
 * - Zero nose gap, no dorsal fin spine, rendered via CSS mask for light/dark themes.
 */
export function A21NMainHull({ className }: { className?: string }) {
  return (
    <div
      data-testid="a21n-main-hull"
      role="img"
      aria-label="Airbus A321neo Main Cabin Hull Blueprint"
      className={cn(
        "pointer-events-none relative block h-full w-full select-none",
        className,
      )}
    >
      <div
        className="h-full w-full"
        style={{
          backgroundColor: "var(--cargo-hull-stroke)",
          WebkitMaskImage: "url('/airframes/A21N-fuselage.svg')",
          maskImage: "url('/airframes/A21N-fuselage.svg')",
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      />
    </div>
  );
}

/**
 * Airbus A321neo-ACF Lower Deck belly hold hull (`viewBox="176 456 484 71"`).
 * - Pixel-matched closed fuselage contour to `A21NMainHull`.
 * - Forward Hold (`BF`, 5 ULD slots), hatched center wingbox divider, Aft Hold (`BA`, 5 ULD slots),
 *   and starboard lower cargo doors per ACAP p.106 & p.109.
 */
export function A21NLowerHull({ className }: { className?: string }) {
  return (
    <div
      data-testid="a21n-lower-hull"
      role="img"
      aria-label="Airbus A321neo Lower Deck Belly Hold Blueprint"
      className={cn(
        "pointer-events-none relative block h-full w-full select-none",
        className,
      )}
    >
      <div
        className="h-full w-full"
        style={{
          backgroundColor: "var(--cargo-hull-stroke)",
          WebkitMaskImage: "url('/airframes/A21N-lower-fuselage.svg')",
          maskImage: "url('/airframes/A21N-lower-fuselage.svg')",
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      />
      <svg
        viewBox="176 456 484 71"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="absolute inset-0 h-full w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        {/* Deck B Nose Marker */}
        <text
          x="220"
          y="494.6"
          textAnchor="middle"
          fontSize="8.2"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
          fill="var(--cargo-hull-stroke)"
          opacity="0.7"
        >
          B
        </text>

        {/* Forward Lower Hold (BF — 5 slots) */}
        <rect
          x="252"
          y="473.5"
          width="112"
          height="36"
          rx="1.8"
          fill="none"
          stroke="var(--cargo-hull-stroke)"
          strokeWidth="0.55"
          strokeOpacity="0.45"
          strokeDasharray="1.8 1.4"
        />
        <text
          x="308"
          y="508.2"
          textAnchor="middle"
          fontSize="3.1"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
          fill="var(--cargo-hull-stroke)"
          opacity="0.65"
          letterSpacing="0.5"
        >
          BF
        </text>

        {/* Center Wingbox Gap */}
        <g data-testid="a21n-lower-wingbox-gap">
          <rect
            x="370"
            y="472.5"
            width="48"
            height="38"
            rx="1.1"
            fill="var(--cargo-hull-wingbox)"
            stroke="var(--cargo-hull-stroke)"
            strokeWidth="0.6"
            strokeOpacity="0.6"
          />
          <path
            d="M372 509 L392 474 M384 509 L404 474 M396 509 L416 474 M408 509 L417 492 M371 491 L381 474"
            stroke="var(--cargo-hull-stroke)"
            strokeWidth="0.4"
            strokeOpacity="0.25"
          />
        </g>

        {/* Aft Lower Hold (BA — 5 slots) */}
        <path
          d="M424 473.5 L536 473.5 L544 480.2 L544 502.8 L536 509.5 L424 509.5 Z"
          fill="none"
          stroke="var(--cargo-hull-stroke)"
          strokeWidth="0.55"
          strokeOpacity="0.45"
          strokeDasharray="1.8 1.4"
        />
        <text
          x="483"
          y="508.2"
          textAnchor="middle"
          fontSize="3.1"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
          fill="var(--cargo-hull-stroke)"
          opacity="0.65"
          letterSpacing="0.5"
        >
          BA
        </text>

        {/* Forward Cargo Door (Starboard / Top edge) */}
        <rect
          x="335"
          y="467.8"
          width="19"
          height="2.7"
          rx="0.5"
          fill="var(--cargo-door-fill)"
          stroke="var(--cargo-door-stroke)"
          strokeWidth="0.65"
        />
        {/* Aft Cargo Door (Starboard / Top edge) */}
        <rect
          x="498"
          y="467.8"
          width="19"
          height="2.7"
          rx="0.5"
          fill="var(--cargo-door-fill)"
          stroke="var(--cargo-door-stroke)"
          strokeWidth="0.65"
        />
      </svg>
    </div>
  );
}
