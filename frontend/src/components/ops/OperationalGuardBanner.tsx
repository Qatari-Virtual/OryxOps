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
  /** Pass null when the duration is not known. */
  stoppedMinutes?: number | null;
  escalationSecondsRemaining?: number;
  /** The reminder button is only shown when this is set. */
  onSendReminder?: () => void;
  /** The force-release button is only shown when this is set. */
  onForceRelease?: () => void;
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

export function OperationalGuardBanner({
  alertType = "stopped_at_tod",
  aircraftRegistration = "A7-BAB",
  stoppedMinutes = 18,
  escalationSecondsRemaining = 12 * 60,
  onSendReminder,
  onForceRelease,
  className,
}: OperationalGuardBannerProps) {
  const isTakeoffAlert = alertType === "takeoff_deadline_expired";
  const [secondsRemaining, setSecondsRemaining] = React.useState(
    Math.max(0, Math.floor(escalationSecondsRemaining)),
  );
  const [feedback, setFeedback] = React.useState("");
  const [released, setReleased] = React.useState(false);

  React.useEffect(() => {
    setSecondsRemaining(Math.max(0, Math.floor(escalationSecondsRemaining)));
  }, [escalationSecondsRemaining]);

  React.useEffect(() => {
    if (secondsRemaining <= 0 || released) return;

    const interval = window.setInterval(() => {
      setSecondsRemaining((current) => Math.max(0, current - 1));
    }, 1000);

    return () => window.clearInterval(interval);
  }, [secondsRemaining, released]);

  const handleReminder = () => {
    onSendReminder?.();
    setFeedback(`Discord pilot reminder queued for ${aircraftRegistration}.`);
  };

  const handleForceRelease = () => {
    onForceRelease?.();
    setReleased(true);
    setFeedback(`${aircraftRegistration} has been released from the pilot.`);
  };

  return (
    <Card
      variant="accent-stripe"
      className={cn(
        "border-l-4 border-l-rose-500! p-5 sm:p-6",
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

              <h3 className="text-base font-bold text-foreground">
                Operational guard alert
              </h3>

              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {released ? (
                  <>
                    Aircraft <strong className="text-foreground">{aircraftRegistration}</strong>{" "}
                    has been released from the pilot.
                  </>
                ) : isTakeoffAlert ? (
                  <>
                    Aircraft <strong className="text-foreground">{aircraftRegistration}</strong>{" "}
                    {secondsRemaining > 0
                      ? "must take off before the timer ends, or both legs are released."
                      : "did not take off in time. Both legs are about to be released."}
                  </>
                ) : (
                  <>
                    Aircraft <strong className="text-foreground">{aircraftRegistration}</strong>{" "}
                    {stoppedMinutes === null ? (
                      "is stopped in flight."
                    ) : (
                      <>
                        has been airborne-stopped for{" "}
                        <strong className="text-foreground">{stoppedMinutes} minutes</strong>.
                      </>
                    )}{" "}
                    Escalation timer:{" "}
                    <strong className="text-foreground">
                      {Math.ceil(secondsRemaining / 60)} min remaining
                    </strong>{" "}
                    before automated unassignment.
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

        {!released && (
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background text-muted-foreground">
                <RiTimerLine className="size-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Automatic unassignment in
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

            <p className="text-xs text-muted-foreground">
              Timer updates every second
            </p>
          </div>
        )}

        {!released && (onSendReminder || onForceRelease) && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {onSendReminder && (
              <Button
                type="button"
                variant="outline"
                onClick={handleReminder}
                className="w-full sm:w-auto"
                icon={<RiDiscordLine aria-hidden="true" />}
              >
                Send Discord Pilot Reminder
              </Button>
            )}

            {onForceRelease && (
              <HoldToConfirmButton
                onConfirm={handleForceRelease}
                duration={1500}
                className="w-full border-rose-500/50 bg-rose-600 text-white hover:bg-rose-700 hover:text-white focus-visible:ring-rose-500 sm:w-auto"
              >
                <span className="inline-flex items-center gap-2">
                  <RiLockUnlockLine aria-hidden="true" />
                  Hold to Force Release Airframe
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
      </div>
    </Card>
  );
}

export default OperationalGuardBanner;
