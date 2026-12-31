/** A timed leg's departure; timeless legs have none. */
export function Departure({ at, className = "" }: { at?: string | null; className?: string }) {
  if (!at) return null;
  return (
    <span className={`text-xs font-semibold tabular-nums text-muted-foreground ${className}`}>
      Departs {at.slice(0, 10)} {at.slice(11, 16)} UTC
    </span>
  );
}
