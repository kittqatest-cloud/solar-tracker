// Planets of other stars found by the shadow they cast: real parameters, simulated light curves.
export interface Target {
  id: string; name: string; star: string;
  temp: number; // of the star, K
  rs: number; ms: number; lum: number; // star radius, mass and brightness, Sun = 1
  period: number; // days
  rp: number; // planet radius, Earth = 1
  hours: number; // length of a transit
  window: number; // how many periods the chart shows
  noise: number; // share of the dip
  zone: "hot" | "good" | "cold";
  kind: "hotjupiter" | "eyeball" | "superearth" | "jupiter";
  size: string; truth: string;
}
export const TARGETS: Target[] = [
  { id: "hd209458b", name: "HD 209458 b", star: "HD 209458 в созвездии Пегаса, 157 световых лет", temp: 6090, rs: 1.155, ms: 1.13, lum: 1.77, period: 3.5247, rp: 15.2, hours: 3.1, window: 4.3, noise: 0.07, zone: "hot", kind: "hotjupiter",
    size: "газовый гигант больше Юпитера", truth: "Это первая чужая планета, которую увидели по провалам яркости, в 1999 году. Она так близко к звезде, что раскалена до 1200 °C, а её атмосфера улетает в космос длинным хвостом." },
  { id: "trappist1e", name: "TRAPPIST-1 e", star: "TRAPPIST-1 в Водолее, 41 световой год", temp: 2566, rs: 0.119, ms: 0.09, lum: 0.00055, period: 6.101, rp: 0.92, hours: 0.95, window: 4.6, noise: 0.13, zone: "good", kind: "eyeball",
    size: "каменная, почти как Земля", truth: "Звезда маленькая и тусклая, чуть больше Юпитера, поэтому греться можно только совсем рядом с ней. Скорее всего, планета повёрнута к звезде одной стороной: там вечный день, а на другой вечная ночь. Всего у этой звезды семь каменных планет." },
  { id: "kepler452b", name: "Kepler-452 b", star: "Kepler-452 в Лебеде, около 1800 световых лет", temp: 5757, rs: 1.11, ms: 1.04, lum: 1.2, period: 384.84, rp: 1.63, hours: 10.5, window: 3.7, noise: 0.24, zone: "good", kind: "superearth",
    size: "в полтора раза больше Земли", truth: "Год почти как у нас, а звезда почти как Солнце. Но из чего эта планета, неизвестно: такой размер бывает и у каменных миров, и у маленьких газовых. Сигнал очень слабый, и часть учёных до сих пор его перепроверяет." },
  { id: "kepler167e", name: "Kepler-167 e", star: "Kepler-167 в Лебеде, около 1100 световых лет", temp: 4890, rs: 0.75, ms: 0.78, lum: 0.29, period: 1071.2, rp: 10.2, hours: 16, window: 2.6, noise: 0.1, zone: "cold", kind: "jupiter",
    size: "газовый гигант чуть меньше Юпитера", truth: "Год длится почти три земных. За четыре года телескоп «Кеплер» увидел всего два провала! Там около −140 °C, планета очень похожа на наш Юпитер." },
];

const EARTH_IN_SUNS = 1 / 109.1;
export const ratio = (t: Target, rp = t.rp) => (rp * EARTH_IN_SUNS) / t.rs;
/** Distance from the star, AU (Kepler's third law). */
export const orbitAu = (t: Target) => Math.cbrt(t.ms * (t.period / 365.25) ** 2);
/** Rough edges of the zone where water can stay liquid, AU. */
export const waterZone = (t: Target): [number, number] => [Math.sqrt(t.lum / 1.5), Math.sqrt(t.lum / 0.3)];

/** Share of the star hidden by a planet of size k whose centre is z star radii off the middle. */
export function covered(z: number, k: number): number {
  if (z >= 1 + k) return 0;
  if (z <= 1 - k) return k * k;
  const a = Math.acos(Math.min(1, Math.max(-1, (k * k + z * z - 1) / (2 * k * z))));
  const b = Math.acos(Math.min(1, Math.max(-1, (1 - k * k + z * z) / (2 * z))));
  return (k * k * a + b - 0.5 * Math.sqrt(Math.max(0, 4 * z * z - (1 + z * z - k * k) ** 2))) / Math.PI;
}
/** Brightness, 1 = the bare star. `x`: the planet's place across the disc in star radii. The edge of a star is darker. */
export function flux(x: number, k: number, tilt = 0.25): number {
  const z = Math.hypot(x, tilt), u = 0.55, mu = Math.sqrt(Math.max(0, 1 - Math.min(1, z) ** 2));
  return 1 - (covered(z, k) * (1 - u * (1 - mu))) / (1 - u / 3);
}
