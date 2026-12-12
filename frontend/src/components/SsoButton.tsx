import { useEffect, useState } from "react";
import { RiShieldKeyholeLine } from "@remixicon/react";
import { getSsoConfig, startSsoLogin } from "../lib/sso";

export default function SsoButton() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    getSsoConfig()
      .then((config) => setEnabled(config.enabled === true))
      .catch(() => setEnabled(false));
  }, []);

  if (!enabled) return null;

  return (
    <div className="mt-5 space-y-5">
      <div className="flex items-center gap-3 text-xs text-gray-500">
        <span className="h-px flex-1 bg-brand-border" />
        or
        <span className="h-px flex-1 bg-brand-border" />
      </div>
      <button
        type="button"
        onClick={startSsoLogin}
        className="w-full flex items-center justify-center gap-2 rounded-full border border-brand text-brand font-semibold py-3 hover:bg-brand hover:text-white transition-colors"
      >
        <RiShieldKeyholeLine className="h-5 w-5" aria-hidden="true" />
        Sign in with Qatari Virtual
      </button>
    </div>
  );
}
