import * as React from "react";
import { Link, useSearchParams } from "react-router-dom";
import { RiAlertLine, RiCheckLine } from "@remixicon/react";

import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { errorText, useCompleteIfLoginMutation } from "@/store/api/infiniteFlightApi";

/** Where Infinite Flight sends an admin back to after signing in. */
export default function IFCallback() {
  const [params] = useSearchParams();
  const code = params.get("code");
  const state = params.get("state");
  const [complete, result] = useCompleteIfLoginMutation();
  const sent = React.useRef(false);

  React.useEffect(() => {
    // A login code works once, so never send it twice.
    if (code && state && !sent.current) {
      sent.current = true;
      complete({ code, state });
    }
  }, [code, state, complete]);

  const problem =
    !code || !state
      ? (params.get("error") ?? "Infinite Flight did not return a login code.")
      : result.error
        ? errorText(result.error)
        : null;

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-sm space-y-4 p-6 text-center">
        {problem ? (
          <p role="alert" className="flex flex-col items-center gap-2 text-sm font-semibold text-rose-600 dark:text-rose-400">
            <RiAlertLine className="size-8" aria-hidden="true" />
            {problem}
          </p>
        ) : result.isSuccess ? (
          <p className="flex flex-col items-center gap-2 font-bold text-foreground">
            <RiCheckLine className="size-8 text-emerald-600" aria-hidden="true" />
            Signed in to Infinite Flight
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Signing in to Infinite Flight…</p>
        )}
        {(problem || result.isSuccess) && (
          <Link to="/admin/infinite-flight" className={buttonVariants({ size: "sm" })}>
            Back to logins
          </Link>
        )}
      </Card>
    </div>
  );
}
