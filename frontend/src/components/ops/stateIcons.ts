import { RiAddLine, RiArrowRightUpLine, RiParkingBoxFill, RiPlaneFill, RiSpam2Fill } from "@remixicon/react";

import type { AircraftState } from "@/lib/tracker";

/** The Fleet Tracker's icon for each state. */
export const STATE_ICONS: Record<AircraftState, typeof RiPlaneFill> = {
  flying: RiPlaneFill,
  stopped: RiSpam2Fill,
  waiting: RiArrowRightUpLine,
  available: RiAddLine,
  parked: RiParkingBoxFill,
};
