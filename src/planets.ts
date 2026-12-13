// Planet positions from JPL "Approximate Positions of the Planets"
// (E. M. Standish, Keplerian elements and rates, valid 1800-2050 AD).
import { DEG, type Elements, positionAt, type Vec3 } from "./orbit";

interface PlanetDef {
  id: string;
  name: string; // Russian UI label
  color: number;
  radiusKm: number;
  // a, e, I, L, long.peri, long.node at J2000 and rates per Julian century
  el: [number, number, number, number, number, number];
  rate: [number, number, number, number, number, number];
}

export const PLANETS: PlanetDef[] = [
  { id: "mercury", name: "Меркурий", color: 0xb5a89a, radiusKm: 2440,
    el: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593],
    rate: [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081] },
  { id: "venus", name: "Венера", color: 0xe8cf8f, radiusKm: 6052,
    el: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255],
    rate: [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418] },
  { id: "earth", name: "Земля", color: 0x4f9dff, radiusKm: 6371,
    el: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0],
    rate: [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0] },
  { id: "mars", name: "Марс", color: 0xe0643c, radiusKm: 3390,
    el: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    rate: [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343] },
  { id: "jupiter", name: "Юпитер", color: 0xd9b48a, radiusKm: 69911,
    el: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
    rate: [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106] },
  { id: "saturn", name: "Сатурн", color: 0xead7a0, radiusKm: 58232,
    el: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
    rate: [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794] },
  { id: "uranus", name: "Уран", color: 0x9fe3e8, radiusKm: 25362,
    el: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503],
    rate: [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589] },
  { id: "neptune", name: "Нептун", color: 0x5b7cff, radiusKm: 24622,
    el: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
    rate: [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664] },
];

export type Planet = PlanetDef;

/** Osculating-style elements of a planet at a given JD (mean anomaly at that same JD). */
export function planetElements(p: PlanetDef, jd: number): Elements {
  const t = (jd - 2_451_545.0) / 36_525;
  const v = p.el.map((x, k) => x + p.rate[k] * t);
  const [a, e, inc, meanLong, longPeri, node] = v;
  return {
    a,
    e,
    i: inc * DEG,
    node: node * DEG,
    peri: (longPeri - node) * DEG,
    m0: (meanLong - longPeri) * DEG,
    epoch: jd,
  };
}

export function planetPosition(p: PlanetDef, jd: number, out?: Vec3): Vec3 {
  return positionAt(planetElements(p, jd), jd, out);
}
