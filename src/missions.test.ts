import { describe, expect, it } from "vitest";
import { asteroidMassKg, compGroup, deflect } from "./missions";

describe("deflect (DART-like kinetic impactor)", () => {
  it("reproduces DART's push on Dimorphos (~2.7 mm/s measured)", () => {
    // Dimorphos: ~4.3e9 kg
    const d = deflect(4.3e9, 1, 1, 5);
    expect(d.dvMs * 1000).toBeGreaterThan(2);
    expect(d.dvMs * 1000).toBeLessThan(4);
  });

  it("a 160 m body: one probe 10 years early is not enough, four are", () => {
    // ~2.8 mm/s × 3 × 10 years ≈ 2,800 km, less than Earth's capture radius (~9,600 km at 10 km/s)
    expect(deflect(asteroidMassKg(160), 1, 10, 10).saved).toBe(false);
    expect(deflect(asteroidMassKg(160), 4, 10, 10).saved).toBe(true);
    expect(deflect(asteroidMassKg(160), 1, 35, 10).saved).toBe(true);
  });

  it("a big asteroid pushed late is not saved", () => {
    const d = deflect(7.3e10, 1, 1, 6); // Bennu-like mass
    expect(d.saved).toBe(false);
  });

  it("gravity makes the capture radius larger for slow asteroids", () => {
    expect(deflect(1e9, 1, 1, 3).captureKm).toBeGreaterThan(deflect(1e9, 1, 1, 20).captureKm);
  });
});

describe("compGroup", () => {
  it("maps spectral classes to composition groups", () => {
    expect(compGroup("Sq")).toBe("S");
    expect(compGroup("Ch")).toBe("C");
    expect(compGroup("B")).toBe("C");
    expect(compGroup("Xk")).toBe("X");
    expect(compGroup("V")).toBe("V");
    expect(compGroup(null)).toBe(null);
    expect(compGroup("U")).toBe(null);
  });
});
