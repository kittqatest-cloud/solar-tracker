// The total solar eclipse of 2 August 2027 and the pass of Apophis on 13 April 2029.
// Positions as seen from the Earth's centre: NASA/JPL Horizons.
import { DEG, type Vec3 } from "./orbit";
import type { Place } from "./skyMath";

export const JD_ECLIPSE = 2461619.7916666665; // 7:00 UT
export const JD_APOPHIS = 2462240; // 12:00 UT

/** 2027-08-02, every 30 min from JD_ECLIPSE: right ascension, declination (degrees, equator of date), distance (km). */
export const MOON: number[][] = [
  [130.467019, 18.590993, 357360.0],
  [130.781457, 18.480741, 357362.0],
  [131.095487, 18.369971, 357364.0],
  [131.409109, 18.258689, 357368.0],
  [131.722323, 18.146898, 357372.0],
  [132.035127, 18.034604, 357377.0],
  [132.347523, 17.921811, 357383.0],
  [132.65951, 17.808524, 357389.0],
  [132.971087, 17.694747, 357397.0],
  [133.282256, 17.580485, 357405.0],
  [133.593015, 17.465743, 357414.0],
  [133.903365, 17.350525, 357425.0],
  [134.213306, 17.234836, 357435.0],
];
/** the same moments: right ascension, declination (degrees, equator of date), distance (km). */
export const SUN: number[][] = [
  [132.236428, 17.794693, 151831070.0],
  [132.256609, 17.789359, 151830672.0],
  [132.276789, 17.784024, 151830274.0],
  [132.296967, 17.778687, 151829875.0],
  [132.317145, 17.773347, 151829475.0],
  [132.337321, 17.768006, 151829076.0],
  [132.357496, 17.762662, 151828676.0],
  [132.37767, 17.757316, 151828276.0],
  [132.397843, 17.751968, 151827875.0],
  [132.418015, 17.746618, 151827474.0],
  [132.438186, 17.741266, 151827072.0],
  [132.458356, 17.735912, 151826670.0],
  [132.478524, 17.730556, 151826268.0],
];
/** 2029-04-13, every 20 min from JD_APOPHIS: right ascension, declination (degrees, equator of date), distance (km). */
export const APOPHIS: number[][] = [
  [202.474834, -25.164878, 224852.0],
  [202.101509, -24.958098, 217641.0],
  [201.703982, -24.736117, 210430.0],
  [201.279813, -24.497217, 203218.0],
  [200.826222, -24.239419, 196006.0],
  [200.340028, -23.960423, 188794.0],
  [199.817578, -23.657552, 181583.0],
  [199.254649, -23.327666, 174374.0],
  [198.646343, -22.96706, 167167.0],
  [197.986938, -22.571341, 159965.0],
  [197.269718, -22.135255, 152768.0],
  [196.486741, -21.652483, 145579.0],
  [195.628555, -21.115358, 138400.0],
  [194.683825, -20.514504, 131235.0],
  [193.63885, -19.838356, 124087.0],
  [192.47692, -19.072514, 116962.0],
  [191.17747, -18.19888, 109867.0],
  [189.714929, -17.194472, 102811.0],
  [188.057161, -16.029826, 95806.0],
  [186.16331, -14.666796, 88870.0],
  [183.980807, -13.055599, 82026.0],
  [181.441172, -11.130915, 75305.0],
  [178.454115, -8.807081, 68752.0],
  [174.899342, -5.973108, 62434.0],
  [170.615507, -2.490231, 56443.0],
  [165.38668, 1.800318, 50913.0],
  [158.930045, 7.041422, 46037.0],
  [150.898771, 13.265027, 42070.0],
  [140.938395, 20.217145, 39318.0],
  [128.868594, 27.18619, 38069.0],
  [115.022495, 33.106926, 38483.0],
  [100.491232, 37.106926, 40505.0],
  [86.766116, 39.033091, 43897.0],
  [74.93068, 39.365251, 48349.0],
  [65.293377, 38.745621, 53576.0],
  [57.637627, 37.668933, 59353.0],
  [51.575123, 36.431743, 65520.0],
  [46.735116, 35.187826, 71964.0],
  [42.820919, 34.00811, 78606.0],
  [39.610031, 32.920156, 85392.0],
  [36.939038, 31.930214, 92285.0],
  [34.688064, 31.034722, 99257.0],
  [32.768484, 30.226076, 106289.0],
  [31.11399, 29.49544, 113365.0],
  [29.674313, 28.834066, 120476.0],
  [28.410823, 28.233857, 127613.0],
  [27.293437, 27.687572, 134770.0],
  [26.298441, 27.188844, 141943.0],
  [25.406916, 26.732129, 149127.0],
  [24.603607, 26.312618, 156320.0],
  [23.87609, 25.926145, 163520.0],
  [23.214149, 25.569103, 170724.0],
  [22.609315, 25.23836, 177933.0],
  [22.054508, 24.931191, 185143.0],
  [21.543768, 24.645221, 192355.0],
  [21.072043, 24.378371, 199567.0],
  [20.635021, 24.128818, 206780.0],
  [20.229004, 23.894957, 213992.0],
  [19.8508, 23.675371, 221204.0],
  [19.49764, 23.468805, 228415.0],
  [19.167113, 23.274144, 235625.0],
];

