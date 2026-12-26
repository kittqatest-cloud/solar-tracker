import { describe, expect, it } from "vitest";
import { hz, PIECES, TUNES } from "./music";

describe("music", () => {
  it("reads note names", () => {
    expect(hz("A4")).toBeCloseTo(440, 6);
    expect(hz("C4")).toBeCloseTo(261.626, 2);
    expect(hz("Eb5")).toBeCloseTo(hz("D#5"), 6);
  });
  it("fills every bar of every tune", () => {
    for (const [tune, beats] of TUNES) for (const bar of tune) {
      expect(bar.split(" ").reduce((n, w) => n + Number(w.split(":")[1]), 0), bar).toBe(beats);
      for (const w of bar.split(" ")) if (!w.startsWith("-")) expect(hz(w.split(":")[0])).toBeGreaterThan(200);
    }
  });
  it("keeps the pieces to a few minutes each", () => {
    for (const p of PIECES) { expect(p.bars * p.bar).toBeGreaterThan(90); expect(p.bars * p.bar).toBeLessThan(180); }
  });
});
