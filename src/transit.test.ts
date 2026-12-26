import { describe, expect, it } from "vitest";
import { covered, flux, orbitAu, ratio, TARGETS, waterZone } from "./transit";

describe("planets of other stars", () => {
  it("covers the right share of the star", () => {
    expect(covered(0, 0.1)).toBeCloseTo(0.01, 6);
    expect(covered(1.2, 0.1)).toBe(0);
    expect(covered(1, 0.1)).toBeGreaterThan(0.004);
    expect(covered(1, 0.1)).toBeLessThan(0.005); // half of the planet, a little less because of the curve
  });
  it("gives the dip astronomers measured", () => {
    const depth = (id: string) => 1 - flux(0, ratio(TARGETS.find((t) => t.id === id)!));
    expect(depth("hd209458b")).toBeGreaterThan(0.014); // about 1.5 %
    expect(depth("hd209458b")).toBeLessThan(0.019);
    expect(depth("trappist1e")).toBeGreaterThan(0.0045); // about 0.5 %
    expect(depth("trappist1e")).toBeLessThan(0.007);
  });
  it("puts each planet into its zone", () => {
    for (const t of TARGETS) {
      const a = orbitAu(t), [lo, hi] = waterZone(t);
      expect(a < lo ? "hot" : a > hi ? "cold" : "good").toBe(t.zone);
    }
    expect(orbitAu(TARGETS[1])).toBeCloseTo(0.029, 2);
  });
});
