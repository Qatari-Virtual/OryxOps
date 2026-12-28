import { cn } from "@/lib/utils";

/**
 * Boeing 777F Main Deck cropped fuselage CAD blueprint (`viewBox="244 315 352 63"`).
 * - Built from the exact closed Boeing 777-200LR/-300ER/-F ACAP Rev G (p.19) outer hull contour.
 * - Zero nose gap, no extra dorsal fin spine behind slot 27, no lower-deck dashed door clutter.
 * - Rendered via CSS mask so it inherits `--cargo-hull-stroke` seamlessly in light & dark modes.
 */
export function B77FMainDeckHull({ className }: { className?: string }) {
  return (
    <div
      data-testid="b77f-main-deck-hull"
      role="img"
      aria-label="Boeing 777F Main Deck Hull Blueprint"
      className={cn(
        "pointer-events-none relative block h-full w-full select-none",
        className,
      )}
    >
      <div
        className="h-full w-full"
        style={{
          backgroundColor: "var(--cargo-hull-stroke)",
          WebkitMaskImage: "url('/airframes/B77F-fuselage.svg')",
          maskImage: "url('/airframes/B77F-fuselage.svg')",
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      />
      <svg
        viewBox="244 315 352 63"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="absolute inset-0 h-full w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <g data-testid="b77f-main-cargo-door">
          <text
            x="468"
            y="369.5"
            textAnchor="middle"
            fontSize="3.2"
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
 * Top-down Boeing 777F Lower Deck (Diagram B) hull (`viewBox="244 315 352 63"`).
 * - Uses the exact same closed Boeing 777F outer fuselage contour as `B77FMainDeckHull`
 *   so nose, body, and tail align pixel-for-pixel when toggling decks.
 * - Clean interior: `B` nose marker, Forward hold (`BF`, 5 slots: L1–L5), center hatched
 *   wingbox divider (unlabeled), Aft hold (`BA`, 5 slots: L6–L10 with chamfered aft corners),
 *   and 2 starboard lower cargo doors styled with `--cargo-door-*` tokens.
 */
export function B77FLowerDeckHull({ className }: { className?: string }) {
  return (
    <div
      data-testid="b77f-lower-deck-hull"
      role="img"
      aria-label="Boeing 777F Lower Deck Belly Hold Hull Blueprint"
      className={cn(
        "pointer-events-none relative block h-full w-full select-none",
        className,
      )}
    >
      {/* Shared exact Boeing 777F outer fuselage silhouette (masked via CSS for light/dark theme) */}
      <div
        className="h-full w-full"
        style={{
          backgroundColor: "var(--cargo-hull-stroke)",
          WebkitMaskImage: "url('/airframes/B77F-lower-fuselage.svg')",
          maskImage: "url('/airframes/B77F-lower-fuselage.svg')",
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      />
      <svg
        viewBox="244 315 352 63"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="absolute inset-0 h-full w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        {/* Deck B Nose Label */}
        <text
          x="278"
          y="349.5"
          textAnchor="middle"
          fontSize="7.5"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
          fill="var(--cargo-hull-stroke)"
          opacity="0.72"
        >
          B
        </text>

        {/* Forward Lower Hold (BF) bay surround — 5 slots (L1–L5) */}
        <rect
          x="292"
          y="331.5"
          width="88"
          height="30"
          rx="1.6"
          fill="none"
          stroke="var(--cargo-hull-stroke)"
          strokeWidth="0.45"
          strokeOpacity="0.45"
          strokeDasharray="1.6 1.2"
        />
        <text
          x="336"
          y="360.8"
          textAnchor="middle"
          fontSize="2.7"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
          fill="var(--cargo-hull-stroke)"
          opacity="0.65"
          letterSpacing="0.5"
        >
          BF
        </text>

        {/* Center Wingbox Gap (separates BF forward from BA aft) */}
        <g data-testid="b77f-lower-wingbox-gap">
          <rect
            x="386"
            y="330.6"
            width="24"
            height="31.8"
            rx="0.9"
            fill="var(--cargo-hull-wingbox)"
            stroke="var(--cargo-hull-stroke)"
            strokeWidth="0.5"
            strokeOpacity="0.6"
          />
          <path
            d="M388 361 L405 332 M395 361 L409 338 M387 349 L397 332 M402 361 L409 349"
            stroke="var(--cargo-hull-stroke)"
            strokeWidth="0.35"
            strokeOpacity="0.25"
          />
        </g>

        {/* Aft Lower Hold (BA) bay surround with chamfered aft corners — 5 slots (L6–L10) */}
        <path
          d="M416 331.5 L498 331.5 L505 337.5 L505 355.5 L498 361.5 L416 361.5 Z"
          fill="none"
          stroke="var(--cargo-hull-stroke)"
          strokeWidth="0.45"
          strokeOpacity="0.45"
          strokeDasharray="1.6 1.2"
        />
        <text
          x="459"
          y="360.8"
          textAnchor="middle"
          fontSize="2.7"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
          fill="var(--cargo-hull-stroke)"
          opacity="0.65"
          letterSpacing="0.5"
        >
          BA
        </text>

        {/* Forward Lower Deck Cargo Door (Starboard / Top Edge, exact Boeing CAD x=[307.5, 321]) */}
        <g data-testid="b77f-lower-cargo-door-fwd">
          <rect
            x="307.5"
            y="327.0"
            width="13.5"
            height="2.4"
            rx="0.4"
            fill="var(--cargo-door-fill)"
            stroke="var(--cargo-door-stroke)"
            strokeWidth="0.65"
          />
        </g>

        {/* Aft Lower Deck Cargo Door (Starboard / Top Edge, exact Boeing CAD x=[462.5, 476]) */}
        <g data-testid="b77f-lower-cargo-door-aft">
          <rect
            x="462.5"
            y="327.0"
            width="13.5"
            height="2.4"
            rx="0.4"
            fill="var(--cargo-door-fill)"
            stroke="var(--cargo-door-stroke)"
            strokeWidth="0.65"
          />
        </g>
      </svg>
    </div>
  );
}
