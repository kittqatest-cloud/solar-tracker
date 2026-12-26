import { describe, expect, it } from "vitest";
import { APOPHIS_BEST, circumstances, overlap, shadowCentre } from "./events";
import { CITIES } from "./skyMath";

const ut = (jd: number) => new Date((jd - 2_440_587.5) * 86_400_000).toISOString().slice(11, 19);
const city = (n: string) => CITIES.find((c) => c.name === n)!;
describe("eclipse of 2 August 2027", () => {
  it("is total for over six minutes at Luxor around 10:02 UT", () => {
    const c = circumstances({ name: "Луксор", lat: 25.6872, lon: 32.6396 })!;
    const s = (c.total![1] - c.total![0]) * 86400;
    expect(s).toBeGreaterThan(370);
    expect(s).toBeLessThan(385);
    expect(ut(c.best).slice(0, 4)).toBe("10:0");
  });
  it("is partial in Kyiv and absent in Tokyo", () => {
    const k = circumstances(city("Киев"))!;
    expect(k.total).toBeNull();
    expect(k.cover).toBeGreaterThan(0.2);
    expect(k.cover).toBeLessThan(0.6);
    expect(circumstances(city("Токио"))).toBeNull();
  });
  it("has the shadow over Egypt at greatest eclipse, 25.5 N 33.2 E at 10:06:50 UT", () => {
    const p = shadowCentre(Date.UTC(2027, 7, 2, 10, 6, 50) / 86_400_000 + 2_440_587.5)!;
    expect(Math.abs((Math.asin(p[2]) * 180) / Math.PI - 25.5)).toBeLessThan(0.3);
    expect(Math.abs((Math.atan2(p[1], p[0]) * 180) / Math.PI - 33.2)).toBeLessThan(0.3);
  });
  it("measures how much of a disc is hidden", () => {
    expect(overlap(2, 1)).toBe(0);
    expect(overlap(0, 1.05)).toBe(1);
    expect(overlap(1, 1)).toBeCloseTo(0.391, 3);
  });
});
describe("Apophis", () => {
  it("passes 38 thousand km from the Earth's centre at 21:46 UT", () => {
    expect(Math.abs(APOPHIS_BEST.km - 38_012)).toBeLessThan(40);
    expect(ut(APOPHIS_BEST.jd).slice(0, 4)).toBe("21:4");
  });
});
