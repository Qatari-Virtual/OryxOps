import type { Point } from "@/store/api/fleetApi";

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const degrees = (value: number) => (value * 180) / Math.PI;

/** Angle between two points, in radians. */
function angle([lon1, lat1]: Point, [lon2, lat2]: Point): number {
  const h =
    Math.sin(radians(lat2 - lat1) / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(radians(lon2 - lon1) / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const nauticalMiles = (from: Point, to: Point): number => angle(from, to) * 3440;

/** Longitudes past 180 rather than jumping, so a line takes the short way round. */
export function unwrap(line: Point[]): Point[] {
  const out: Point[] = [];
  for (const [lon, lat] of line) {
    const previous = out.length ? out[out.length - 1][0] : lon;
    out.push([lon + Math.round((previous - lon) / 360) * 360, lat]);
  }
  return out;
}

export function greatCircle(from: Point, to: Point): Point[] {
  const distance = angle(from, to);
  if (distance < 1e-6) return [from, to];
  const [lon1, lat1, lon2, lat2] = [...from, ...to].map(radians);
  const steps = Math.max(2, Math.ceil(degrees(distance) / 2));
  const line: Point[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const a = Math.sin((1 - step / steps) * distance) / Math.sin(distance);
    const b = Math.sin((step / steps) * distance) / Math.sin(distance);
    const x = a * Math.cos(lat1) * Math.cos(lon1) + b * Math.cos(lat2) * Math.cos(lon2);
    const y = a * Math.cos(lat1) * Math.sin(lon1) + b * Math.cos(lat2) * Math.sin(lon2);
    const z = a * Math.sin(lat1) + b * Math.sin(lat2);
    line.push([degrees(Math.atan2(y, x)), degrees(Math.atan2(z, Math.hypot(x, y)))]);
  }
  line[0] = from;
  return unwrap(line);
}

/** From the position on, along the leg of the plan the aircraft is nearest to. */
export function remaining(plan: Point[], position: Point): Point[] {
  let next = 0;
  let detour = Infinity;
  for (let index = 1; index < plan.length; index += 1) {
    const extra =
      angle(plan[index - 1], position) + angle(position, plan[index]) - angle(plan[index - 1], plan[index]);
    if (extra < detour) [next, detour] = [index, extra];
  }
  return [position, ...plan.slice(next)];
}
