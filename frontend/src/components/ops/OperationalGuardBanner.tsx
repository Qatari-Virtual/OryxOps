import * as React from "react";
import {
  RiAlertLine,
  RiTimerLine,
  RiDiscordLine,
  RiLockUnlockLine,
  RiCheckLine,
} from "@remixicon/react";

import { HoldToConfirmButton } from "@/components/kokonut/hold-to-confirm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { GuardAlertType } from "@/types/ops";

export interface OperationalGuardBannerProps {
  alertType?: Exclude<GuardAlertType, "idle_parked">;
  aircraftRegistration?: string;
  pilotCallsign?: string | null;
  /** Pass null when the duration is not known. */
  stoppedMinutes?: number | null;
  /** Pass null when nothing happens by itself; then there is no countdown. */
  escalationSecondsRemaining?: number | null;
  /** While above zero the reminder button is disabled and counts down. */
  reminderCooldownSeconds?: number;
  /**
   * The reminder button is only shown when this is set. Return a promise to wait
   * for the server; reject with an Error to show its message.
   */
  onSendReminder?: () => void | Promise<unknown>;
  /** The force-release button is only shown when this is set. Same promise rules. */
  onForceRelease?: () => void | Promise<unknown>;
  className?: string;
}

export function formatEscalationCountdown(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  return (hours > 0 ? [hours, minutes, seconds] : [minutes, seconds])
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

/** Seconds left, ticking locally and following `seconds` when it changes. */
function useCountdown(seconds: number, paused = false): number {
  const start = Math.max(0, Math.floor(seconds));
  const [left, setLeft] = React.useState(start);
  const ticking = left > 0 && !paused;

  React.useEffect(() => setLeft(start), [start]);

  React.useEffect(() => {
    if (!ticking) return;
    const interval = window.setInterval(() => {
      setLeft((current) => Math.max(0, current - 1));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [ticking]);

  return left;
}

export function OperationalGuardBanner({
  alertType = "stopped_at_tod",
  aircraftRegistration = "A7-BAB",
  pilotCallsign,
  stoppedMinutes = 18,
  escalationSecondsRemaining = 12 * 60,
  reminderCooldownSeconds = 0,
  onSendReminder,
  onForceRelease,
  className,
}: OperationalGuardBannerProps) {
  const isTakeoffAlert = alertType === "takeoff_deadline_expired";
  const [feedback, setFeedback] = React.useState("");
  const [error, setError] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [released, setReleased] = React.useState(false);
  const secondsRemaining = useCountdown(escalationSecondsRemaining ?? 0, released);
  const hasTimer = escalationSecondsRemaining !== null;
  const expired = hasTimer && secondsRemaining === 0;
  const cooldown = useCountdown(reminderCooldownSeconds);

  const run = (handler: (() => void | Promise<unknown>) | undefined, onSuccess: () => void) => {
    setFeedback("");
    setError("");
    const result = handler?.();
    if (!(result instanceof Promise)) {
      onSuccess();
      return;
    }
    setPending(true);
    result
      .then(onSuccess, (reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "Something went wrong. Try again."),
      )
      .finally(() => setPending(false));
  };

  const handleReminder = () =>
    run(onSendReminder, () => setFeedback(`Discord reminder sent for ${aircraftRegistration}.`));

  const handleForceRelease = () =>
    run(onForceRelease, () => {
      setReleased(true);
      setFeedback(`${aircraftRegistration} has been released from the pilot.`);
    });

  return (
    <Card
      variant="accent-stripe"
      className={cn(
        "border-l-4 p-5 sm:p-6",
        isTakeoffAlert && !expired ? "border-l-amber-500!" : "border-l-rose-500!",
        className,
      )}
    >
      <div
        role="alert"
        aria-live="polite"
        className="space-y-5"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400">
              <RiAlertLine className="size-5" aria-hidden="true" />
            </span>

            <div className="min-w-0">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Badge variant="stopped">
                  {isTakeoffAlert ? "TAKEOFF DEADLINE" : "STOPPED"}
                </Badge>
                <Badge variant="burgundy">ESCALATION</Badge>
              </div>

              <h3 className="text-lg font-extrabold tracking-tight text-foreground">
                <span>{aircraftRegistration}</span>
                {pilotCallsign && (
                  <span className="ml-2 text-sm font-semibold text-muted-foreground">
                    {pilotCallsign}
                  </span>
                )}
              </h3>

              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {released ? (
                  "Released from the pilot."
                ) : isTakeoffAlert ? (
                  expired
                    ? "Did not take off in time. Its flights are about to be released."
                    : "Must take off before the timer ends, or its flights are released."
                ) : stoppedMinutes === null ? (
                  "Stopped in flight."
                ) : (
                  <>
                    Stopped in flight for{" "}
                    <strong className="text-foreground">{stoppedMinutes} minutes</strong>.
                  </>
                )}
              </p>
            </div>
          </div>

          <Badge
            variant={released ? "airborne" : "stopped"}
            className="w-fit shrink-0"
          >
            {released ? "RELEASED" : "ACTION REQUIRED"}
          </Badge>
        </div>

        {!released && hasTimer && (
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background text-muted-foreground">
                <RiTimerLine className="size-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {isTakeoffAlert
                    ? "Automatic release in"
                    : secondsRemaining > 0
                      ? "Escalates in"
                      : "Escalation time has passed"}
                </p>
                <p
                  role="timer"
                  className="font-mono text-2xl font-bold tabular-nums tracking-tight text-foreground"
                  data-testid="escalation-countdown"
                >
                  {formatEscalationCountdown(secondsRemaining)}
                </p>
              </div>
            </div>
          </div>
        )}

        {!released && (onSendReminder || onForceRelease) && (
          // The buttons tick, so they must not be announced with the alert.
          <div aria-live="off" className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {onSendReminder && (
              <Button
                type="button"
                variant="outline"
                onClick={handleReminder}
                disabled={pending || cooldown > 0}
                className="w-full sm:w-auto"
                icon={<RiDiscordLine aria-hidden="true" />}
              >
                {cooldown > 0 ? (
                  <span className="tabular-nums">
                    Remind again in {formatEscalationCountdown(cooldown)}
                  </span>
                ) : (
                  "Send Discord Reminder"
                )}
              </Button>
            )}

            {onForceRelease && (
              <HoldToConfirmButton
                onConfirm={handleForceRelease}
                duration={1500}
                disabled={pending}
                className="w-full border-rose-500/50 bg-rose-600 text-white hover:bg-rose-700 hover:text-white focus-visible:ring-rose-500 sm:w-auto"
              >
                <span className="inline-flex items-center gap-2">
                  <RiLockUnlockLine aria-hidden="true" />
                  Hold to Force Release
                </span>
              </HoldToConfirmButton>
            )}
          </div>
        )}

        {feedback && (
          <p
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400"
          >
            <RiCheckLine className="size-4 shrink-0" aria-hidden="true" />
            {feedback}
          </p>
        )}

        {error && (
          <p className="flex items-center gap-2 text-sm font-medium text-destructive">
            <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}

export default OperationalGuardBanner;
