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
  /** Column letters per aisle block from Port (bottom) to Starboard (top) when nose points LEFT. */
  columns: string[][];
  /** Physical row numbers in order front-to-back (left-to-right on horizontal nose-LEFT map). */
  rows: number[];
  pitchInches: number;
  widthLabel: string;
  totalSeats: number;
  /** Exact seat letters per aisle block when a row is missing seats (empty string keeps column alignment). */
  rowColumns?: Record<number, string[][]>;
  seatModel?: string;
}

/**
 * Horizontal compartment inside the real Airbus/Boeing ACAP cabin blueprint SVG (nose LEFT).
 * Coordinates are percentages of the blueprint hull width so every seat group sits accurately
 * between real passenger/emergency doors and overwing exits.
 */
export interface CabinSectionConfig {
  /** Index into `layout.zones`. */
  zoneIndex: number;
  /** Physical rows rendered inside this compartment (front/left to aft/right). */
  rows: number[];
  /** Left offset (%) from nose edge. */
  leftPct: number;
  /** Right end (%) from nose edge. */
  rightPct: number;
}

export interface CabinHullBlueprint {
  /** Horizontal SVG viewBox aspect ratio string, e.g. "684.60 / 67.70". */
  aspectRatio: string;
  /** Minimum pixel width inside horizontal scroll container so seats remain crisp and clickable. */
  minWidthPx: number;
  /** 3 CSS-mask SVG layers extracted from the official ACAP interior plan-view page (nose LEFT). */
  floorSvg: string;
  amenitiesSvg: string;
  linesSvg: string;
  /** Vertical inner cabin padding (%) clearing the fuselage windows and door hinges. */
  innerTopPct: number;
  innerBottomPct: number;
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
      aspectRatio: "684.60 / 67.70",
      minWidthPx: 2020,
      floorSvg: "/airframes/A21N-cabin-floor.svg",
      amenitiesSvg: "/airframes/A21N-cabin-amenities.svg",
      linesSvg: "/airframes/A21N-cabin-lines.svg",
      innerTopPct: 9.2,
      innerBottomPct: 9.2,
    },
    sections: [
      // Door 1 -> Overwing Exits
      {
        zoneIndex: 0,
        rows: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18],
        leftPct: 13.4,
        rightPct: 44.8,
      },
      // Dual Overwing Exit rows
      {
        zoneIndex: 0,
        rows: [19, 20],
        leftPct: 45.5,
        rightPct: 49.5,
      },
      // Overwing Exits -> Door 3
      {
        zoneIndex: 0,
        rows: [21, 22, 23, 24, 25, 26, 27, 28, 29],
        leftPct: 50.2,
        rightPct: 65.2,
      },
      // Door 3 -> Door 4 (aft galley beside row 41)
      {
        zoneIndex: 0,
        rows: [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41],
        leftPct: 69.0,
        rightPct: 91.2,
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
      aspectRatio: "674.40 / 75.60",
      minWidthPx: 1784,
      floorSvg: "/airframes/A321-cabin-floor.svg",
      amenitiesSvg: "/airframes/A321-cabin-amenities.svg",
      linesSvg: "/airframes/A321-cabin-lines.svg",
      innerTopPct: 8.8,
      innerBottomPct: 8.8,
    },
    sections: [
      // Door 1 -> Door 2 (Business)
      {
        zoneIndex: 0,
        rows: [1, 2, 3],
        leftPct: 14.9,
        rightPct: 22.8,
      },
      // Door 1 -> Door 2 (Forward Economy)
      {
        zoneIndex: 1,
        rows: [8, 9, 10, 11, 12],
        leftPct: 24.4,
        rightPct: 33.4,
      },
      // Door 2 -> Door 3
      {
        zoneIndex: 1,
        rows: [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25],
        leftPct: 36.4,
        rightPct: 61.8,
      },
      // Door 3 -> Door 4
      {
        zoneIndex: 1,
        rows: [26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36],
        leftPct: 65.4,
        rightPct: 87.6,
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
