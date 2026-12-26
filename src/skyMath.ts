// What stands in the sky over a place on Earth: directions, brightness, when it is dark, and when the
// space station flies over lit by the Sun.
import { moonGeocentric } from "./bodies";
import { AU_KM, DEG, type Vec3 } from "./orbit";
import { planetPosition, PLANETS } from "./planets";
import { elementsOf, type Omm, satPosition } from "./satellites";

export interface Place { name: string; lat: number; lon: number; tz?: string }
export const CITIES: Place[] = ([
  ["Киев", 50.45, 30.52, "Europe/Kyiv"], ["Харьков", 49.99, 36.23, "Europe/Kyiv"], ["Одесса", 46.48, 30.73, "Europe/Kyiv"], ["Днепр", 48.46, 35.05, "Europe/Kyiv"], ["Львов", 49.84, 24.03, "Europe/Kyiv"], ["Запорожье", 47.84, 35.14, "Europe/Kyiv"], ["Винница", 49.23, 28.47, "Europe/Kyiv"],
  ["Варшава", 52.23, 21.01, "Europe/Warsaw"], ["Краков", 50.06, 19.94, "Europe/Warsaw"], ["Прага", 50.08, 14.44, "Europe/Prague"], ["Берлин", 52.52, 13.4, "Europe/Berlin"], ["Вена", 48.21, 16.37, "Europe/Vienna"], ["Будапешт", 47.5, 19.04, "Europe/Budapest"], ["Бухарест", 44.43, 26.1, "Europe/Bucharest"], ["Кишинёв", 47.01, 28.86, "Europe/Chisinau"], ["София", 42.7, 23.32, "Europe/Sofia"], ["Белград", 44.79, 20.45, "Europe/Belgrade"], ["Афины", 37.98, 23.73, "Europe/Athens"], ["Лимасол", 34.68, 33.04, "Asia/Nicosia"], ["Рим", 41.9, 12.5, "Europe/Rome"], ["Барселона", 41.39, 2.17, "Europe/Madrid"], ["Мадрид", 40.42, -3.7, "Europe/Madrid"], ["Лиссабон", 38.72, -9.14, "Europe/Lisbon"], ["Париж", 48.86, 2.35, "Europe/Paris"], ["Лондон", 51.51, -0.13, "Europe/London"], ["Стокгольм", 59.33, 18.07, "Europe/Stockholm"], ["Рига", 56.95, 24.11, "Europe/Riga"], ["Вильнюс", 54.69, 25.28, "Europe/Vilnius"], ["Таллин", 59.44, 24.75, "Europe/Tallinn"], ["Минск", 53.9, 27.56, "Europe/Minsk"], ["Москва", 55.76, 37.62, "Europe/Moscow"], ["Стамбул", 41.01, 28.98, "Europe/Istanbul"], ["Тбилиси", 41.72, 44.79, "Asia/Tbilisi"], ["Ереван", 40.18, 44.51, "Asia/Yerevan"], ["Баку", 40.41, 49.87, "Asia/Baku"], ["Алматы", 43.24, 76.89, "Asia/Almaty"], ["Ташкент", 41.3, 69.24, "Asia/Tashkent"], ["Тель-Авив", 32.09, 34.78, "Asia/Jerusalem"], ["Дубай", 25.2, 55.27, "Asia/Dubai"], ["Асунсьон", -25.28, -57.63, "America/Asuncion"], ["Буэнос-Айрес", -34.6, -58.38, "America/Argentina/Buenos_Aires"], ["Нью-Йорк", 40.71, -74.01, "America/New_York"], ["Чикаго", 41.88, -87.63, "America/Chicago"], ["Лос-Анджелес", 34.05, -118.24, "America/Los_Angeles"], ["Торонто", 43.65, -79.38, "America/Toronto"], ["Токио", 35.68, 139.69, "Asia/Tokyo"], ["Сингапур", 1.35, 103.82, "Asia/Singapore"], ["Сидней", -33.87, 151.21, "Australia/Sydney"],
] as [string, number, number, string][]).map(([name, lat, lon, tz]) => ({ name, lat, lon, tz }));

/** The city whose clock this device follows; the nearest by clock offset if its zone is not listed. */
export function guessCity(zone = Intl.DateTimeFormat().resolvedOptions().timeZone): Place {
  const z = zone === "Europe/Kiev" ? "Europe/Kyiv" : zone;
  const lon = -new Date().getTimezoneOffset() / 4;
  return CITIES.find((c) => c.tz === z) ?? CITIES.reduce((a, c) => (Math.abs(c.lon - lon) < Math.abs(a.lon - lon) ? c : a));
}

const OBL = 23.4392911 * DEG;
export type SkyId = "sun" | "moon" | "mercury" | "venus" | "mars" | "jupiter" | "saturn" | "uranus" | "neptune";

