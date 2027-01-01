import * as Flags from "country-flag-icons/react/3x2";

/** `compact` is for lists of flights; `default` is the dashboard's route header. */
type Size = "default" | "compact";

function countryName(code: string): string {
  return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
}

/** A small flag beside the ICAO code. */
function Flag({ country, size }: { country: string | null; size: Size }) {
  const Svg = country
    ? (Flags as Record<string, Flags.FlagComponent>)[country]
    : undefined;
  if (!country || !Svg) return null;

  // Capitals sit a little below the middle of their line, so the flag is nudged down to match.
  const box = size === "compact"
    ? "h-4 w-6 translate-y-px sm:h-5 sm:w-[30px] sm:translate-y-[1.5px]"
    : "h-5 w-[30px] translate-y-[1.5px] sm:h-6 sm:w-9 sm:translate-y-0.5";

  return (
    <Svg
      title={countryName(country)}
      className={`block shrink-0 rounded-[3px] ring-1 ring-foreground/20 ${box}`}
      preserveAspectRatio="xMidYMid slice"
    />
  );
}

/** Departure reads left to right; the arrival mirrors it. */
export function Airport({
  code,
  city,
  country,
  arrival = false,
  size = "default",
}: {
  code: string;
  city: string | null;
  country: string | null;
  arrival?: boolean;
  size?: Size;
}) {
  const compact = size === "compact";
  // Capped on phones so a long city wraps and leaves room between the airports.
  const width = compact ? "" : "max-w-[6.5rem] sm:max-w-none md:max-w-44";
  const codeText = compact ? "text-lg sm:text-2xl" : "text-2xl sm:text-3xl";
  const long = (city?.length ?? 0) > 10;
  const cityText = compact ? "text-base leading-tight sm:text-lg sm:leading-tight" : `mt-1 leading-tight ${long ? "text-lg sm:text-2xl" : "text-2xl"}`;

  return (
    <div className={`min-w-0 ${width} ${arrival ? "justify-self-end text-right" : ""}`}>
      <div className={`flex items-center gap-1.5 ${arrival ? "flex-row-reverse" : ""}`}>
        <Flag country={country} size={size} />
        <p className={`font-bold leading-none tracking-tight text-foreground ${codeText}`}>{code}</p>
      </div>
      {city && (
        <p className={`font-[family-name:var(--font-artistic)] text-primary ${cityText}`}>{city}</p>
      )}
    </div>
  );
}
