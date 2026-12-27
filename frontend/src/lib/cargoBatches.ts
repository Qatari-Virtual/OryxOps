import type { CargoPalletOut, DeckRule } from "@/types/cargo";

export interface WarehouseBatch {
  key: string;
  tierName: string;
  displayName: string;
  idPrefix: string;
  imageId: string;
  originIcao: string;
  currentIcao: string;
  destinationIcao: string;
  deckRule: DeckRule;
  isQPrime: boolean;
  isDangerousGoods: boolean;
  notocCode: string | null;
  totalWeightKg: number;
  earliestExpiry: string | null;
  pallets: CargoPalletOut[];
}

export interface BatchOwnershipCounts {
  reservedByMe: number;
  open: number;
  reservedByOther: number;
}

/**
 * Formats a UTC ISO expiry timestamp as a compact countdown label (`Exp: 2d 4h`, `Exp: 5h`, `Expiring`).
 */
export function formatExpiryCountdown(iso: string | null): string | null {
  if (!iso) return null;
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return "Expiring";
  const totalHours = Math.floor(diffMs / 3600000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return days > 0 ? `Exp: ${days}d ${hours}h` : `Exp: ${hours}h`;
}

/**
 * Strictly checks whether a pallet is reserved by the specified pilot ID.
 * When `currentPilotId` is undefined, never treats any reserved pallet as owned.
 */
export function isPalletReservedByPilot(
  pallet: CargoPalletOut,
  currentPilotId?: number,
): boolean {
  return (
    pallet.status === "RESERVED" &&
    currentPilotId !== undefined &&
    pallet.reserved_by_pilot_id === currentPilotId
  );
}

/**
 * Returns true if the pilot can legally load this pallet (`OPEN` or reserved by them).
 */
export function isPalletLoadableByPilot(
  pallet: CargoPalletOut,
  currentPilotId?: number,
): boolean {
  return pallet.status === "OPEN" || isPalletReservedByPilot(pallet, currentPilotId);
}

/**
 * Groups identical warehouse pallets into batches shared by `/cargo/warehouse` and `/cargo/dispatch/:fleetId`.
 */
export function groupPalletsIntoBatches(
  pallets: CargoPalletOut[],
): WarehouseBatch[] {
  const map = new Map<string, WarehouseBatch>();

  for (const pallet of pallets) {
    const loc = pallet.current_icao ?? pallet.origin_icao;
    const key = [
      loc,
      pallet.destination_icao,
      pallet.product_id,
      pallet.template_id ?? 0,
      pallet.effective_deck_rule,
      pallet.is_q_prime ? "QP" : "STD",
      pallet.is_dangerous_goods ? "DG" : "NODG",
    ].join("|");

    const existing = map.get(key);
    if (existing) {
      existing.pallets.push(pallet);
      existing.totalWeightKg += pallet.weight_kg;
      if (
        pallet.expires_at &&
        (!existing.earliestExpiry || pallet.expires_at < existing.earliestExpiry)
      ) {
        existing.earliestExpiry = pallet.expires_at;
      }
    } else {
      map.set(key, {
        key,
        tierName: pallet.tier_name,
        displayName: pallet.display_name,
        idPrefix: pallet.id_prefix,
        imageId: pallet.image_id,
        originIcao: pallet.origin_icao,
        currentIcao: loc,
        destinationIcao: pallet.destination_icao,
        deckRule: pallet.effective_deck_rule,
        isQPrime: pallet.is_q_prime,
        isDangerousGoods: pallet.is_dangerous_goods,
        notocCode: pallet.notoc_code,
        totalWeightKg: pallet.weight_kg,
        earliestExpiry: pallet.expires_at,
        pallets: [pallet],
      });
    }
  }

  return Array.from(map.values());
}

/**
 * Counts pilot-owned reservations, open stock, and pallets held by other pilots within a batch.
 */
export function getBatchOwnershipCounts(
  batch: WarehouseBatch,
  currentPilotId?: number,
): BatchOwnershipCounts {
  let reservedByMe = 0;
  let open = 0;
  let reservedByOther = 0;

  for (const pallet of batch.pallets) {
    if (pallet.status === "OPEN") {
      open += 1;
    } else if (isPalletReservedByPilot(pallet, currentPilotId)) {
      reservedByMe += 1;
    } else if (pallet.status === "RESERVED") {
      reservedByOther += 1;
    }
  }

  return { reservedByMe, open, reservedByOther };
}

/**
 * Returns loadable pallets in a batch prioritized with the pilot's own reservations first, then `OPEN`.
 * Pallets held by other pilots are excluded.
 */
export function getLoadableBatchPallets(
  batch: WarehouseBatch,
  currentPilotId?: number,
): CargoPalletOut[] {
  const mine: CargoPalletOut[] = [];
  const open: CargoPalletOut[] = [];

  for (const pallet of batch.pallets) {
    if (isPalletReservedByPilot(pallet, currentPilotId)) {
      mine.push(pallet);
    } else if (pallet.status === "OPEN") {
      open.push(pallet);
    }
  }

  return [...mine, ...open];
}
