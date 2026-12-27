import * as React from "react";
import { RiUserLine } from "@remixicon/react";
import { cn } from "@/lib/utils";

/** A pilot's Infinite Flight Community picture, or a plain figure without one. */
export function PilotAvatar({ url, className }: { url: string | null; className?: string }) {
  const [failed, setFailed] = React.useState<string | null>(null);
  const size = cn("size-6 shrink-0 rounded-full", className);
  return url && url !== failed ? (
    <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(url)} className={cn(size, "object-cover")} />
  ) : (
    <RiUserLine className={cn(size, "bg-muted p-1 text-muted-foreground")} aria-hidden="true" />
  );
}
