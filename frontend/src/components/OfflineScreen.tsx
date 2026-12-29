import { useLayoutEffect } from "react";
import { RiWifiOffLine } from "@remixicon/react";
import { Button } from "@/components/ui/button";
import { useOnline } from "@/hooks/useOnline";

/** Shown when OryxOps opens but the server gives no answer. */
export default function OfflineScreen({ onRetry }: { onRetry: () => void }) {
  const online = useOnline();

  // Layout applies the theme, but it is not on screen yet.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("dark", localStorage.getItem("theme") === "dark");
  }, []);

  return (
    <main className="flex h-dvh flex-col items-center justify-center bg-background px-6 text-center">
      <RiWifiOffLine size={32} className="mb-4 text-primary" aria-hidden="true" />
      <h1 className="text-2xl font-extrabold text-foreground">
        {online ? "OryxOps could not be reached" : "You are offline"}
      </h1>
      <p className="mb-6 mt-2 text-sm text-muted-foreground">
        {online ? "Try again in a moment." : "OryxOps opens as soon as you are connected."}
      </p>
      <Button onClick={onRetry}>Retry</Button>
    </main>
  );
}