const EARTH_KM = 6378.137, SUN_KM = 696_000, MOON_KM = 1737.4;

const table = new Map<number[][], Vec3[]>();
/** Position between the listed moments, km, equator of date (a cubic through the four nearest rows). */
export function between(rows: number[][], start: number, step: number, jd: number): Vec3 {
  let p = table.get(rows);
  if (!p) {
    p = rows.map(([ra, dec, r]) => [r * Math.cos(dec * DEG) * Math.cos(ra * DEG), r * Math.cos(dec * DEG) * Math.sin(ra * DEG), r * Math.sin(dec * DEG)] as Vec3);
    table.set(rows, p);
  }
  const x = (jd - start) / step, i = Math.min(p.length - 4, Math.max(0, Math.floor(x) - 1)), t = x - i;
  const w = [-((t - 1) * (t - 2) * (t - 3)) / 6, (t * (t - 2) * (t - 3)) / 2, -(t * (t - 1) * (t - 3)) / 2, (t * (t - 1) * (t - 2)) / 6];
  return [0, 1, 2].map((k) => w.reduce((s, q, n) => s + q * p![i + n][k], 0)) as Vec3;
}
export const moonAt = (jd: number) => between(MOON, JD_ECLIPSE, 1 / 48, jd);
export const sunAt = (jd: number) => between(SUN, JD_ECLIPSE, 1 / 48, jd);
export const apophisAt = (jd: number) => between(APOPHIS, JD_APOPHIS, 1 / 72, jd);

/** Greenwich sidereal time, radians (equinox of date). */
export function greenwich(jd: number): number {
  const d = jd - 2_451_545, t = d / 36525;
  return ((280.46061837 + 360.98564736629 * d + 0.000387933 * t * t) % 360) * DEG;
}
/** From the equator of date to axes fixed to the Earth: x to 0°, y to 90° E, z to the north pole. */
export function toGround(v: Vec3, jd: number): Vec3 {
  const g = greenwich(jd), c = Math.cos(g), s = Math.sin(g);
  return [c * v[0] + s * v[1], -s * v[0] + c * v[1], v[2]];
}
const place3 = (p: Place): Vec3 => {
  const f = p.lat * DEG, l = p.lon * DEG, e2 = 0.00669438, n = EARTH_KM / Math.sqrt(1 - e2 * Math.sin(f) ** 2);
  return [n * Math.cos(f) * Math.cos(l), n * Math.cos(f) * Math.sin(l), n * (1 - e2) * Math.sin(f)];
};
/** East, north, up at a place. */
function enu(v: Vec3, p: Place): Vec3 {
  const f = p.lat * DEG, l = p.lon * DEG, cf = Math.cos(f), sf = Math.sin(f), cl = Math.cos(l), sl = Math.sin(l);
  return [-sl * v[0] + cl * v[1], -sf * cl * v[0] - sf * sl * v[1] + cf * v[2], cf * cl * v[0] + cf * sl * v[1] + sf * v[2]];
}
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const angles = (v: Vec3) => ({ alt: Math.asin(v[2] / Math.hypot(...v)) / DEG, az: (Math.atan2(v[0], v[1]) / DEG + 360) % 360 });

