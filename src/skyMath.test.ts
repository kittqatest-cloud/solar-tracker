import { describe, expect, it } from "vitest";
import { moonGeocentric } from "./bodies";
import { AU_KM, DEG, jdFromDate } from "./orbit";
import { CITIES, fromEarth, lookAt, magnitude, moonPhase, night, passes, sights } from "./skyMath";
import type { Omm } from "./satellites";

const jd = (s: string) => jdFromDate(new Date(s));
const kyiv = CITIES[0];
const apart = (t: number) => {
  const m = fromEarth("moon", t), s = fromEarth("sun", t);
  return Math.acos((m[0] * s[0] + m[1] * s[1] + m[2] * s[2]) / Math.hypot(...m) / Math.hypot(...s)) / DEG;
};

describe("the sky over a place", () => {
  it("matches the worked example of the lunar theory (Meeus 47.a)", () => {
    // 1992 April 12, 0h dynamical time: longitude 133.163 of date, latitude -3.229, 368409.7 km
    const t = 2_448_724.5 - 0.0008, m = moonGeocentric(t), r = Math.hypot(...m);
    expect(r * AU_KM).toBeCloseTo(368409.7, -2);
    expect(Math.asin(m[2] / r) / DEG).toBeCloseTo(-3.229, 1);
    expect(Math.atan2(m[1], m[0]) / DEG - 0.108).toBeCloseTo(133.163, 1);
  });
  it("lines the Moon up with the Sun at known eclipses", () => {
    expect(apart(jd("2027-08-02T10:07:00Z"))).toBeLessThan(0.2);
    expect(apart(jd("2024-04-08T18:18:00Z"))).toBeLessThan(0.4);
    expect(apart(jd("2027-08-02T04:00:00Z"))).toBeGreaterThan(2);
  });
  it("knows the phases", () => {
    expect(moonPhase(jd("2026-12-24T01:28:00Z")).lit).toBeGreaterThan(0.995);
    expect(moonPhase(jd("2026-12-28T12:00:00Z")).growing).toBe(false);
  });
  it("finds sunset and sunrise in Kyiv", () => {
    const n = night(kyiv, jd("2026-12-26T12:00:00Z"))!;
    expect(Math.abs(n.set - jd("2026-12-26T14:00:00Z"))).toBeLessThan(5 / 1440);
    expect(Math.abs(n.rise - jd("2026-12-27T05:58:00Z"))).toBeLessThan(5 / 1440);
    expect(n.from).toBeGreaterThan(n.set);
    expect(n.to).toBeLessThan(n.rise);
    // the same night, asked in the middle of it
    expect(night(kyiv, jd("2026-12-26T23:00:00Z"))!.set).toBeCloseTo(n.set, 2);
  });
  it("puts the noon Sun in the south at the right height", () => {
    const s = lookAt("sun", kyiv, jd("2026-06-21T10:00:00Z"));
    expect(Math.abs(s.az - 180)).toBeLessThan(3);
    expect(s.alt).toBeCloseTo(90 - 50.45 + 23.44, 0);
  });
  it("gives sensible brightness and a list for the night", () => {
    expect(magnitude("jupiter", jd("2026-12-26T18:00:00Z"))).toBeLessThan(-2);
    expect(magnitude("venus", jd("2026-12-26T18:00:00Z"))).toBeLessThan(-3.8);
    const list = sights(kyiv, night(kyiv, jd("2026-12-26T12:00:00Z"))!).map((x) => x.id);
    expect(list).toContain("jupiter");
    expect(list).toContain("saturn");
  });
  it("finds flights of the station that follow the rules", () => {
    const iss = { OBJECT_NAME: "ISS (ZARYA)", EPOCH: "2026-12-22T17:40:55.742592", MEAN_MOTION: 15.49958811, ECCENTRICITY: 0.00067639, INCLINATION: 51.6327, RA_OF_ASC_NODE: 86.876, ARG_OF_PERICENTER: 156.4419, MEAN_ANOMALY: 203.6881, NORAD_CAT_ID: 25544, MEAN_MOTION_DOT: 5.924e-5 } as Omm;
    const all = passes(iss, kyiv, jd("2026-12-22T18:00:00Z"), 14, 20);
    expect(all.length).toBeGreaterThan(2);
    for (const p of all) {
      expect((p.to - p.from) * 1440).toBeLessThan(8);
      expect(lookAt("sun", kyiv, p.top).alt).toBeLessThan(-4);
      expect(p.high).toBeGreaterThanOrEqual(18);
    }
  });
});
