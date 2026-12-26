import { describe, expect, it } from "vitest";
import { CHUTE, entryStart, entryStep, predict } from "./marsEntry";

const fly = (up: number, right: number) => {
  const s = entryStart();
  let peak = 0;
  while (s.v > CHUTE.best && s.h > 0) { entryStep(s, 0.1, up, right); peak = Math.max(peak, s.g); }
  return { ...s, peak };
};

describe("entry into the air of Mars", () => {
  it("slows the capsule to parachute speed about ten kilometres up, as Perseverance did", () => {
    const s = predict(entryStart());
    expect(s.h).toBeGreaterThan(7_000);
    expect(s.h).toBeLessThan(14_000);
    expect(s.t).toBeGreaterThan(180);
    expect(s.t).toBeLessThan(300);
  });
  it("peaks near ten g", () => {
    const p = fly(0.55, 0).peak;
    expect(p).toBeGreaterThan(7);
    expect(p).toBeLessThan(15);
  });
  it("lets the lift move the landing point both ways and sideways", () => {
    expect(fly(1, 0).along - fly(0.1, 0).along).toBeGreaterThan(30_000);
    expect(fly(0.5, 0.8).side).toBeGreaterThan(5_000);
  });
});
