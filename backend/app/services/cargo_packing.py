"""B77F (and future freighter) deck slot generation and packing validation."""

from __future__ import annotations

from dataclasses import dataclass

KG_TO_LBS = 2.2046226218


from typing import Any


def validate_slots_required(slots_required: int) -> int:
    """Allow 1 (standard pallet) or positive even integers (2, 4, 6, ...)."""
    if slots_required < 1 or (slots_required > 1 and slots_required % 2 != 0):
        raise ValueError(
            "slots_required must be 1 (standard) or an even number (2, 4, 6, 8, 10)"
        )
    return slots_required


def kg_to_lbs(weight_kg: int) -> int:
    return round(weight_kg * KG_TO_LBS)


def generate_deck_slots(main_deck_slots: int, lower_deck_slots: int) -> tuple[list[str], list[str]]:
    """Return standardized slot IDs: MD-01..MD-NN and LD-01..LD-NN."""
    main_slots = [f"MD-{i:02d}" for i in range(1, main_deck_slots + 1)]
    lower_slots = [f"LD-{i:02d}" for i in range(1, lower_deck_slots + 1)]
    return main_slots, lower_slots


def slot_deck(slot_code: str) -> str | None:
    if slot_code.startswith("MD-"):
        return "MAIN"
    if slot_code.startswith("LD-"):
        return "LOWER"
    return None


def effective_deck_rule(tier_deck_rule: str, template_deck_rule: str | None, is_dangerous_goods: bool) -> str:
    """DG (CAO) always forces MAIN_ONLY; otherwise template override wins over tier default."""
    if is_dangerous_goods:
        return "MAIN_ONLY"
    return template_deck_rule or tier_deck_rule


def expand_slot_footprint(slot_code: str, slots_required: int, deck_slots: list[str]) -> list[str]:
    """Return the contiguous slots occupied starting at slot_code for oversized cargo.

    For lower decks (B77F: 10 slots split LD-01..LD-05 / LD-06..LD-10;
    A33F: 8 slots split LD-01..LD-04 / LD-05..LD-08), BF and BA are separated
    by the physical wingbox gap, so footprints cannot straddle the midpoint.
    """
    if slots_required <= 1:
        return [slot_code]
    try:
        start_idx = deck_slots.index(slot_code)
    except ValueError as exc:
        raise ValueError(f"Unknown slot code: {slot_code}") from exc
    end_idx = start_idx + slots_required
    if end_idx > len(deck_slots):
        raise ValueError(
            f"Pallet requiring {slots_required} slots does not fit starting at {slot_code}"
        )
    footprint = deck_slots[start_idx:end_idx]
    if slot_deck(slot_code) == "LOWER" and len(deck_slots) in (8, 10):
        half = len(deck_slots) // 2
        if start_idx < half < end_idx:
            raise ValueError(
                f"Pallet requiring {slots_required} slots cannot span across the wingbox between LD-{half:02d} and LD-{half + 1:02d}"
            )
    return footprint


def build_occupied_slots(
    pallets: list[Any],
    main_deck_slots: list[str],
    lower_deck_slots: list[str],
) -> set[str]:
    """Expand every onboard pallet's full slots_required footprint into occupied slot codes."""
    occupied: set[str] = set()
    for p in pallets:
        slot_code = getattr(p, "current_slot_code", None)
        if not slot_code:
            continue
        deck = slot_deck(slot_code)
        deck_list = main_deck_slots if deck == "MAIN" else lower_deck_slots if deck == "LOWER" else []
        slots_req = getattr(p, "slots_required", 1) or 1
        try:
            occupied.update(expand_slot_footprint(slot_code, slots_req, deck_list))
        except ValueError:
            occupied.add(slot_code)
    return occupied


@dataclass(frozen=True)
class PackingValidationError(Exception):
    message: str

    def __str__(self) -> str:
        return self.message


def validate_slot_placement(
    *,
    slot_code: str,
    deck_rule: str,
    slots_required: int,
    pallet_weight_kg: int,
    current_weight_kg: int,
    max_payload_kg: int,
    main_deck_slots: list[str],
    lower_deck_slots: list[str],
    occupied_slots: set[str],
) -> list[str]:
    """Validate deck rule, payload cap, and contiguous slot availability.

    Returns the list of slots that will be occupied by this pallet.
    """
    deck = slot_deck(slot_code)
    if deck == "MAIN":
        deck_list = main_deck_slots
    elif deck == "LOWER":
        deck_list = lower_deck_slots
    else:
        raise PackingValidationError(f"Invalid slot code '{slot_code}'. Use MD-01.. or LD-01..")

    if slot_code not in deck_list:
        raise PackingValidationError(f"Slot '{slot_code}' does not exist on this aircraft")

    try:
        validate_slots_required(slots_required)
    except ValueError as exc:
        raise PackingValidationError(str(exc)) from exc

    if deck_rule == "MAIN_ONLY" and deck != "MAIN":
        raise PackingValidationError(
            f"MAIN_ONLY cargo cannot be placed in lower deck slot '{slot_code}'"
        )

    if current_weight_kg + pallet_weight_kg > max_payload_kg:
        raise PackingValidationError(
            f"Payload exceeded: {current_weight_kg + pallet_weight_kg:,} kg > {max_payload_kg:,} kg max"
        )

    try:
        footprint = expand_slot_footprint(slot_code, slots_required, deck_list)
    except ValueError as exc:
        raise PackingValidationError(str(exc)) from exc

    collisions = [s for s in footprint if s in occupied_slots]
    if collisions:
        raise PackingValidationError(f"Slot collision on: {', '.join(collisions)}")

    return footprint


def pick_auto_pack_slot(
    *,
    deck_rule: str,
    slots_required: int,
    main_deck_slots: list[str],
    lower_deck_slots: list[str],
    occupied_slots: set[str],
) -> str | None:
    """Pick the first valid slot. Prefers LOWER deck for ANY cargo to keep MAIN deck free."""
    candidate_decks = (
        [main_deck_slots]
        if deck_rule == "MAIN_ONLY"
        else [lower_deck_slots, main_deck_slots]
    )
    for deck_list in candidate_decks:
        for slot in deck_list:
            try:
                footprint = expand_slot_footprint(slot, slots_required, deck_list)
            except ValueError:
                continue
            if all(s not in occupied_slots for s in footprint):
                return slot
    return None
