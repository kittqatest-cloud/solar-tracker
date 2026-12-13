import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { distance, type Elements, positionAt, solveKepler, type Vec3 } from "./orbit";
import { PLANETS, planetPosition } from "./planets";

const fixturePath = new URL("./__fixtures__/horizons.json", import.meta.url);
const binPath = new URL("../public/data/neo.bin", import.meta.url);
const infoPath = new URL("../public/data/neo_info.json", import.meta.url);
const metaPath = new URL("../public/data/meta.json", import.meta.url);

interface Fixture {
  refJd: number;
  planets: { id: string; jd: number; pos: Vec3 }[];
  asteroids: { pdes: string; jd: number; pos: Vec3 }[];
}

describe("solveKepler", () => {
  it("satisfies Kepler's equation for low and high eccentricity", () => {
    for (const e of [0, 0.1, 0.5, 0.9, 0.99]) {
      for (const m of [0.01, 1, 3, 5, 6.2]) {
        const ea = solveKepler(m, e);
        expect(ea - e * Math.sin(ea)).toBeCloseTo(m, 10);
      }
    }
  });
});

describe.runIf(existsSync(fixturePath))("against JPL Horizons", () => {
  const fx: Fixture = JSON.parse(readFileSync(fixturePath, "utf-8"));

  it("planet positions are within 0.5% of the orbit radius", () => {
    for (const ref of fx.planets) {
      const p = PLANETS.find((x) => x.id === ref.id)!;
      const pos = planetPosition(p, ref.jd);
      const err = distance(pos, ref.pos) / Math.hypot(...ref.pos);
      expect(err, `${ref.id} at ${ref.jd}`).toBeLessThan(0.005);
    }
  });

  it.runIf(existsSync(binPath))("packed asteroid orbits match Horizons", () => {
    const meta = JSON.parse(readFileSync(metaPath, "utf-8"));
    expect(meta.refJd, "regenerate fixtures after a data refresh").toBe(fx.refJd);
    const buf = readFileSync(binPath);
    const data = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
    const info = JSON.parse(readFileSync(infoPath, "utf-8"));
    for (const ref of fx.asteroids) {
      const k = info.pdes.indexOf(ref.pdes);
      expect(k, ref.pdes).toBeGreaterThanOrEqual(0);
      const o = k * meta.stride;
      const el: Elements = {
        a: data[o], e: data[o + 1], i: data[o + 2], node: data[o + 3],
        peri: data[o + 4], m0: data[o + 5], epoch: meta.refJd,
      };
      const err = distance(positionAt(el, ref.jd), ref.pos);
      // two-body propagation drifts slowly; 0.01 AU over ~2 years is fine for display
      const limit = ref.jd === meta.refJd ? 0.002 : 0.01;
      expect(err, `${ref.pdes} at ${ref.jd}`).toBeLessThan(limit);
    }
  });
});
