import { beforeEach, describe, expect, it } from "vitest";
import { earn, flown, rankOf, RANKS, STAMPS, stampCount, visitMoon } from "./passport";

const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } });

describe("the passport", () => {
  beforeEach(() => store.clear());
  it("gives each stamp once", () => {
    expect(earn(["w-mars", "nothing"]).map((s) => s.id)).toEqual(["w-mars"]);
    expect(earn(["w-mars"])).toEqual([]);
    expect(stampCount()).toBe(1);
  });
  it("counts five different moons", () => {
    for (const m of ["io", "io", "europa", "titan", "rhea"]) expect(visitMoon(m)).toEqual([]);
    expect(visitMoon("triton").map((s) => s.id)).toEqual(["w-moons"]);
  });
  it("reads missions from their saved results", () => {
    store.set("dockBest", "0.2"); store.set("tourPlanets", "3"); store.set("huntFound", '["a","b","c","d"]');
    expect(flown()).toEqual(["m-docking", "m-hunt"]);
  });
  it("survives a broken record and has growing ranks", () => {
    store.set("passport", "{oops");
    expect(stampCount()).toBe(0);
    expect(rankOf(0).name).toBe("Курсант");
    expect(rankOf(STAMPS.length)).toMatchObject({ name: "Легенда космоса", next: null });
    for (let k = 1; k < RANKS.length; k++) expect(RANKS[k][0]).toBeGreaterThan(RANKS[k - 1][0]);
    expect(new Set(STAMPS.map((s) => s.id)).size).toBe(STAMPS.length);
  });
});
