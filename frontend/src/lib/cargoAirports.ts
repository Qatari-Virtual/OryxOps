import type { AirportTier } from "@/types/cargo";

export interface CargoAirportMeta {
  icao: string;
  tier: AirportTier;
  city: string;
  country: string;
  lat: number;
  lon: number;
}

/** Coordinates and city labels for seeded cargo network airports (from backend/app/assets/airports.csv). */
export const CARGO_AIRPORTS: Record<string, CargoAirportMeta> = {
  "OTHH": {
    "icao": "OTHH",
    "tier": "HUB",
    "city": "Doha",
    "country": "QA",
    "lat": 25.2731,
    "lon": 51.6081
  },
  "CYUL": {
    "icao": "CYUL",
    "tier": "MAJOR",
    "city": "Montréal",
    "country": "CA",
    "lat": 45.4678,
    "lon": -73.7423
  },
  "EBLG": {
    "icao": "EBLG",
    "tier": "MAJOR",
    "city": "Liège",
    "country": "BE",
    "lat": 50.6386,
    "lon": 5.4439
  },
  "EDDF": {
    "icao": "EDDF",
    "tier": "MAJOR",
    "city": "Frankfurt",
    "country": "DE",
    "lat": 50.0267,
    "lon": 8.5584
  },
  "EGLL": {
    "icao": "EGLL",
    "tier": "MAJOR",
    "city": "London Heathrow",
    "country": "GB",
    "lat": 51.4707,
    "lon": -0.4599
  },
  "EGSS": {
    "icao": "EGSS",
    "tier": "MAJOR",
    "city": "London Stansted",
    "country": "GB",
    "lat": 51.885,
    "lon": 0.235
  },
  "EHAM": {
    "icao": "EHAM",
    "tier": "MAJOR",
    "city": "Amsterdam",
    "country": "NL",
    "lat": 52.3086,
    "lon": 4.7639
  },
  "ELLX": {
    "icao": "ELLX",
    "tier": "MAJOR",
    "city": "Luxembourg",
    "country": "LU",
    "lat": 49.6268,
    "lon": 6.2121
  },
  "ENGM": {
    "icao": "ENGM",
    "tier": "MAJOR",
    "city": "Oslo (Gardermoen)",
    "country": "NO",
    "lat": 60.1939,
    "lon": 11.1004
  },
  "KDFW": {
    "icao": "KDFW",
    "tier": "MAJOR",
    "city": "Dallas-Fort Worth",
    "country": "US",
    "lat": 32.8968,
    "lon": -97.038
  },
  "KIAH": {
    "icao": "KIAH",
    "tier": "MAJOR",
    "city": "Houston",
    "country": "US",
    "lat": 29.9844,
    "lon": -95.3414
  },
  "KJFK": {
    "icao": "KJFK",
    "tier": "MAJOR",
    "city": "New York",
    "country": "US",
    "lat": 40.6394,
    "lon": -73.7793
  },
  "KLAX": {
    "icao": "KLAX",
    "tier": "MAJOR",
    "city": "Los Angeles",
    "country": "US",
    "lat": 33.9425,
    "lon": -118.408
  },
  "KMIA": {
    "icao": "KMIA",
    "tier": "MAJOR",
    "city": "Miami",
    "country": "US",
    "lat": 25.796,
    "lon": -80.2898
  },
  "KORD": {
    "icao": "KORD",
    "tier": "MAJOR",
    "city": "Chicago",
    "country": "US",
    "lat": 41.9786,
    "lon": -87.9048
  },
  "KPAE": {
    "icao": "KPAE",
    "tier": "MAJOR",
    "city": "Everett / Seattle",
    "country": "US",
    "lat": 47.9063,
    "lon": -122.282
  },
  "LEMD": {
    "icao": "LEMD",
    "tier": "MAJOR",
    "city": "Madrid",
    "country": "ES",
    "lat": 40.4934,
    "lon": -3.5722
  },
  "LFPG": {
    "icao": "LFPG",
    "tier": "MAJOR",
    "city": "Paris CDG",
    "country": "FR",
    "lat": 49.009,
    "lon": 2.5541
  },
  "LIMC": {
    "icao": "LIMC",
    "tier": "MAJOR",
    "city": "Milan Malpensa",
    "country": "IT",
    "lat": 45.6306,
    "lon": 8.7281
  },
  "MMMX": {
    "icao": "MMMX",
    "tier": "MAJOR",
    "city": "Mexico City",
    "country": "MX",
    "lat": 19.4358,
    "lon": -99.0703
  },
  "OMDB": {
    "icao": "OMDB",
    "tier": "MAJOR",
    "city": "Dubai",
    "country": "AE",
    "lat": 25.2498,
    "lon": 55.371
  },
  "RJAA": {
    "icao": "RJAA",
    "tier": "MAJOR",
    "city": "Tokyo Narita",
    "country": "JP",
    "lat": 35.7686,
    "lon": 140.3887
  },
  "RKSI": {
    "icao": "RKSI",
    "tier": "MAJOR",
    "city": "Seoul Incheon",
    "country": "KR",
    "lat": 37.4691,
    "lon": 126.451
  },
  "SBGR": {
    "icao": "SBGR",
    "tier": "MAJOR",
    "city": "São Paulo",
    "country": "BR",
    "lat": -23.4313,
    "lon": -46.47
  },
  "VABB": {
    "icao": "VABB",
    "tier": "MAJOR",
    "city": "Mumbai",
    "country": "IN",
    "lat": 19.0887,
    "lon": 72.8679
  },
  "VHHH": {
    "icao": "VHHH",
    "tier": "MAJOR",
    "city": "Hong Kong",
    "country": "HK",
    "lat": 22.3118,
    "lon": 113.9149
  },
  "VTBS": {
    "icao": "VTBS",
    "tier": "MAJOR",
    "city": "Bangkok",
    "country": "TH",
    "lat": 13.6811,
    "lon": 100.747
  },
  "WSSS": {
    "icao": "WSSS",
    "tier": "MAJOR",
    "city": "Singapore",
    "country": "SG",
    "lat": 1.3502,
    "lon": 103.994
  },
  "YMML": {
    "icao": "YMML",
    "tier": "MAJOR",
    "city": "Melbourne",
    "country": "AU",
    "lat": -37.6707,
    "lon": 144.8379
  },
  "YSSY": {
    "icao": "YSSY",
    "tier": "MAJOR",
    "city": "Sydney (Mascot)",
    "country": "AU",
    "lat": -33.9461,
    "lon": 151.177
  },
  "ZBAA": {
    "icao": "ZBAA",
    "tier": "MAJOR",
    "city": "Beijing",
    "country": "CN",
    "lat": 40.0773,
    "lon": 116.5967
  },
  "ZSPD": {
    "icao": "ZSPD",
    "tier": "MAJOR",
    "city": "Shanghai Pudong",
    "country": "CN",
    "lat": 31.1434,
    "lon": 121.805
  },
  "DNMM": {
    "icao": "DNMM",
    "tier": "SPOKE",
    "city": "Lagos",
    "country": "NG",
    "lat": 6.5774,
    "lon": 3.3212
  },
  "EGBB": {
    "icao": "EGBB",
    "tier": "SPOKE",
    "city": "Birmingham",
    "country": "GB",
    "lat": 52.4539,
    "lon": -1.748
  },
  "EGNX": {
    "icao": "EGNX",
    "tier": "SPOKE",
    "city": "East Midlands",
    "country": "GB",
    "lat": 52.8311,
    "lon": -1.3281
  },
  "FAOR": {
    "icao": "FAOR",
    "tier": "SPOKE",
    "city": "Johannesburg",
    "country": "ZA",
    "lat": -26.1401,
    "lon": 28.2468
  },
  "HAAB": {
    "icao": "HAAB",
    "tier": "SPOKE",
    "city": "Addis Ababa",
    "country": "ET",
    "lat": 8.9779,
    "lon": 38.7993
  },
  "HECA": {
    "icao": "HECA",
    "tier": "SPOKE",
    "city": "Cairo",
    "country": "EG",
    "lat": 30.1115,
    "lon": 31.3967
  },
  "HKJK": {
    "icao": "HKJK",
    "tier": "SPOKE",
    "city": "Nairobi",
    "country": "KE",
    "lat": -1.3189,
    "lon": 36.9282
  },
  "KLAS": {
    "icao": "KLAS",
    "tier": "SPOKE",
    "city": "Las Vegas",
    "country": "US",
    "lat": 36.0834,
    "lon": -115.1518
  },
  "KSTL": {
    "icao": "KSTL",
    "tier": "SPOKE",
    "city": "St Louis",
    "country": "US",
    "lat": 38.7487,
    "lon": -90.37
  },
  "LEBL": {
    "icao": "LEBL",
    "tier": "SPOKE",
    "city": "Barcelona",
    "country": "ES",
    "lat": 41.2971,
    "lon": 2.0785
  },
  "LFBO": {
    "icao": "LFBO",
    "tier": "SPOKE",
    "city": "Toulouse/Blagnac",
    "country": "FR",
    "lat": 43.6291,
    "lon": 1.3638
  },
  "LFMN": {
    "icao": "LFMN",
    "tier": "SPOKE",
    "city": "Nice, Alpes-Maritimes",
    "country": "FR",
    "lat": 43.6584,
    "lon": 7.2159
  },
  "LGAV": {
    "icao": "LGAV",
    "tier": "SPOKE",
    "city": "Spata-Artemida",
    "country": "GR",
    "lat": 37.9364,
    "lon": 23.9445
  },
  "LHBP": {
    "icao": "LHBP",
    "tier": "SPOKE",
    "city": "Budapest",
    "country": "HU",
    "lat": 47.4302,
    "lon": 19.2624
  },
  "LIPO": {
    "icao": "LIPO",
    "tier": "SPOKE",
    "city": "Brescia",
    "country": "IT",
    "lat": 45.4289,
    "lon": 10.3306
  },
  "LKPR": {
    "icao": "LKPR",
    "tier": "SPOKE",
    "city": "Prague",
    "country": "CZ",
    "lat": 50.1009,
    "lon": 14.2599
  },
  "LOWW": {
    "icao": "LOWW",
    "tier": "SPOKE",
    "city": "Vienna",
    "country": "AT",
    "lat": 48.1103,
    "lon": 16.5697
  },
  "OEJN": {
    "icao": "OEJN",
    "tier": "SPOKE",
    "city": "Jeddah",
    "country": "SA",
    "lat": 21.6802,
    "lon": 39.1574
  },
  "OERK": {
    "icao": "OERK",
    "tier": "SPOKE",
    "city": "Riyadh",
    "country": "SA",
    "lat": 24.9576,
    "lon": 46.6988
  },
  "OKKK": {
    "icao": "OKKK",
    "tier": "SPOKE",
    "city": "Kuwait City",
    "country": "KW",
    "lat": 29.2245,
    "lon": 47.9698
  },
  "OMAA": {
    "icao": "OMAA",
    "tier": "SPOKE",
    "city": "Abu Dhabi",
    "country": "AE",
    "lat": 24.441,
    "lon": 54.6492
  },
  "OOMS": {
    "icao": "OOMS",
    "tier": "SPOKE",
    "city": "Muscat/Seeb",
    "country": "OM",
    "lat": 23.6002,
    "lon": 58.2853
  },
  "OPIS": {
    "icao": "OPIS",
    "tier": "SPOKE",
    "city": "Attock",
    "country": "PK",
    "lat": 33.549,
    "lon": 72.8257
  },
  "OPKC": {
    "icao": "OPKC",
    "tier": "SPOKE",
    "city": "Karachi",
    "country": "PK",
    "lat": 24.9065,
    "lon": 67.1608
  },
  "RJBB": {
    "icao": "RJBB",
    "tier": "SPOKE",
    "city": "Osaka Kansai",
    "country": "JP",
    "lat": 34.4273,
    "lon": 135.244
  },
  "SCEL": {
    "icao": "SCEL",
    "tier": "SPOKE",
    "city": "Santiago",
    "country": "CL",
    "lat": -33.393,
    "lon": -70.7858
  },
  "SEQM": {
    "icao": "SEQM",
    "tier": "SPOKE",
    "city": "Quito",
    "country": "EC",
    "lat": -0.1254,
    "lon": -78.3543
  },
  "UBBB": {
    "icao": "UBBB",
    "tier": "SPOKE",
    "city": "Baku",
    "country": "AZ",
    "lat": 40.4728,
    "lon": 50.0509
  }
};

const LIVE_AIRPORT_META: Record<string, CargoAirportMeta> = {};

/** Merge live backend `/api/cargo/airports/meta` rows into the lookup cache (overrides static snapshot). */
export function registerCargoAirportMeta(items: CargoAirportMeta[]): void {
  for (const item of items) {
    if (!item?.icao) continue;
    LIVE_AIRPORT_META[item.icao.toUpperCase()] = {
      ...item,
      icao: item.icao.toUpperCase(),
      country: (item.country || "").toUpperCase(),
    };
  }
}

export const CARGO_AIRPORT_LIST: CargoAirportMeta[] = Object.values(CARGO_AIRPORTS);

export function getCargoAirportMeta(icao: string): CargoAirportMeta | null {
  const key = icao.toUpperCase();
  return LIVE_AIRPORT_META[key] ?? CARGO_AIRPORTS[key] ?? null;
}

/** Returns a crisp PNG country flag URL (`flagcdn.com`) for a known cargo airport ICAO. */
export function getCargoFlagUrl(icao: string): string | null {
  const code = getCargoAirportMeta(icao)?.country?.trim().toLowerCase();
  if (!code || code.length !== 2) return null;
  return `https://flagcdn.com/w40/${code}.png`;
}
