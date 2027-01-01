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
  label: string;
  svgUrl: string;
  aircraftExamples: string;
}

export const SEAT_TYPES: Record<SeatTypeId, SeatTypeMeta> = {
  economy: {
    id: "economy",
    label: "Economy Standard",
    svgUrl: "/airframes/seats/seat-economy.svg",
    aircraftExamples: "All passenger aircraft",
  },
  "business-recliner": {
    id: "business-recliner",
    label: "Business Recliner (2-2)",
    svgUrl: "/airframes/seats/seat-business-recliner.svg",
    aircraftExamples: "A321-200, A320, A319",
  },
  "business-flatbed": {
    id: "business-flatbed",
    label: "Business Flatbed (2-2-2)",
    svgUrl: "/airframes/seats/seat-business-flatbed.svg",
    aircraftExamples: "A332, A333",
  },
  "business-herringbone": {
    id: "business-herringbone",
    label: "Business Herringbone (1-2-1)",
    svgUrl: "/airframes/seats/seat-business-herringbone.svg",
    aircraftExamples: "A359, B789, B788, A388",
  },
  "business-qsuite": {
    id: "business-qsuite",
    label: "Business Qsuite (1-2-1)",
    svgUrl: "/airframes/seats/seat-business-qsuite.svg",
    aircraftExamples: "B77W, B77L, A35K",
  },
  first: {
    id: "first",
    label: "First Class Suite (1-2-1)",
    svgUrl: "/airframes/seats/seat-first.svg",
    aircraftExamples: "A388 Upper Deck",
  },
};

export const PAX_SILHOUETTE_URL = "/airframes/seats/pax-silhouette.svg";

export type CabinAmenityKind = "WC" | "GALLEY";

export interface CabinAmenityBlock {
  kind: CabinAmenityKind;
  label: string;
  /** Relative column span (flexbox weights across the cabin width). */
  span?: number;
}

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
  /** Extra-legroom row numbers (exit / bulkhead). */
  extraLegroomRows?: number[];
  /** Insert an exit/galley spacing gap immediately before these row numbers. */
  exitBeforeRows?: number[];
  /** Optional small amenity replacing empty trailing side of a partial row (e.g. A21N row 41 starboard galley). */
  rowRightAmenity?: Record<number, CabinAmenityKind>;
  /** Product description shown in subtle metadata. */
  seatModel?: string;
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
  lowerHullSvg: string;
  aspectRatio: string;
  maxPayloadKg: number;
  /** Forward bulkhead amenities above first cabin zone. */
  frontAmenities: CabinAmenityBlock[];
  /** Amenities rendered between cabin zones (e.g. J -> Y galley/lav divider). */
  midAmenities?: Record<number, CabinAmenityBlock[]>;
  /** Aft bulkhead amenities behind last row. */
  aftAmenities: CabinAmenityBlock[];
  /** Vertical wing fairing band relative to Economy/row positions (first/last row index across all zones). */
  wingRowRange: [number, number];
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
      "Ex-AirAsia A321neo-ACF · All-Economy Mirus Hawk LR slimline (3-3, rows 1–41, row 13 skipped) · 5+5 belly holds (ACAP p.109)",
    lowerHullSvg: "/airframes/A21N-lower-fuselage.svg",
    aspectRatio: "484 / 71",
    maxPayloadKg: 25500,
    frontAmenities: [
      { kind: "WC", label: "WC", span: 1 },
      { kind: "GALLEY", label: "GALLEY", span: 2 },
    ],
    aftAmenities: [
      { kind: "GALLEY", label: "G", span: 1 },
      { kind: "WC", label: "WC", span: 1 },
      { kind: "GALLEY", label: "G", span: 1 },
    ],
    wingRowRange: [15, 25],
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
        extraLegroomRows: [1, 19, 20, 30],
        exitBeforeRows: [1, 19, 30],
        rowRightAmenity: {
          41: "GALLEY",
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
      "Classic two-class QR A321-200 (12 Business recliners + 165 Economy, rows 1–3 & 8–36, row 13 skipped)",
    lowerHullSvg: "/airframes/A21N-lower-fuselage.svg",
    aspectRatio: "484 / 71",
    maxPayloadKg: 25000,
    frontAmenities: [
      { kind: "WC", label: "WC", span: 1 },
      { kind: "GALLEY", label: "GALLEY", span: 2 },
    ],
    midAmenities: {
      1: [
        { kind: "WC", label: "WC", span: 1 },
        { kind: "GALLEY", label: "G", span: 2 },
      ],
    },
    aftAmenities: [
      { kind: "WC", label: "WC", span: 1 },
      { kind: "GALLEY", label: "GALLEY", span: 2 },
    ],
    wingRowRange: [10, 18],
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
        exitBeforeRows: [1],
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
        extraLegroomRows: [8, 26],
        exitBeforeRows: [8, 26],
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
