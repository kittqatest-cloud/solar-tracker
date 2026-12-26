// The Grand Tour of Voyager 2 as a chain of patched conics in the plane of the ecliptic: the Sun
// alone steers between planets, a planet alone bends the path as the probe flies by. The planets are
// where they really were in 1977-1989 (JPL elements).
import { AU_KM, jdFromDate, K_GAUSS } from "./orbit";
import { PLANETS, planetPosition } from "./planets";

export type V2 = [number, number];
const SUN = K_GAUSS * K_GAUSS; // AU³/day²
export const KMS = AU_KM / 86400; // km/s in one AU/day

export interface Stop { id: string; name: string; into: string; mu: number; radius: number; tolerance: number }
/** `tolerance`: how close (million km) an aim must come for the probe's small engines to do the rest. */
export const STOPS: Stop[] = [
  { id: "jupiter", name: "Юпитер", into: "к Юпитеру", mu: SUN / 1047.35, radius: 71_492 / AU_KM, tolerance: 7 },
  { id: "saturn", name: "Сатурн", into: "к Сатурну", mu: SUN / 3497.9, radius: 60_268 / AU_KM, tolerance: 9 },
  { id: "uranus", name: "Уран", into: "к Урану", mu: SUN / 22_902, radius: 25_559 / AU_KM, tolerance: 25 },
  { id: "neptune", name: "Нептун", into: "к Нептуну", mu: SUN / 19_412, radius: 24_764 / AU_KM, tolerance: 30 },
];
export const LAUNCH_JD = jdFromDate(new Date(Date.UTC(1977, 7, 20, 14, 29)));
const LAUNCH_SPEED = 10.2 / KMS; // left over after climbing out of the Earth's gravity

export function where(id: string, jd: number): V2 {
  const p = planetPosition(PLANETS.find((x) => x.id === id)!, jd);
  return [p[0], p[1]];
}
export function velocityOf(id: string, jd: number): V2 {
  const a = where(id, jd - 0.5), b = where(id, jd + 0.5);
  return [b[0] - a[0], b[1] - a[1]];
}

export interface Craft { jd: number; p: V2; v: V2 }

/** Leaving the Earth: `angle` turns the launch away from the Earth's own direction, radians. */
export function launch(angle: number): Craft {
  const v = velocityOf("earth", LAUNCH_JD), l = Math.hypot(...v), c = Math.cos(angle), s = Math.sin(angle);
  const d: V2 = [v[0] / l, v[1] / l];
  return { jd: LAUNCH_JD, p: where("earth", LAUNCH_JD), v: [v[0] + (d[0] * c - d[1] * s) * LAUNCH_SPEED, v[1] + (d[0] * s + d[1] * c) * LAUNCH_SPEED] };
}

export interface Leg {
  path: number[]; // x, y, jd triples
  arrival: Craft; // at the closest approach to the target
  target: V2; // where the target is then
  miss: number; // million km
}

/** Coast under the Sun's pull past the target's orbit and find the closest approach. */
export function coast(from: Craft, to: Stop): Leg {
  let [x, y] = from.p, [vx, vy] = from.v, jd = from.jd;
  const path = [x, y, jd];
  let best = Infinity, arrival: Craft = from, target: V2 = where(to.id, jd);
  const far = Math.hypot(...target) * 1.12;
  const a = (px: number, py: number): V2 => { const r = Math.hypot(px, py), k = -SUN / (r * r * r); return [px * k, py * k]; };
  let d0 = Infinity;
  for (let k = 0; k < 6000; k++) {
    const r = Math.hypot(x, y), h = Math.min(4, 0.35 * r ** 1.2, Number.isFinite(d0) ? Math.max(0.02, (d0 / Math.hypot(vx, vy)) * 0.12) : 1);
    const [ax, ay] = a(x, y);
    const [bx, by] = a(x + (vx * h) / 2, y + (vy * h) / 2);
    const [cx, cy] = a(x + (vx * h) / 2 + (ax * h * h) / 4, y + (vy * h) / 2 + (ay * h * h) / 4);
    const [dx, dy] = a(x + vx * h + (bx * h * h) / 2, y + vy * h + (by * h * h) / 2);
    x += vx * h + ((ax + bx + cx) * h * h) / 6;
    y += vy * h + ((ay + by + cy) * h * h) / 6;
    vx += ((ax + 2 * bx + 2 * cx + dx) * h) / 6;
    vy += ((ay + 2 * by + 2 * cy + dy) * h) / 6;
    jd += h;
    path.push(x, y, jd);
    const t = where(to.id, jd);
    d0 = Math.hypot(t[0] - x, t[1] - y);
    if (d0 < best) { best = d0; arrival = { jd, p: [x, y], v: [vx, vy] }; target = t; }
    if (Math.hypot(x, y) > far || jd - from.jd > 9000 || (r < 0.5 && k > 50)) break;
  }
  return { path, arrival, target, miss: (best * AU_KM) / 1e6 };
}

export interface Flyby { out: Craft; closest: number; turn: number; before: number; after: number; hit: boolean; speed: number }

/** Bend the path at a planet. `aim`: sideways offset of the approach line, planet radii; positive passes behind the planet. */
export function flyby(at: Craft, stop: Stop, aim: number): Flyby {
  const u = velocityOf(stop.id, at.jd), p = where(stop.id, at.jd);
  const w: V2 = [at.v[0] - u[0], at.v[1] - u[1]], speed = Math.hypot(...w);
  const b = Math.abs(aim) * stop.radius, q = stop.mu / (speed * speed);
  const closest = -q + Math.hypot(q, b);
  // passing behind the planet swings the probe forwards, along the planet's own motion
  const cross = w[0] * u[1] - w[1] * u[0];
  const turn = 2 * Math.atan2(q, b) * Math.sign(aim || 1) * Math.sign(cross || 1);
  const c = Math.cos(turn), s = Math.sin(turn);
  const v: V2 = [u[0] + w[0] * c - w[1] * s, u[1] + w[0] * s + w[1] * c];
  return { out: { jd: at.jd, p, v }, closest: closest / stop.radius, turn, before: Math.hypot(...at.v) * KMS, after: Math.hypot(...v) * KMS, hit: closest < stop.radius, speed };
}
