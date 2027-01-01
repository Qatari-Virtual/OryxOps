import * as React from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";

import { CompletedFlight } from "@/components/ops/CompletedFlight";
import { cn } from "@/lib/utils";
import type { PirepFlight } from "@/store/api/fleetApi";

export interface AircraftFlights {
  registration: string;
  flights: PirepFlight[];
}

/** One group per aircraft, in the order the flights arrive: those still to file first. */
export function byAircraft(flights: PirepFlight[]): AircraftFlights[] {
  const groups = new Map<string, PirepFlight[]>();
  for (const flight of flights) groups.set(flight.registration, [...(groups.get(flight.registration) ?? []), flight]);
  return [...groups].map(([registration, list]) => ({ registration, flights: list }));
}

// Seconds. The aircraft has left before the space it took closes.
const FLIGHT = 0.7;
const CLOSE = 0.35;

const FADE: Variants = { gone: { opacity: 0, transition: { duration: 0.45 } } };
const FLY_OUT: Variants = { gone: { x: "-160%", opacity: 0, transition: { duration: FLIGHT, ease: "easeIn" } } };

/** Opens and closes by height, so that what is below slides instead of jumping. */
export function Slide({ children, after = 0 }: { children: React.ReactNode; after?: number }) {
  const still = useReducedMotion();
  const transition = still ? { duration: 0 } : { duration: CLOSE };
  return (
    <motion.div
      initial="hidden"
      animate="shown"
      exit="gone"
      variants={{
        hidden: { height: 0, opacity: 0, overflow: "hidden" },
        shown: { height: "auto", opacity: 1, transition, transitionEnd: { overflow: "visible" } },
        // With a wait, its contents leave by themselves first.
        gone: {
          height: 0,
          opacity: after ? 1 : 0,
          overflow: "hidden",
          transition: still ? { duration: 0 } : { duration: CLOSE, delay: after },
        },
      }}
    >
      {children}
    </motion.div>
  );
}

/** The flights of one aircraft, each closing up when it is hidden. */
export function CompletedRows({
  flights,
  onHide,
  className,
  rowClassName,
}: {
  flights: PirepFlight[];
  onHide: (flight: PirepFlight) => void;
  /** Of the space around a row. */
  className?: string;
  rowClassName?: string;
}) {
  return (
    <AnimatePresence initial={false}>
      {flights.map((flight) => (
        <Slide key={flight.flightId}>
          <div className={className}>
            <CompletedFlight flight={flight} onHide={onHide} className={rowClassName} />
          </div>
        </Slide>
      ))}
    </AnimatePresence>
  );
}

/**
 * An aircraft the pilot no longer has booked, with what they flew on it. Put it in
 * `<AnimatePresence>`: once it has nothing left, it flies out to the left.
 */
export function CompletedAircraft({
  registration,
  photo,
  compact = false,
  className,
  children,
}: {
  registration: string;
  photo?: string;
  /** For the tracker's narrow panel. */
  compact?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Slide after={FLIGHT}>
      <section aria-label={`Completed flights, ${registration}`} className={cn("overflow-x-clip", className)}>
        <div className={cn("flex justify-between gap-2 px-1", compact ? "items-center px-3 pt-3" : "flex-col sm:flex-row sm:items-end")}>
          <motion.h2
            variants={FADE}
            className={cn(
              "shrink-0 whitespace-nowrap font-black leading-none tracking-tight text-foreground",
              compact ? "text-xl" : "text-center text-[23.5vw] sm:text-left sm:text-5xl sm:tracking-wider lg:text-7xl",
            )}
          >
            {registration}
          </motion.h2>
          {photo && (
            <motion.div variants={FLY_OUT} className={compact ? "w-24" : "w-full min-w-0 max-w-md -mt-[14vw] sm:mt-0"}>
              <img src={photo} alt={`${registration} aircraft`} className="w-full drop-shadow-lg" />
            </motion.div>
          )}
        </div>
        <motion.div variants={FADE}>{children}</motion.div>
      </section>
    </Slide>
  );
}
