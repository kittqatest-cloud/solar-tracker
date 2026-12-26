import { describe, expect, it } from "vitest";
import { existsSync, statSync } from "node:fs";
import { TOUR } from "./guide";
import { places, WORLDS } from "./sizes";

describe("the tour", () => {
  it("has a recording for every stop", () => {
    for (const s of TOUR) {
      const f = `public/audio/tour/${s.id}.mp3`;
      expect(existsSync(f) && statSync(f).size > 20_000, s.id).toBe(true);
    }
  });
});
describe("sizes", () => {
  it("go from small to large and do not touch", () => {
    const x = places();
    for (let k = 1; k < WORLDS.length; k++) {
      expect(WORLDS[k].r).toBeGreaterThan(WORLDS[k - 1].r);
      expect(x[k] - x[k - 1]).toBeGreaterThan(WORLDS[k].r + WORLDS[k - 1].r);
    }
  });
});
