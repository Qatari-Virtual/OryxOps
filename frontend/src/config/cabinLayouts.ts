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
    aircraftExamples: "A321 / A21N, A320, A319",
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

export interface CabinZoneConfig {
  cabin: CabinClass;
  label: string;
  seatType: SeatTypeId;
  /** Seats per column block across aisles, e.g. [2, 2] or [3, 3] or [1, 2, 1]. */
  pattern: number[];
  /** Physical row numbers in order front-to-back. */
  rows: number[];
  pitchInches: number;
  widthLabel: string;
  totalSeats: number;
  /** Per-row seat-block override (e.g. exit rows missing seats). */
  rowOverrides?: Record<number, number[]>;
  /** Insert a subtle galley/exit separator immediately before these row numbers. */
  breakBeforeRows?: number[];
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
  variantNote: string;
  mainHullSvg: string;
  lowerHullSvg: string;
  viewBox: string;
  aspectRatio: string;
  maxPayloadKg: number;
  zones: CabinZoneConfig[];
  belly: BellyHoldConfig;
}

export function countZoneSeats(zone: CabinZoneConfig): number {
  return zone.rows.reduce((sum, rowNum) => {
    const blocks = zone.rowOverrides?.[rowNum] ?? zone.pattern;
    return sum + blocks.reduce((a, b) => a + b, 0);
  }, 0);
}

export function countCabinSeats(layout: CabinLayoutConfig): number {
  return layout.zones.reduce((sum, z) => sum + countZoneSeats(z), 0);
}

export const CABIN_LAYOUTS: Record<string, CabinLayoutConfig> = {
  A21N: {
    icao: "A21N",
    name: "Airbus A321neo (QR 12J/165Y)",
    variantNote: "A321neo-ACF hull (ACAP p.74) with QR A321 177-seat layout & 5+5 belly holds (ACAP p.109)",
    mainHullSvg: "/airframes/A21N-fuselage.svg",
    lowerHullSvg: "/airframes/A21N-lower-fuselage.svg",
    viewBox: "176 456 484 71",
    aspectRatio: "484 / 71",
    maxPayloadKg: 25500,
    zones: [
      {
        cabin: "BUSINESS",
        label: "Business Class",
        seatType: "business-recliner",
        pattern: [2, 2],
        rows: [1, 2, 3],
        pitchInches: 45,
        widthLabel: '21.0"',
        totalSeats: 12,
      },
      {
        cabin: "ECONOMY",
        label: "Economy Class",
        seatType: "economy",
        pattern: [3, 3],
        rows: [
          8, 9, 10, 11, 12,
          14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
          26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
        ],
        pitchInches: 32,
        widthLabel: '18.0"',
        totalSeats: 165,
        rowOverrides: {
          12: [2, 2],
          25: [2, 3],
        },
        breakBeforeRows: [26],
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
