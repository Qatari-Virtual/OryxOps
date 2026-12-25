import * as Flags from "country-flag-icons/react/3x2";

/** `compact` is for lists of flights; `default` is the dashboard's route header. */
type Size = "default" | "compact";

function countryName(code: string): string {
  return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
}

/** As tall as the ICAO code and city beside it, rounded towards them; the arrival is mirrored. */
function Flag({ country, arrival, size }: { country: string | null; arrival: boolean; size: Size }) {
  const Svg = country
    ? (Flags as Record<string, Flags.FlagComponent>)[country]
    : undefined;
  if (!country || !Svg) return null;

  const box = size === "compact" ? "h-11 w-11 sm:w-16" : "h-12 w-14 sm:h-16 sm:w-24";
  const corners = arrival
    ? "rounded-l-xl md:rounded-bl-none md:rounded-br-2xl"
    : "rounded-r-xl md:rounded-br-none md:rounded-bl-2xl";
  // In the route header the flag is flush with the card edge.
  // Lists of flights keep that on phones only, where their panel has no padding.
  const flush = size === "compact"
    ? arrival ? "max-sm:-mr-4" : "max-sm:-ml-4"
    : arrival ? "-mr-4 md:-mr-3" : "-ml-4 md:-ml-3";

  return (
    <Svg
      title={countryName(country)}
      className={`block shrink-0 shadow-sm ring-1 ring-foreground/20 ${box} ${corners} ${flush}`}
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
  const cityText = compact ? "text-base leading-tight sm:text-xl sm:leading-none" : `mt-1 leading-tight ${long ? "text-lg sm:text-2xl" : "text-2xl"}`;

  return (
    <div
      className={`flex min-w-0 items-center gap-1.5 sm:gap-3 ${
        arrival ? "flex-row-reverse justify-self-end text-right" : ""
      }`}
    >
      <Flag country={country} arrival={arrival} size={size} />
      <div className={`min-w-0 ${width}`}>
        <p className={`font-bold leading-none tracking-tight text-foreground ${codeText}`}>{code}</p>
        {city && (
          <p className={`font-[family-name:var(--font-artistic)] text-primary ${cityText}`}>{city}</p>
        )}
      </div>
    </div>
  );
}
