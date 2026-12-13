import { describe, expect, it } from "vitest";
import { AU_KM } from "./orbit";
import { elementsOf, type Omm, satPosition } from "./satellites";

// ISS (ZARYA), CelesTrak OMM of 13 Dec 2026
const iss: Omm = {
  OBJECT_NAME: "ISS (ZARYA)", OBJECT_ID: "1998-067A", EPOCH: "2026-12-13T10:50:56.490144", MEAN_MOTION: 15.5,
  ECCENTRICITY: 0.0004, INCLINATION: 51.63, RA_OF_ASC_NODE: 100, ARG_OF_PERICENTER: 90, MEAN_ANOMALY: 270, NORAD_CAT_ID: 25544,
};

describe("satellite elements", () => {
  const s = elementsOf(iss);

  it("gives the ISS altitude and period", () => {
    expect(s.aKm - 6378).toBeGreaterThan(380);
    expect(s.aKm - 6378).toBeLessThan(460);
    expect(1440 / iss.MEAN_MOTION).toBeCloseTo(92.9, 0);
  });

  it("turns the orbit plane about -5 degrees a day (J2)", () => {
    expect((s.dNode * 180) / Math.PI).toBeGreaterThan(-5.5);
    expect((s.dNode * 180) / Math.PI).toBeLessThan(-4.5);
  });

  it("keeps the satellite at its orbital radius", () => {
    for (const dt of [0, 0.1, 1.3, 5]) {
      const p = satPosition(s, s.epochJd + dt);
      expect(Math.hypot(...p) * AU_KM).toBeCloseTo(s.aKm, -1);
    }
  });
});
