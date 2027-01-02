export type SeatTypeId =
  | "economy"
  | "business-recliner"
  | "business-flatbed"
  | "business-herringbone"
  | "business-qsuite"
  | "first";

export type CabinClass = "FIRST" | "BUSINESS" | "ECONOMY";

export interface SeatTypeMeta {
  id: SeatTypeId;
  cabin: CabinClass;
  label: string;
  svgUrl: string;
  colorVar: string;
  aircraftExamples: string;
}

export const SEAT_TYPES: Record<SeatTypeId, SeatTypeMeta> = {
  economy: {
    id: "economy",
    cabin: "ECONOMY",
    label: "Economy Standard",
    svgUrl: "/airframes/seats/seat-economy.svg",
    colorVar: "var(--pax-seat-economy)",
    aircraftExamples: "All passenger aircraft",
  },
  "business-recliner": {
    id: "business-recliner",
    cabin: "BUSINESS",
    label: "Business Recliner (2-2)",
    svgUrl: "/airframes/seats/seat-business-recliner.svg",
    colorVar: "var(--pax-seat-business)",
    aircraftExamples: "A321-200, A320, A319",
  },
  "business-flatbed": {
    id: "business-flatbed",
    cabin: "BUSINESS",
    label: "Business Flatbed (2-2-2)",
    svgUrl: "/airframes/seats/seat-business-flatbed.svg",
    colorVar: "var(--pax-seat-business)",
    aircraftExamples: "A332, A333",
  },
  "business-herringbone": {
    id: "business-herringbone",
    cabin: "BUSINESS",
    label: "Business Herringbone (1-2-1)",
    svgUrl: "/airframes/seats/seat-business-herringbone.svg",
    colorVar: "var(--pax-seat-business)",
    aircraftExamples: "A359, B789, B788, A388",
  },
  "business-qsuite": {
    id: "business-qsuite",
    cabin: "BUSINESS",
    label: "Business Qsuite (1-2-1)",
    svgUrl: "/airframes/seats/seat-business-qsuite.svg",
    colorVar: "var(--pax-seat-business)",
    aircraftExamples: "B77W, B77L, A35K",
  },
  first: {
    id: "first",
    cabin: "FIRST",
    label: "First Class Suite (1-2-1)",
    svgUrl: "/airframes/seats/seat-first.svg",
    colorVar: "var(--pax-seat-first)",
    aircraftExamples: "A388 Upper Deck",
  },
};

export const PAX_SILHOUETTE_URL = "/airframes/seats/pax-silhouette.svg";

export interface CabinZoneConfig {
  cabin: CabinClass;
  label: string;
  seatType: SeatTypeId;
  /** Column letters per aisle block, e.g. [["A","B","C"], ["D","E","F"]]. */
  columns: string[][];
  /** Physical row numbers in order front-to-back. */
  rows: number[];
  pitchInches: number;
  widthLabel: string;
  totalSeats: number;
  /** Exact seat letters per aisle block when a row is missing seats (empty string keeps column alignment). */
  rowColumns?: Record<number, string[][]>;
  seatModel?: string;
}

/**
 * Vertical compartment inside the real Airbus/Boeing ACAP cabin blueprint SVG.
 * Coordinates are percentages of the blueprint hull height so every seat group
 * sits accurately between real passenger/emergency doors and overwing exits.
 */
export interface CabinSectionConfig {
  /** Index into `layout.zones`. */
  zoneIndex: number;
  /** Physical rows rendered inside this compartment (front-to-back). */
  rows: number[];
  /** Top offset (%) relative to the blueprint hull container. */
  topPct: number;
  /** Bottom end (%) relative to the blueprint hull container. */
  bottomPct: number;
}

export interface CabinHullBlueprint {
  /** SVG viewBox aspect ratio string, e.g. "67.70 / 684.60". */
  aspectRatio: string;
  /** 3 CSS-mask SVG layers extracted from the official ACAP interior plan-view page. */
  floorSvg: string;
  amenitiesSvg: string;
  linesSvg: string;
  /** Horizontal inner cabin padding (%) clearing the fuselage windows and door hinges. */
  innerLeftPct: number;
  innerRightPct: number;
}

export interface BellyHoldConfig {
  forwardSlots: number;
  aftSlots: number;
  bagsPerSlot: number;
  stdPaxWeightKg: number;
  bagWeightPerPaxKg: number;
}

export interface CabinLayoutConfig {
  icao: string;
  name: string;
  shortLabel: string;
  variantNote: string;
  cabinHull: CabinHullBlueprint;
  sections: CabinSectionConfig[];
  lowerHullSvg: string;
  aspectRatio: string;
  maxPayloadKg: number;
  zones: CabinZoneConfig[];
  belly: BellyHoldConfig;
}

export function getRowColumns(zone: CabinZoneConfig, rowNum: number): string[][] {
  return zone.rowColumns?.[rowNum] ?? zone.columns;
}

export function countZoneSeats(zone: CabinZoneConfig): number {
  return zone.rows.reduce((sum, rowNum) => {
    const blocks = getRowColumns(zone, rowNum);
    return sum + blocks.reduce((acc, block) => acc + block.filter(Boolean).length, 0);
  }, 0);
}

export function countCabinSeats(layout: CabinLayoutConfig): number {
  return layout.zones.reduce((sum, z) => sum + countZoneSeats(z), 0);
}

