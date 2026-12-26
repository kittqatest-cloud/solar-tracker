// Flight of a capsule through the thin air of Mars, from 125 km down to the parachute. Figures of
// Perseverance (2021): 5.3 km/s, 15.5 degrees below the horizon, 3300 kg behind a 4.5 m heat shield.
export const MARS_R = 3_389_500; // m
export const MARS_G = 3.71;
const BETA = 143; // mass over drag area, kg/m²
const LIFT = 0.24; // lift over drag of the tilted capsule

export const marsAir = (h: number) => 0.02 * Math.exp(-h / 11_100);

export interface Entry { t: number; v: number; dip: number; h: number; along: number; side: number; turn: number; g: number }
export const entryStart = (): Entry => ({ t: 0, v: 5300, dip: 0.27, h: 125_000, along: 0, side: 0, turn: 0, g: 0 });

/** Speed at which the parachute opens (Mach 1.75), m/s, and the speeds it survives. */
export const CHUTE = { best: 420, tears: 500, late: 300 };

/** One step: `up` and `right` (-1..1) say where the capsule's lift points. */
export function entryStep(s: Entry, dt: number, up: number, right: number, air = 1): void {
  const l = Math.hypot(up, right), k = l > 1 ? 1 / l : 1;
  const r = MARS_R + s.h, g = MARS_G * (MARS_R / r) ** 2;
  const drag = (marsAir(s.h) * air * s.v * s.v) / (2 * BETA);
  s.g = drag / 9.81;
  s.v += (-drag + g * Math.sin(s.dip)) * dt;
  s.dip -= ((LIFT * drag * up * k) / s.v + (s.v / r - g / s.v) * Math.cos(s.dip)) * dt;
  s.turn += ((LIFT * drag * right * k) / (s.v * Math.cos(s.dip))) * dt;
  s.h -= s.v * Math.sin(s.dip) * dt;
  const flat = s.v * Math.cos(s.dip) * dt * (MARS_R / r);
  s.along += flat * Math.cos(s.turn);
  s.side += flat * Math.sin(s.turn);
  s.t += dt;
}

/** Lift the autopilot would hold: mostly up, so there is room to correct both ways. */
export const NEUTRAL = 0.55;

/** Where the capsule will be when the parachute opens if nobody touches the stick. */
export function predict(from: Entry): Entry {
  const s = { ...from };
  for (let k = 0; k < 900 && s.v > CHUTE.best && s.h > 1000; k++) entryStep(s, 0.6, NEUTRAL, 0);
  return s;
}
