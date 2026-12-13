import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildImpact, trackTrajectory } from "./impact";
import { AU_KM, DEG, jdFromDate } from "./orbit";
import { PLANETS, planetPosition } from "./planets";
import { eclipticToLatLon, latLonToEcliptic } from "./visuals";

const earth = PLANETS.find((p) => p.id === "earth")!;
const earthAt = (jd: number) => planetPosition(earth, jd);
const R = 6371;

const lonDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

const path = new URL("../public/data/real_impacts.json", import.meta.url);

describe.runIf(existsSync(path))("real impacts from Horizons tracks", () => {
  const events = JSON.parse(readFileSync(path, "utf-8")) as {
    des: string; track: number[][];
    fireball: { lat: number; lon: number; alt: number | null; vel: number | null } | null;
  }[];

  it("the fireball place computed from the track matches what NASA's sensors recorded", () => {
    const checked: string[] = [];
    for (const e of events) {
      if (!e.fireball) continue;
      const alt = e.fireball.alt ?? 30;
      const tr = trackTrajectory(e.track, earthAt, (R + alt) / AU_KM);
      const [lat, lon] = eclipticToLatLon(tr.hitDir, tr.jdContact);
      checked.push(`${e.des}: ${lat.toFixed(1)},${lon.toFixed(1)} vs ${e.fireball.lat},${e.fireball.lon}`);
      expect(Math.abs(lat - e.fireball.lat), e.des).toBeLessThan(2);
      expect(lonDiff(lon, e.fireball.lon), e.des).toBeLessThan(2.5);
      if (e.fireball.vel) expect(Math.abs(tr.vRelKms - e.fireball.vel), e.des).toBeLessThan(3);
    }
    console.log(checked.join("\n"));
    expect(checked.length).toBeGreaterThan(3);
  });
});

describe("lat/lon helpers", () => {
  it("round-trip a place through the ecliptic frame", () => {
    const jd = 2461387.5;
    const d = latLonToEcliptic(54.8, 61.1, jd);
    const [lat, lon] = eclipticToLatLon(d, jd);
    expect(lat).toBeCloseTo(54.8, 6);
    expect(lon).toBeCloseTo(61.1, 6);
  });
});

describe("Chelyabinsk from its published orbit", () => {
  it("re-timed orbit arrives with the observed speed", () => {
    // Borovička et al. 2013, Nature 503: a = 1.72 AU, e = 0.571, i = 4.98°, ω = 107.67°, Ω = 326.459°
    const el = { a: 1.72, e: 0.571, i: 4.98 * DEG, node: 326.459 * DEG, peri: 107.67 * DEG, m0: 0, epoch: 2456338.5 };
    const jd = jdFromDate(new Date("2013-02-15T03:20:26Z"));
    const site = latLonToEcliptic(54.8, 61.1, jd).map((x) => (x * (R + 23.3)) / AU_KM) as [number, number, number];
    const s = buildImpact(el, earthAt, jd, (R + 23.3) / AU_KM, 0, site);
    // the observed entry speed was 18.6 km/s; Earth's pull adds ~3 km/s to the speed far away
    expect(Math.hypot(s.vRelKms, 11.19)).toBeGreaterThan(16);
    expect(Math.hypot(s.vRelKms, 11.19)).toBeLessThan(22);
  });
});