/** Local sidereal time, radians, measured from the J2000 equinox so that it fits J2000 coordinates. */
export function sidereal(jd: number, lon: number): number {
  const d = jd - 2_451_545;
  return ((280.46061837 + 360.98564736629 * d - 0.012813 * (d / 365.25) + lon) % 360) * DEG;
}
/** Ecliptic to equatorial, J2000. */
export const toEquator = (p: Vec3): Vec3 => [p[0], p[1] * Math.cos(OBL) - p[2] * Math.sin(OBL), p[1] * Math.sin(OBL) + p[2] * Math.cos(OBL)];

/** East, north and up parts of an equatorial vector. */
export function local(v: Vec3, place: Place, jd: number): Vec3 {
  const t = sidereal(jd, place.lon), f = place.lat * DEG, ct = Math.cos(t), st = Math.sin(t), cf = Math.cos(f), sf = Math.sin(f);
  return [-st * v[0] + ct * v[1], -sf * ct * v[0] - sf * st * v[1] + cf * v[2], cf * ct * v[0] + cf * st * v[1] + sf * v[2]];
}
export interface Spot { alt: number; az: number } // degrees, azimuth from the north through the east
export function spot(enu: Vec3): Spot {
  const r = Math.hypot(...enu);
  return { alt: Math.asin(enu[2] / r) / DEG, az: ((Math.atan2(enu[0], enu[1]) / DEG) + 360) % 360 };
}

/** The place itself, seen from the Earth's centre, km, equatorial. */
function ground(place: Place, jd: number): Vec3 {
  const t = sidereal(jd, place.lon), f = place.lat * DEG, e2 = 0.00669438, n = 6378.137 / Math.sqrt(1 - e2 * Math.sin(f) ** 2);
  return [n * Math.cos(f) * Math.cos(t), n * Math.cos(f) * Math.sin(t), n * (1 - e2) * Math.sin(f)];
}

const earthDef = PLANETS.find((p) => p.id === "earth")!;
/** Direction from the Earth, AU, ecliptic. */
export function fromEarth(id: SkyId, jd: number): Vec3 {
  if (id === "moon") return moonGeocentric(jd);
  const e = planetPosition(earthDef, jd);
  if (id === "sun") return [-e[0], -e[1], -e[2]];
  const p = planetPosition(PLANETS.find((x) => x.id === id)!, jd);
  return [p[0] - e[0], p[1] - e[1], p[2] - e[2]];
}
/** Where it stands over the place. */
export function lookAt(id: SkyId, place: Place, jd: number): Spot {
  const v = toEquator(fromEarth(id, jd));
  if (id === "moon") { const g = ground(place, jd); for (let k = 0; k < 3; k++) v[k] -= g[k] / AU_KM; } // near enough for it to matter
  return spot(local(v, place, jd));
}

/** Apparent magnitude of a planet: the smaller, the brighter. */
export function magnitude(id: SkyId, jd: number): number {
  const v = fromEarth(id, jd), e = planetPosition(earthDef, jd), d = Math.hypot(...v), r = Math.hypot(v[0] + e[0], v[1] + e[1], v[2] + e[2]), R = Math.hypot(...e);
  const i = Math.acos(Math.min(1, Math.max(-1, (r * r + d * d - R * R) / (2 * r * d)))) / DEG, far = 5 * Math.log10(r * d);
  switch (id) {
    case "mercury": return -0.42 + far + 0.038 * i - 0.000273 * i * i + 2e-6 * i ** 3;
    case "venus": return -4.4 + far + 0.0009 * i + 0.000239 * i * i - 6.5e-7 * i ** 3;
    case "mars": return -1.52 + far + 0.016 * i;
    case "jupiter": return -9.4 + far + 0.005 * i;
    case "saturn": return -8.95 + far + 0.03 * i;
    case "uranus": return -7.19 + far;
    case "neptune": return -6.87 + far;
    default: return -12;
  }
}

/** Lit share of the Moon and whether it is growing. */
export function moonPhase(jd: number): { lit: number; growing: boolean; name: string } {
  const m = fromEarth("moon", jd), s = fromEarth("sun", jd);
  const lm = Math.atan2(m[1], m[0]), ls = Math.atan2(s[1], s[0]), a = ((((lm - ls) / DEG) % 360) + 360) % 360;
  const lit = (1 - Math.cos(a * DEG)) / 2, growing = a < 180;
  const name = lit < 0.02 ? "новолуние" : lit > 0.98 ? "полнолуние" : `${lit < 0.4 ? "серп" : lit < 0.6 ? "половина" : "почти полная"}, ${growing ? "растёт" : "убывает"}`;
  return { lit, growing, name };
}

