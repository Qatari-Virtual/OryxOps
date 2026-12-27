/** Top-down silhouettes, nose up, told apart by size, body width and engines. */
export type AircraftKind = "private" | "narrow" | "wide" | "tri" | "quad";

export function aircraftKind(icao: string | null): AircraftKind {
  const code = (icao ?? "").toUpperCase();
  if (/^(A38|A34|B74)/.test(code)) return "quad";
  if (/^(MD1|DC10)/.test(code)) return "tri";
  if (/^(CL|GL|E55)/.test(code)) return "private";
  if (/^(A31|A32|A2\dN|B73|B3\dM|BCS|E\d|CRJ|B75)/.test(code)) return "narrow";
  return "wide";
}

/** Pixel size on the map. */
export const KIND_SIZE: Record<AircraftKind, number> = { private: 14, narrow: 17, wide: 21, tri: 22, quad: 25 };

/** An engine pod, ahead of the wing so that it can be counted. */
const pod = (x: number, y: number, width: number, length: number) => {
  const r = width / 2;
  return `M${x - r} ${y + r}a${r} ${r} 0 0 1 ${width} 0v${length - width}a${r} ${r} 0 0 1 ${-width} 0Z`;
};

/** A fuselage from nose to tail, with swept wings and tailplane. */
const airframe = (nose: number, body: number, tip: number) => {
  const r = body / 2;
  const [left, right] = [16 - r, 16 + r];
  return [
    `M${left} ${nose + r}a${r} ${r} 0 0 1 ${body} 0V29a${r} ${r} 0 0 1 ${-body} 0Z`,
    `M${left} 13L${tip} 21.5V23.5L${left} 20ZM${right} 13L${32 - tip} 21.5V23.5L${right} 20Z`,
    `M${left} 25L10 29.5V31L${left} 29.5ZM${right} 25L22 29.5V31L${right} 29.5Z`,
  ];
};

const SHAPES: Record<AircraftKind, string[]> = {
  // engines at the tail
  private: [...airframe(7, 2.6, 6), pod(12.9, 21, 2, 5), pod(19.1, 21, 2, 5)],
  narrow: [...airframe(6.5, 3, 3), pod(10, 14.5, 2.4, 5), pod(22, 14.5, 2.4, 5)],
  wide: [...airframe(5.5, 4.2, 1), pod(8.8, 14.4, 3, 5.5), pod(23.2, 14.4, 3, 5.5)],
  tri: [...airframe(5.5, 4.2, 1), pod(8.8, 14.4, 3, 5.5), pod(23.2, 14.4, 3, 5.5), pod(16, 21, 5.4, 8)],
  quad: [...airframe(5.5, 4.2, 0.5), pod(9.5, 14.2, 2.4, 5), pod(22.5, 14.2, 2.4, 5), pod(4.5, 17.5, 2.4, 5), pod(27.5, 17.5, 2.4, 5)],
};

export function AircraftGlyph({ kind, size, turn = 0 }: { kind: AircraftKind; size: number; turn?: number }) {
  return (
    <svg
      data-kind={kind}
      width={size}
      height={size}
      viewBox="0 2 32 32"
      fill="currentColor"
      aria-hidden="true"
      style={turn ? { transform: `rotate(${turn}deg)` } : undefined}
    >
      {SHAPES[kind].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
