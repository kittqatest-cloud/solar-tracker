// Impact scenarios: a "virtual impactor" built from an asteroid's orbit, plus impact effects.
//
// Sentry's virtual impactors are orbits inside the observational uncertainty that hit Earth;
// the uncertainty is mostly along the track (when the asteroid passes a point). We do the same:
// keep the orbit's shape, choose the timing so the asteroid is at the point of its orbit
// nearest the target at the impact date, and close the remaining gap (the "residual") with a
// smooth correction over the last weeks. The residual is reported, so a scenario that needs a
// large correction is shown as implausible instead of being faked.
import { AU_KM, type Elements, positionAt, positionFromE, TWO_PI, type Vec3 } from "./orbit";

export type TargetFn = (jd: number) => Vec3;

export interface ImpactScenario {
  el: Elements; // nominal shape, re-timed
  aim: Vec3; // correction vector reached at jdAim (AU)
  jdAim: number; // date the corrected path passes the aim point
  blendDays: number;
  residualAu: number; // size of the correction before the impact-parameter offset
  jdContact: number; // first touch of the target's surface
  vRelKms: number; // speed relative to the target at contact
  hitDir: Vec3; // unit vector from target centre to the impact point (ecliptic)
  angleDeg: number; // impact angle from the horizontal
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Eccentric anomaly of the orbit point nearest to p. */
export function nearestE(el: Elements, p: Vec3): number {
  let best = 0, bestD = Infinity;
  for (let k = 0; k < 720; k++) {
    const e = (k / 720) * TWO_PI;
    const d = len(sub(positionFromE(el, e), p));
    if (d < bestD) { bestD = d; best = e; }
  }
  let lo = best - TWO_PI / 720, hi = best + TWO_PI / 720;
  for (let k = 0; k < 40; k++) { // golden-section refinement
    const m1 = hi - (hi - lo) * 0.618, m2 = lo + (hi - lo) * 0.618;
    if (len(sub(positionFromE(el, m1), p)) < len(sub(positionFromE(el, m2), p))) hi = m2; else lo = m1;
  }
  return (lo + hi) / 2;
}

/** Distance from p to the orbit (its nearest point). */
export function distanceToOrbit(el: Elements, p: Vec3): number {
  return len(sub(positionFromE(el, nearestE(el, p)), p));
}

export function impactorPosition(s: ImpactScenario, jd: number): Vec3 {
  const base = positionAt(s.el, jd);
  const w = smooth(1 - (s.jdAim - jd) / s.blendDays);
  return add(base, scale(s.aim, w));
}

/**
 * Build a path that reaches the target at jdAim. impactParameter is the miss distance of the
 * aim point from the target centre as a fraction of its radius (0 = dead centre; 0.7 ≈ 45°).
 */
export function buildImpact(nominal: Elements, target: TargetFn, jdAim: number, radiusAu: number, impactParameter = 0.7, aimPoint?: Vec3): ImpactScenario {
  const pT = target(jdAim);
  const eStar = nearestE(nominal, pT);
  const mStar = eStar - nominal.e * Math.sin(eStar);
  const el: Elements = { ...nominal, m0: mStar, epoch: jdAim };
  const onOrbit = positionAt(el, jdAim);
  const residual = sub(pT, onOrbit);
  // relative velocity at the aim point, to tilt the aim off-centre for an oblique hit
  const h = 1 / 1440;
  const vAst = scale(sub(positionAt(el, jdAim + h), positionAt(el, jdAim - h)), 1 / (2 * h));
  const vTgt = scale(sub(target(jdAim + h), target(jdAim - h)), 1 / (2 * h));
  const vRel = sub(vAst, vTgt);
  let perp = cross(vRel, [0, 0, 1]);
  if (len(perp) < 1e-12) perp = cross(vRel, [1, 0, 0]);
  perp = scale(perp, (impactParameter * radiusAu) / len(perp));
  // aimPoint: a known point relative to the target centre (a real impact site) instead of an offset
  const aim = add(residual, aimPoint ?? perp);
  const vRelAuDay = len(vRel);
  // spread the correction over a period that grows with its size (at least 20 days)
  const blendDays = Math.max(20, Math.min(400, (len(residual) / Math.max(vRelAuDay, 1e-6)) * 40));
  const s: ImpactScenario = {
    el, aim, jdAim, blendDays, residualAu: len(residual),
    jdContact: jdAim, vRelKms: (vRelAuDay * AU_KM) / 86400, hitDir: [1, 0, 0], angleDeg: 90,
  };
  // contact: first time the distance drops to the radius (bisection on the approach)
  const dist = (jd: number) => len(sub(impactorPosition(s, jd), target(jd))) - radiusAu;
  let lo = jdAim - Math.max(0.5, (radiusAu * 50) / Math.max(vRelAuDay, 1e-6)), hi = jdAim;
  if (dist(lo) > 0 && dist(hi) <= 0) {
    for (let k = 0; k < 60; k++) {
      const mid = (lo + hi) / 2;
      if (dist(mid) > 0) lo = mid; else hi = mid;
    }
    s.jdContact = hi;
  }
  const rel = sub(impactorPosition(s, s.jdContact), target(s.jdContact));
  s.hitDir = scale(rel, 1 / len(rel));
  const vDir = scale(vRel, 1 / len(vRel));
  // angle between the path and the local horizontal
  const cosToNormal = -(vDir[0] * s.hitDir[0] + vDir[1] * s.hitDir[1] + vDir[2] * s.hitDir[2]);
  s.angleDeg = (Math.asin(Math.min(1, Math.max(-1, cosToNormal))) * 180) / Math.PI;
  return s;
}

/** First date after jdFrom when the target comes closest to the asteroid's orbit (daily scan). */
export function bestImpactDate(nominal: Elements, target: TargetFn, jdFrom: number, years = 60): { jd: number; gapAu: number } {
  const pts: Vec3[] = [];
  for (let k = 0; k < 360; k++) pts.push(positionFromE(nominal, (k / 360) * TWO_PI));
  let best = { jd: jdFrom, gapAu: Infinity };
  for (let d = 30; d < years * 365.25; d += 1) {
    const p = target(jdFrom + d);
    let m = Infinity;
    for (const q of pts) {
      const dd = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
      if (dd < m) m = dd;
    }
    m = Math.sqrt(m);
    if (m < best.gapAu - 1e-6) best = { jd: jdFrom + d, gapAu: m };
    if (best.gapAu < 0.002) break; // close enough: take the earliest good date
  }
  return { jd: best.jd, gapAu: distanceToOrbit(nominal, target(best.jd)) };
}

// ---------- effects (after Collins, Melosh & Marcus 2005, "Earth Impact Effects Program") ----------

export const MT_JOULES = 4.184e15;

export interface Effects {
  energyMt: number;
  airburst: boolean;
  craterKm: number | null;
  hiroshimas: number;
}

/** diameterM in metres, speed in km/s, angle in degrees from horizontal. */
export function impactEffects(diameterM: number, speedKms: number, angleDeg: number, gravity: number, airburstBelowM: number, energyMt?: number): Effects {
  const rhoI = 2600, rhoT = 2500;
  const mass = (rhoI * Math.PI * diameterM ** 3) / 6;
  const v = speedKms * 1000;
  const e = energyMt ?? (0.5 * mass * v * v) / MT_JOULES;
  // small stony bodies break up and explode high in the atmosphere (Chelyabinsk ~19 m, Tunguska ~50-60 m)
  const airburst = diameterM < airburstBelowM;
  let craterKm: number | null = null;
  if (!airburst) {
    const theta = (Math.max(angleDeg, 10) * Math.PI) / 180;
    const dtc = 1.161 * Math.cbrt(rhoI / rhoT) * diameterM ** 0.78 * v ** 0.44 * gravity ** -0.22 * Math.cbrt(Math.sin(theta));
    const dtcKm = dtc / 1000;
    const dc = gravity > 5 ? 3.2 : 18; // simple-to-complex transition (Earth ~3.2 km, Moon ~18 km)
    craterKm = dtcKm * 1.25 < dc ? dtcKm * 1.25 : (1.17 * dtcKm ** 1.13) / dc ** 0.13;
  }
  return { energyMt: e, airburst, craterKm, hiroshimas: e / 0.015 };
}


// ---------- one interface for scenario paths and real tracks ----------

export interface Trajectory {
  pos(jd: number): Vec3; // heliocentric ecliptic AU
  jdStart: number;
  jdContact: number;
  hitDir: Vec3; // unit, target centre -> contact point
  vRelKms: number;
  angleDeg: number;
  residualAu: number; // 0 for real tracks
}

export function scenarioTrajectory(s: ImpactScenario, lead: number): Trajectory {
  return {
    pos: (jd) => impactorPosition(s, jd), jdStart: s.jdContact - lead, jdContact: s.jdContact,
    hitDir: s.hitDir, vRelKms: s.vRelKms, angleDeg: s.angleDeg, residualAu: s.residualAu,
  };
}

/**
 * A real track from JPL Horizons: geocentric samples [jdUtc, x, y, z] (AU) that end at impact.
 * contactRadiusAu is where the fireball is drawn (Earth radius plus the burst altitude).
 */
export function trackTrajectory(trackIn: number[][], earthAt: TargetFn, contactRadiusAu: number): Trajectory {
  // some Horizons tracks stop a few thousand km up: continue the last motion in a straight line
  const track = trackIn.slice();
  const lastR = (r: number[]) => Math.hypot(r[1], r[2], r[3]);
  if (lastR(track[track.length - 1]) > contactRadiusAu && track.length > 1) {
    const a = track[track.length - 2], b = track[track.length - 1];
    const dt = b[0] - a[0];
    const v = [(b[1] - a[1]) / dt, (b[2] - a[2]) / dt, (b[3] - a[3]) / dt];
    const step = 5 / 86400;
    let cur = b;
    for (let i = 0; i < 720 && lastR(cur) > contactRadiusAu; i++) {
      const next = [cur[0] + step, cur[1] + v[0] * step, cur[2] + v[1] * step, cur[3] + v[2] * step];
      if (lastR(next) > lastR(cur)) break; // moving away: a near miss, stop at the closest point
      track.push(next);
      cur = next;
    }
  }
  const geo = (jd: number): Vec3 => {
    if (jd <= track[0][0]) return [track[0][1], track[0][2], track[0][3]];
    const last = track[track.length - 1];
    if (jd >= last[0]) return [last[1], last[2], last[3]];
    let lo = 0, hi = track.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (track[mid][0] <= jd) lo = mid; else hi = mid;
    }
    const a = track[lo], b = track[hi];
    const t = (jd - a[0]) / (b[0] - a[0]);
    return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
  };
  // first sample inside the contact sphere, refined by bisection
  let k = track.findIndex((r) => Math.hypot(r[1], r[2], r[3]) <= contactRadiusAu);
  if (k <= 0) k = track.length - 1;
  let lo = track[Math.max(0, k - 1)][0], hi = track[k][0];
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (len(geo(mid)) > contactRadiusAu) lo = mid; else hi = mid;
  }
  const jdContact = hi;
  const h = 2 / 86400;
  const v = scale(sub(geo(jdContact), geo(jdContact - h)), 1 / h); // AU/day
  const r = geo(jdContact);
  const hitDir = scale(r, 1 / len(r));
  const vDir = scale(v, 1 / len(v));
  const cosToNormal = -(vDir[0] * hitDir[0] + vDir[1] * hitDir[1] + vDir[2] * hitDir[2]);
  return {
    pos: (jd) => add(earthAt(jd), geo(Math.min(jd, jdContact))),
    jdStart: track[0][0], jdContact, hitDir,
    vRelKms: (len(v) * AU_KM) / 86400,
    angleDeg: (Math.asin(Math.min(1, Math.max(-1, cosToNormal))) * 180) / Math.PI,
    residualAu: 0,
  };
}