const PER_DAY = 288; // 5-minute steps
export interface Night { set: number; rise: number; from: number; to: number } // sunset and sunrise, dark from and to (JD)
/** The night that is going on now or the coming one; null where the Sun does not set or rise. */
export function night(place: Place, jd: number): Night | null {
  const h = (t: number) => lookAt("sun", place, t).alt, start = h(jd) < -0.8 ? jd - 0.75 : jd;
  const cross = (a: number, level: number, down: boolean, span: number): number | null => {
    for (let k = 0; k < span * PER_DAY; k++) {
      const t = a + k / PER_DAY, x = h(t), y = h(t + 1 / PER_DAY);
      if (down ? x >= level && y < level : x < level && y >= level) return t + ((x - level) / (x - y)) / PER_DAY;
    }
    return null;
  };
  let set = cross(start, -0.8, true, 1.2);
  if (set === null) return null;
  let rise = cross(set, -0.8, false, 1.1);
  if (rise !== null && rise < jd) { set = cross(jd, -0.8, true, 1.2); rise = set === null ? null : cross(set, -0.8, false, 1.1); }
  if (set === null || rise === null) return null;
  const from = cross(set, -7, true, rise - set) ?? (set + rise) / 2, to = cross(from, -7, false, rise - from + 0.02) ?? from;
  return { set, rise, from, to };
}

const WINDS = ["севере", "северо-востоке", "востоке", "юго-востоке", "юге", "юго-западе", "западе", "северо-западе"];
export const wind = (az: number) => WINDS[Math.round(az / 45) % 8];
/** "низко", "невысоко", ... */
export const height = (alt: number) => (alt < 15 ? "низко" : alt < 35 ? "невысоко" : alt < 60 ? "высоко" : "почти над головой");

export interface Sight { id: SkyId; best: number; at: Spot; mag: number; when: "вечером" | "ночью" | "утром"; from: number; to: number }
/** Planets and the Moon that can be seen this night, the evening ones first. */
export function sights(place: Place, n: Night): Sight[] {
  const out: Sight[] = [], span = n.to - n.from, evening = Math.min(n.from + 4 / 24, n.to);
  for (const id of ["moon", "venus", "jupiter", "saturn", "mars", "mercury", "uranus", "neptune"] as SkyId[]) {
    let from = 0, to = 0, best = 0, top = -90, eve = 0, eveTop = -90;
    const low = id === "mercury" ? 4 : id === "venus" ? 5 : 8;
    // bright ones already show at dusk
    const a = id === "venus" || id === "mercury" || id === "moon" ? n.set + 0.02 : n.from, b = id === "venus" || id === "mercury" || id === "moon" ? n.rise - 0.02 : n.to;
    for (let t = a; t <= b; t += 1 / 144) {
      const s = lookAt(id, place, t);
      if (s.alt < low) continue;
      from ||= t;
      to = t;
      if (s.alt > top) { top = s.alt; best = t; }
      if (t < evening && s.alt > eveTop) { eveTop = s.alt; eve = t; }
    }
    if (!from || (id === "moon" && moonPhase(n.from).lit < 0.02)) continue;
    const when = eve ? "вечером" : best > n.from + span * 0.72 ? "утром" : "ночью";
    const t = eve || best;
    out.push({ id, best: t, at: lookAt(id, place, t), mag: magnitude(id, t), when, from, to });
  }
  const order = { вечером: 0, ночью: 1, утром: 2 };
  return out.sort((x, y) => order[x.when] - order[y.when] || x.mag - y.mag);
}

export interface Pass { from: number; top: number; to: number; path: { t: number; at: Spot }[]; high: number; fades: boolean }
/** Flights of a station over the place that can be seen by eye: it is lit while the ground is dark. */
export function passes(omm: Omm & { MEAN_MOTION_DOT?: number }, place: Place, jd: number, days: number, max = 6): Pass[] {
  const el = elementsOf(omm), drag = omm.MEAN_MOTION_DOT ?? 0, step = 20 / 86400, out: Pass[] = [];
  const at = (t: number): { spot: Spot; lit: boolean } => {
    // air drag speeds the station up: add the turn it gains to the time along the orbit
    const extra = (drag * (t - el.epochJd) ** 2 * 2 * Math.PI) / el.n;
    const v = toEquator(satPosition(el, t + extra)).map((x) => x * AU_KM) as Vec3;
    const g = ground(place, t), s = toEquator(fromEarth("sun", t)), sl = Math.hypot(...s);
    const along = (v[0] * s[0] + v[1] * s[1] + v[2] * s[2]) / sl;
    const lit = along > 0 || Math.hypot(...v) ** 2 - along ** 2 > 6378 ** 2;
    return { spot: spot(local([v[0] - g[0], v[1] - g[1], v[2] - g[2]], place, t)), lit };
  };
  for (let t = jd; t < jd + days && out.length < max; t += step * 3) {
    let p = at(t);
    if (p.spot.alt < 10 || !p.lit) continue;
    if (lookAt("sun", place, t).alt > -5) { t += step * 12; continue; }
    const path: Pass["path"] = [];
    let q = t - step * 3;
    for (; ; q += step / 2) {
      p = at(q);
      if (p.spot.alt >= 10 && p.lit) path.push({ t: q, at: p.spot });
      else if (path.length) break;
      else if (q > t + step) break;
    }
    if (path.length > 6) {
      const top = path.reduce((a, b) => (b.at.alt > a.at.alt ? b : a));
      if (top.at.alt >= 18) out.push({ from: path[0].t, top: top.t, to: path[path.length - 1].t, path, high: top.at.alt, fades: !p.lit });
    }
    t = q + step * 6;
  }
  return out;
}
