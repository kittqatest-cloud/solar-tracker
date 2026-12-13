import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bestImpactDate, buildImpact, impactEffects, impactorPosition } from "./impact";
import { AU_KM, DEG, type Elements, positionAt } from "./orbit";
import { PLANETS, planetPosition } from "./planets";

const earth = PLANETS.find((p) => p.id === "earth")!;
const earthAt = (jd: number) => planetPosition(earth, jd);
const R_EARTH = 6371 / AU_KM;
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// an Apophis-like orbit (rounded MPC elements)
const apophis: Elements = { a: 0.9224, e: 0.1911, i: 3.34 * DEG, node: 203.9 * DEG, peri: 126.7 * DEG, m0: 175.3 * DEG, epoch: 2461200.5 };

describe("buildImpact", () => {
  const jd = 2462240.5; // 13 Apr 2029
  const s = buildImpact(apophis, earthAt, jd, R_EARTH);

  it("touches Earth's surface at the contact time and is outside before it", () => {
    expect(dist(impactorPosition(s, s.jdContact), earthAt(s.jdContact))).toBeLessThan(R_EARTH * 1.001);
    expect(dist(impactorPosition(s, s.jdContact - 0.01), earthAt(s.jdContact - 0.01))).toBeGreaterThan(R_EARTH);
    expect(s.jdContact).toBeLessThan(jd);
    expect(jd - s.jdContact).toBeLessThan(0.05);
  });

  it("follows the real orbit away from the impact date", () => {
    const early = s.jdAim - s.blendDays - 10;
    expect(dist(impactorPosition(s, early), positionAt(s.el, early))).toBeLessThan(1e-12);
  });

  it("gives a realistic speed and a sensible angle", () => {
    expect(s.vRelKms).toBeGreaterThan(3);
    expect(s.vRelKms).toBeLessThan(40);
    expect(s.angleDeg).toBeGreaterThan(5);
    expect(s.angleDeg).toBeLessThanOrEqual(90);
  });
});

describe("bestImpactDate", () => {
  it("finds a date when Earth is near an Earth-crossing orbit", () => {
    const r = bestImpactDate(apophis, earthAt, 2461387.5, 10);
    expect(r.gapAu).toBeLessThan(0.01);
  });
});

describe("impactEffects", () => {
  it("Chelyabinsk-size body explodes in the air with ~0.5 Mt", () => {
    const fx = impactEffects(19, 19, 18, 9.81, 60);
    expect(fx.airburst).toBe(true);
    expect(fx.energyMt).toBeGreaterThan(0.2);
    expect(fx.energyMt).toBeLessThan(1);
  });

  it("a 1 km body makes a crater of roughly 10-20 km", () => {
    const fx = impactEffects(1000, 20, 45, 9.81, 60);
    expect(fx.airburst).toBe(false);
    expect(fx.craterKm!).toBeGreaterThan(8);
    expect(fx.craterKm!).toBeLessThan(25);
  });
});

const impactsPath = new URL("../public/data/impacts.json", import.meta.url);
const binPath = new URL("../public/data/neo.bin", import.meta.url);
describe.runIf(existsSync(impactsPath) && existsSync(binPath))("Sentry scenarios on catalog orbits", () => {
  it("the correction needed is small for most top objects", () => {
    const impacts = JSON.parse(readFileSync(impactsPath, "utf-8")) as { des: string; vis: { jd: number }[] }[];
    const info = JSON.parse(readFileSync(new URL("../public/data/neo_info.json", import.meta.url), "utf-8"));
    const meta = JSON.parse(readFileSync(new URL("../public/data/meta.json", import.meta.url), "utf-8"));
    const buf = readFileSync(binPath);
    const data = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
    const residuals: number[] = [];
    for (const o of impacts.slice(0, 20)) {
      const k = info.pdes.indexOf(o.des);
      if (k < 0 || !o.vis.length) continue;
      const b = k * meta.stride;
      const el: Elements = { a: data[b], e: data[b + 1], i: data[b + 2], node: data[b + 3], peri: data[b + 4], m0: data[b + 5], epoch: meta.refJd };
      residuals.push(buildImpact(el, earthAt, o.vis[0].jd, R_EARTH).residualAu);
    }
    residuals.sort((x, y) => x - y);
    const median = residuals[Math.floor(residuals.length / 2)];
    // printed for the record: how far the plain re-timed orbit misses before the correction
    console.log("residuals, AU:", residuals.map((r) => r.toFixed(4)).join(" "));
    expect(median).toBeLessThan(0.05);
  });
});