export const CABIN_LAYOUTS: Record<string, CabinLayoutConfig> = {
  A21N: {
    icao: "A21N",
    name: "Airbus A321neo (QR 236Y)",
    shortLabel: "A21N · 236Y",
    variantNote:
      "Airbus A321neo-ACF hull (ACAP p. 98) · QR 236Y All-Economy (rows 1–41, row 13 skipped) · 5+5 belly holds (ACAP p. 109)",
    cabinHull: {
      aspectRatio: "67.70 / 684.60",
      floorSvg: "/airframes/A21N-cabin-floor.svg",
      amenitiesSvg: "/airframes/A21N-cabin-amenities.svg",
      linesSvg: "/airframes/A21N-cabin-lines.svg",
      innerLeftPct: 9.2,
      innerRightPct: 9.2,
    },
    sections: [
      // Door 1 -> Overwing Exits
      {
        zoneIndex: 0,
        rows: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18],
        topPct: 13.4,
        bottomPct: 44.8,
      },
      // Dual Overwing Exit rows
      {
        zoneIndex: 0,
        rows: [19, 20],
        topPct: 45.5,
        bottomPct: 49.5,
      },
      // Overwing Exits -> Door 3
      {
        zoneIndex: 0,
        rows: [21, 22, 23, 24, 25, 26, 27, 28, 29],
        topPct: 50.2,
        bottomPct: 65.2,
      },
      // Door 3 -> Door 4 (aft galley beside row 41)
      {
        zoneIndex: 0,
        rows: [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41],
        topPct: 69.0,
        bottomPct: 91.2,
      },
    ],
    lowerHullSvg: "/airframes/A21N-lower-fuselage.svg",
    aspectRatio: "484 / 71",
    maxPayloadKg: 25500,
    zones: [
      {
        cabin: "ECONOMY",
        label: "Economy Class",
        seatModel: "Mirus Hawk LR slimline",
        seatType: "economy",
        columns: [
          ["A", "B", "C"],
          ["D", "E", "F"],
        ],
        rows: [
          1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
          14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29,
          30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41,
        ],
        pitchInches: 28,
        widthLabel: '18.0"',
        totalSeats: 236,
        rowColumns: {
          41: [
            ["", "B", "C"],
            ["", "", ""],
          ],
        },
      },
    ],
    belly: {
      forwardSlots: 5,
      aftSlots: 5,
      bagsPerSlot: 48,
      stdPaxWeightKg: 80,
      bagWeightPerPaxKg: 20,
    },
  },
  A321: {
    icao: "A321",
    name: "Airbus A321-200 (QR 12J/165Y)",
    shortLabel: "A321 · 12J/165Y",
    variantNote:
      "Airbus A321-200 hull (ACAP p. 97) · QR 12J/165Y (rows 1–3 & 8–36, row 13 skipped) · 5+5 belly holds",
    cabinHull: {
      aspectRatio: "75.60 / 674.40",
      floorSvg: "/airframes/A321-cabin-floor.svg",
      amenitiesSvg: "/airframes/A321-cabin-amenities.svg",
      linesSvg: "/airframes/A321-cabin-lines.svg",
      innerLeftPct: 8.8,
      innerRightPct: 8.8,
    },
    sections: [
      // Door 1 -> Door 2 (Business)
      {
        zoneIndex: 0,
        rows: [1, 2, 3],
        topPct: 14.9,
        bottomPct: 22.8,
      },
      // Door 1 -> Door 2 (Forward Economy)
      {
        zoneIndex: 1,
        rows: [8, 9, 10, 11, 12],
        topPct: 24.4,
        bottomPct: 33.4,
      },
      // Door 2 -> Door 3
      {
        zoneIndex: 1,
        rows: [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25],
        topPct: 36.4,
        bottomPct: 61.8,
      },
      // Door 3 -> Door 4
      {
        zoneIndex: 1,
        rows: [26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36],
        topPct: 65.4,
        bottomPct: 87.6,
      },
    ],
    lowerHullSvg: "/airframes/A21N-lower-fuselage.svg",
    aspectRatio: "484 / 71",
    maxPayloadKg: 25000,
    zones: [
      {
        cabin: "BUSINESS",
        label: "Business Class",
        seatModel: "Recliner (130°)",
        seatType: "business-recliner",
        columns: [
          ["A", "C"],
          ["H", "K"],
        ],
        rows: [1, 2, 3],
        pitchInches: 45,
        widthLabel: '21.0"',
        totalSeats: 12,
      },
      {
        cabin: "ECONOMY",
        label: "Economy Class",
        seatModel: "Standard",
        seatType: "economy",
        columns: [
          ["A", "B", "C"],
          ["D", "E", "F"],
        ],
        rows: [
          8, 9, 10, 11, 12,
          14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
          26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
        ],
        pitchInches: 32,
        widthLabel: '18.0"',
        totalSeats: 165,
        rowColumns: {
          12: [
            ["A", "B", ""],
            ["", "E", "F"],
          ],
          25: [
            ["", "B", "C"],
            ["D", "E", "F"],
          ],
        },
      },
    ],
    belly: {
      forwardSlots: 5,
      aftSlots: 5,
      bagsPerSlot: 35,
      stdPaxWeightKg: 80,
      bagWeightPerPaxKg: 20,
    },
  },
};
