import { describe, expect, it } from "vitest";
import { dateFromJd } from "./orbit";
import { coast, flyby, launch, STOPS } from "./tour";

describe("the Grand Tour of Voyager 2", () => {
  it("reaches all four giants with real planet positions, close to the real dates", () => {
    let leg = coast(launch(0.3263), STOPS[0]);
    const years = [dateFromJd(leg.arrival.jd).getUTCFullYear()];
    expect(leg.miss).toBeLessThan(STOPS[0].tolerance);
    [18.195, 4.077, 3.349].forEach((aim, i) => {
      const f = flyby(leg.arrival, STOPS[i], aim);
      expect(f.hit).toBe(false);
      expect(f.after).toBeGreaterThan(f.before); // passing behind a planet gains speed
      leg = coast(f.out, STOPS[i + 1]);
      expect(leg.miss).toBeLessThan(STOPS[i + 1].tolerance);
      years.push(dateFromJd(leg.arrival.jd).getUTCFullYear());
    });
    expect(years).toEqual([1979, 1981, 1985, 1988]); // really 1979, 1981, 1986, 1989
  });
  it("loses speed when it passes ahead of the planet", () => {
    const f = flyby(coast(launch(0.3263), STOPS[0]).arrival, STOPS[0], -18);
    expect(f.after).toBeLessThan(20);
    expect(f.turn).toBeLessThan(0 + Math.PI);
  });
});
