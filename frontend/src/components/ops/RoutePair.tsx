import { RiArrowLeftRightLine } from "@remixicon/react";

/** Both directions of a route under one name. */
export function RoutePair({ departure, arrival }: { departure: string; arrival: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-bold">
      {departure}
      <RiArrowLeftRightLine size={14} aria-hidden="true" className="text-muted-foreground" />
      <span className="sr-only">and</span>
      {arrival}
    </span>
  );
}

/** How a pair's flights split between its two directions. */
export const routeSplit = (route: { departure: string; arrival: string; flights: number; return_flights: number }) =>
  `${route.flights - route.return_flights} to ${route.arrival}, ${route.return_flights} to ${route.departure}`;
