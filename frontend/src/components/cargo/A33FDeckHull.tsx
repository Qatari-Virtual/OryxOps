import { cn } from "@/lib/utils";

/**
 * Airbus A330-200F Main Deck cropped fuselage CAD blueprint (`viewBox="189 524 439 77"`).
 * - Built from the exact closed Airbus A330 ACAP (Dec 2026, p.72) outer hull contour.
 * - Zero nose gap, no dorsal fin spine cutting through tail slots 19–22, no dimension arrows.
 * - Port-side forward Main Cargo Door (FR19, 3.69 m) matches the real A330-200F drawing.
 * - Rendered via CSS mask so it inherits `--cargo-hull-stroke` seamlessly in light & dark modes.
 */
export function A33FMainDeckHull({ className }: { className?: string }) {
  return (
    <div
      data-testid="a33f-main-deck-hull"
      role="img"
      aria-label="Airbus A330-200F Main Deck Hull Blueprint"
      className={cn(
        "pointer-events-none relative block h-full w-full select-none",
        className,
      )}
    >
      <div
        className="h-full w-full"
        style={{
          backgroundColor: "var(--cargo-hull-stroke)",
          WebkitMaskImage: "url('/airframes/A33F-fuselage.svg')",
          maskImage: "url('/airframes/A33F-fuselage.svg')",
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      />
      <svg
        viewBox="189 524 439 77"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="absolute inset-0 h-full w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <g data-testid="a33f-main-cargo-door">
          <text
            x="266.8"
            y="589.5"
            textAnchor="middle"
            fontSize="3.4"
            fontWeight="800"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
            fill="var(--cargo-door-stroke)"
            letterSpacing="0.35"
          >
            MAIN CARGO DOOR
          </text>
        </g>
      </svg>
    </div>
  );
}

/**
 * Top-down Airbus A330-200F Lower Deck (Diagram B) hull (`viewBox="189 524 439 77"`).
 * - Uses the exact same closed Airbus A330-200F outer fuselage contour as `A33FMainDeckHull`
 *   so nose, body, and tail align pixel-for-pixel when toggling decks.
 * - Clean interior: `B` nose marker, Forward hold (`BF`, 4 pallets: L1–L4), center hatched
 *   wingbox divider (unlabeled), Aft hold (`BA`, 4 pallets: L5–L8 with chamfered aft corners),
 *   and starboard lower cargo doors (FWD 2.75 m, AFT 2.78 m, BULK 0.95 m) per ACAP p.105.
 */
export function A33FLowerDeckHull({ className }: { className?: string }) {
  return (
    <div
      data-testid="a33f-lower-deck-hull"
      role="img"
      aria-label="Airbus A330-200F Lower Deck Belly Hold Hull Blueprint"
      className={cn(
        "pointer-events-none relative block h-full w-full select-none",
        className,
      )}
    >
      {/* Shared exact Airbus A330-200F outer fuselage silhouette (masked via CSS for light/dark theme) */}
      <div
        className="h-full w-full"
        style={{
          backgroundColor: "var(--cargo-hull-stroke)",
          WebkitMaskImage: "url('/airframes/A33F-lower-fuselage.svg')",
          maskImage: "url('/airframes/A33F-lower-fuselage.svg')",
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      />
      <svg
        viewBox="189 524 439 77"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="absolute inset-0 h-full w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        {/* Deck B Nose Label */}
        <text
          x="237"
          y="565.8"
          textAnchor="middle"
          fontSize="8.8"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
          fill="var(--cargo-hull-stroke)"
          opacity="0.72"
        >
          B
        </text>

        {/* Forward Lower Hold (BF) bay surround — 4 pallets (L1–L4, 11.82 m) */}
        <rect
          x="264"
          y="544.8"
          width="96"
          height="35.4"
          rx="1.8"
          fill="none"
          stroke="var(--cargo-hull-stroke)"
          strokeWidth="0.55"
          strokeOpacity="0.45"
          strokeDasharray="1.8 1.4"
        />
        <text
          x="312"
          y="579.2"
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

        {/* Center Wingbox Gap (separates BF forward from BA aft beneath wing center box) */}
        <g data-testid="a33f-lower-wingbox-gap">
          <rect
            x="366"
            y="543.8"
            width="58"
            height="37.4"
            rx="1.1"
            fill="var(--cargo-hull-wingbox)"
            stroke="var(--cargo-hull-stroke)"
            strokeWidth="0.6"
            strokeOpacity="0.6"
          />
          <path
            d="M368 580 L389 545 M381 580 L402 545 M394 580 L415 545 M407 580 L423 553 M367 564 L378 545"
            stroke="var(--cargo-hull-stroke)"
            strokeWidth="0.4"
            strokeOpacity="0.25"
          />
        </g>

        {/* Aft Lower Hold (BA) bay surround with chamfered aft corners — 4 pallets (L5–L8, 10.19 m) */}
        <path
          d="M430 545.4 L506 545.4 L514 552.0 L514 573.0 L506 579.6 L430 579.6 Z"
          fill="none"
          stroke="var(--cargo-hull-stroke)"
          strokeWidth="0.55"
          strokeOpacity="0.45"
          strokeDasharray="1.8 1.4"
        />
        <text
          x="470"
          y="578.8"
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

        {/* Forward Lower Deck Cargo Door (Starboard / Top Edge, 2.75 m per ACAP p.105) */}
        <g data-testid="a33f-lower-cargo-door-fwd">
          <rect
            x="332"
            y="539.4"
            width="20.1"
            height="2.8"
            rx="0.5"
            fill="var(--cargo-door-fill)"
            stroke="var(--cargo-door-stroke)"
            strokeWidth="0.7"
          />
        </g>

        {/* Aft Lower Deck Cargo Door (Starboard / Top Edge, 2.78 m per ACAP p.105) */}
        <g data-testid="a33f-lower-cargo-door-aft">
          <rect
            x="480"
            y="540.3"
            width="20.3"
            height="2.8"
            rx="0.5"
            transform="rotate(3.5 490.15 541.7)"
            fill="var(--cargo-door-fill)"
            stroke="var(--cargo-door-stroke)"
            strokeWidth="0.7"
          />
        </g>

        {/* Bulk Cargo Door (Starboard / Top Edge, 0.95 m per ACAP p.105) */}
        <g data-testid="a33f-lower-cargo-door-bulk">
          <rect
            x="507"
            y="541.8"
            width="7.0"
            height="2.5"
            rx="0.4"
            transform="rotate(4.5 510.5 543.05)"
            fill="var(--cargo-door-fill)"
            stroke="var(--cargo-door-stroke)"
            strokeWidth="0.65"
          />
        </g>
      </svg>
    </div>
  );
}
