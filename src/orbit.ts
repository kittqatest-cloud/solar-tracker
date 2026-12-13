// Two-body orbital mechanics in the heliocentric ecliptic J2000 frame.
// Units: AU, days, radians. The same math runs in the GPU shader (asteroids.ts).

export const K_GAUSS = 0.01720209895; // rad/day for a in AU
export const AU_KM = 149_597_870.7;
export const LD_AU = 384_400 / AU_KM; // one lunar distance in AU
export const TWO_PI = Math.PI * 2;
export const DEG = Math.PI / 180;

export interface Elements {
  a: number; // semi-major axis, AU
  e: number; // eccentricity (< 1)
  i: number; // inclination, rad
  node: number; // longitude of ascending node, rad
  peri: number; // argument of perihelion, rad
  m0: number; // mean anomaly at epoch, rad
  epoch: number; // JD (TDB)
}

export type Vec3 = [number, number, number];

export function jdFromDate(date: Date): number {
  return date.getTime() / 86_400_000 + 2_440_587.5;
}

export function dateFromJd(jd: number): Date {
  return new Date((jd - 2_440_587.5) * 86_400_000);
}

export function meanMotion(a: number): number {
  return K_GAUSS / (a * Math.sqrt(a));
}

export function periodDays(a: number): number {
  return TWO_PI / meanMotion(a);
}

/** Solve Kepler's equation M = E - e sin E for E (elliptic orbits). */
export function solveKepler(m: number, e: number): number {
  let mm = m % TWO_PI;
  if (mm < 0) mm += TWO_PI;
  let ea = e < 0.8 ? mm : Math.PI;
  for (let k = 0; k < 30; k++) {
    const d = (ea - e * Math.sin(ea) - mm) / (1 - e * Math.cos(ea));
    ea -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return ea;
}

/** Position from elements and eccentric anomaly. */
export function positionFromE(el: Elements, ea: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const { a, e, i, node, peri } = el;
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(ea / 2), Math.sqrt(1 - e) * Math.cos(ea / 2));
  const r = a * (1 - e * Math.cos(ea));
  const u = peri + nu;
  const cu = Math.cos(u), su = Math.sin(u);
  const cn = Math.cos(node), sn = Math.sin(node);
  const ci = Math.cos(i), si = Math.sin(i);
  out[0] = r * (cn * cu - sn * su * ci);
  out[1] = r * (sn * cu + cn * su * ci);
  out[2] = r * (su * si);
  return out;
}

export function positionAt(el: Elements, jd: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const m = el.m0 + meanMotion(el.a) * (jd - el.epoch);
  return positionFromE(el, solveKepler(m, el.e), out);
}

/** Points along the whole orbit, evenly spaced in eccentric anomaly. */
export function orbitPath(el: Elements, segments = 256): Vec3[] {
  const pts: Vec3[] = [];
  for (let k = 0; k <= segments; k++) pts.push(positionFromE(el, (k / segments) * TWO_PI));
  return pts;
}

export function distance(p: Vec3, q: Vec3): number {
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** Diameter range in km from absolute magnitude H for albedo 0.25..0.05. */
export function diameterFromH(h: number): [number, number] {
  const d = (p: number) => (1329 / Math.sqrt(p)) * 10 ** (-h / 5);
  return [d(0.25), d(0.05)];
}
