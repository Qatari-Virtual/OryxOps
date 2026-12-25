import * as React from "react";
import { RiLockUnlockLine, RiTimerLine } from "@remixicon/react";

import { HoldToConfirmButton } from "@/components/kokonut/hold-to-confirm";
import { useReleaseAirframeMutation } from "@/store/api/fleetApi";

const URGENT_MINUTES = 30;

/** Time left to take off on a 2-leg assignment. */
export function TakeoffTimer({ deadline }: { deadline: string }) {
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const minutesLeft = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 60_000));
  const pad = (value: number) => String(value).padStart(2, "0");

  return (
    <p
      role="timer"
      className={`flex items-center justify-center gap-2 px-1 text-sm font-semibold sm:justify-start ${
        minutesLeft > URGENT_MINUTES ? "text-amber-600 dark:text-amber-400" : "text-destructive"
      }`}
    >
      <RiTimerLine className="size-5 shrink-0" aria-hidden="true" />
      {minutesLeft > 0 ? (
        <span>
          Takeoff required within{" "}
          <span className="font-mono text-base font-bold tabular-nums">
            {`${pad(Math.floor(minutesLeft / 60))}h ${pad(minutesLeft % 60)}m`}
          </span>
        </span>
      ) : (
        <span>Takeoff deadline passed</span>
      )}
    </p>
  );
}

function releaseError(error: unknown): string {
  const detail = (error as { data?: { detail?: unknown } } | undefined)?.data?.detail;
  const message = "Your flights could not be unassigned.";
  return typeof detail === "string" ? `${message} ${detail}` : `${message} Try again shortly.`;
}

export function ReleaseButton({ registration, pilotId }: { registration: string; pilotId: number }) {
  const [release, state] = useReleaseAirframeMutation();

  return (
    <>
      <HoldToConfirmButton
        duration={1500}
        disabled={state.isLoading}
        onConfirm={() => void release({ registration, pilotId })}
        className="order-first md:order-none rounded-none border-0 border-t bg-transparent py-4 text-muted-foreground hover:bg-transparent hover:text-destructive md:rounded-2xl md:border md:bg-card md:px-5"
      >
        <span className="inline-flex items-center gap-2">
          <RiLockUnlockLine className="size-4" aria-hidden="true" />
          {state.isLoading ? "Unassigning..." : "Hold to unassign flights"}
        </span>
      </HoldToConfirmButton>
      {state.isError && (
        <p role="alert" className="order-first text-sm font-medium text-destructive md:order-none md:col-span-2">
          {releaseError(state.error)}
        </p>
      )}
    </>
  );
}