export interface EclipseView {
  alt: number; az: number; // the Sun, degrees
  x: number; y: number; // the Moon's centre from the Sun's: to the right and up, in Sun radii
  ratio: number; // Moon's apparent size to the Sun's
  cover: number; // hidden share of the Sun's disc, 0..1
}
/** What an observer sees at the moment. */
export function eclipseFrom(p: Place, jd: number): EclipseView {
  const o = place3(p), s = enu(minus(toGround(sunAt(jd), jd), o), p), m = enu(minus(toGround(moonAt(jd), jd), o), p);
  const ds = Math.hypot(...s), dm = Math.hypot(...m), rs = Math.asin(SUN_KM / ds), rm = Math.asin(MOON_KM / dm), a = angles(s);
  const az = a.az * DEG, al = a.alt * DEG, right: Vec3 = [Math.cos(az), -Math.sin(az), 0], up: Vec3 = [-Math.sin(az) * Math.sin(al), -Math.cos(az) * Math.sin(al), Math.cos(al)];
  const dot = (u: Vec3) => (m[0] * u[0] + m[1] * u[1] + m[2] * u[2]) / dm;
  const x = dot(right) / rs, y = dot(up) / rs, ratio = rm / rs;
  return { ...a, x, y, ratio, cover: overlap(Math.hypot(x, y), ratio) };
}
/** Share of a unit disc hidden by a disc of radius k whose centre is d away. */
export function overlap(d: number, k: number): number {
  if (d >= 1 + k) return 0;
  if (d <= Math.abs(1 - k)) return k >= 1 ? 1 : k * k;
  const a = Math.acos((d * d + 1 - k * k) / (2 * d)), b = Math.acos((d * d + k * k - 1) / (2 * d * k));
  return (a - Math.sin(2 * a) / 2 + k * k * (b - Math.sin(2 * b) / 2)) / Math.PI;
}

export interface Circumstances { first: number; last: number; best: number; cover: number; total: [number, number] | null }
/** When the eclipse begins, peaks and ends at a place; null if the Sun stays whole or is down. */
export function circumstances(p: Place): Circumstances | null {
  const at = (jd: number) => eclipseFrom(p, jd), sec = 1 / 86400;
  let first = 0, last = 0, best = 0, cover = 0, near = 9;
  for (let jd = JD_ECLIPSE; jd <= JD_ECLIPSE + 0.25; jd += 15 * sec) {
    const v = at(jd);
    if (v.alt < 0 || v.cover <= 0) continue;
    first ||= jd;
    last = jd;
    const d = Math.hypot(v.x, v.y);
    if (d < near) { near = d; best = jd; cover = v.cover; }
  }
  if (!first) return null;
  let total: [number, number] | null = null;
  for (let jd = best - 260 * sec; jd <= best + 260 * sec; jd += sec) if (at(jd).cover >= 1) total = [total?.[0] ?? jd, jd];
  return { first, last, best, cover: total ? 1 : cover, total };
}

/** Where the middle of the Moon's shadow touches the ground (unit vector, Earth axes), or null. */
export function shadowCentre(jd: number): Vec3 | null {
  const m = toGround(moonAt(jd), jd), s = toGround(sunAt(jd), jd), d = minus(m, s), l = Math.hypot(...d);
  const f = 1 / 0.99664719, q: Vec3 = [m[0] / EARTH_KM, m[1] / EARTH_KM, (m[2] * f) / EARTH_KM], u: Vec3 = [d[0] / l, d[1] / l, (d[2] * f) / l]; // the flattened Earth drawn out into a ball
  const a = u[0] ** 2 + u[1] ** 2 + u[2] ** 2, b = q[0] * u[0] + q[1] * u[1] + q[2] * u[2], c = q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - 1, disc = b * b - a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / a, r: Vec3 = [q[0] + t * u[0], q[1] + t * u[1], q[2] + t * u[2]];
  return r;
}

/** Apophis over a place: height and direction, degrees, and distance from there, km. */
export function apophisFrom(p: Place, jd: number): { alt: number; az: number; km: number } {
  const v = enu(minus(toGround(apophisAt(jd), jd), place3(p)), p);
  return { ...angles(v), km: Math.hypot(...v) };
}
export const APOPHIS_BEST = (() => {
  let best = JD_APOPHIS, km = Infinity;
  for (let jd = JD_APOPHIS + 0.3; jd < JD_APOPHIS + 0.5; jd += 1 / 8640) { const r = Math.hypot(...apophisAt(jd)); if (r < km) { km = r; best = jd; } }
  return { jd: best, km };
})();
