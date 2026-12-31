import { RiGroupLine } from "@remixicon/react";
import type { VipConvoyRole } from "@/types/vip";

export function VipConvoyBadge({ role }: { role: VipConvoyRole }) {
  if (role === "NONE") return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#C5A059]">
      <RiGroupLine className="h-3.5 w-3.5" aria-hidden="true" />
      Convoy {role === "LEAD" ? "Lead" : "Escort"}
    </span>
  );
}
