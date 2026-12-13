// Satellites and debris around Earth from NORAD orbital elements (CelesTrak OMM).
// Positions use two-body motion plus the secular J2 drift of the node and perigee: good to
// kilometres over days, enough to draw; it is not SGP4.
import * as THREE from "three";
import { AU_KM, jdFromDate, solveKepler, TWO_PI, type Vec3 } from "./orbit";

export interface Omm {
  OBJECT_NAME: string;
  OBJECT_ID?: string;
  EPOCH: string;
  MEAN_MOTION: number; // revolutions per day
  ECCENTRICITY: number;
  INCLINATION: number; // degrees
  RA_OF_ASC_NODE: number;
  ARG_OF_PERICENTER: number;
  MEAN_ANOMALY: number;
  NORAD_CAT_ID: number;
}

export type SatGroup = 0 | 1 | 2 | 3; // 0 Starlink, 1 other active, 2 crewed station, 3 debris
export interface SatSource { omm: Omm; group: SatGroup; origin: string }

const MU = 398600.4418; // km³/s²
const RE = 6378.137; // km
const J2 = 1.08263e-3;
const OBL = (23.4392911 * Math.PI) / 180;
const D2R = Math.PI / 180;

export interface SatElements {
  aKm: number; e: number; i: number;
  node0: number; peri0: number; m0: number;
  n: number; // rad/day
  dNode: number; dPeri: number; // rad/day (J2)
  epochJd: number;
}

export function elementsOf(o: Omm): SatElements {
  const n = o.MEAN_MOTION * TWO_PI; // rad/day
  const nSec = n / 86400;
  const aKm = Math.cbrt(MU / (nSec * nSec));
  const e = o.ECCENTRICITY;
  const i = o.INCLINATION * D2R;
  const p = aKm * (1 - e * e);
  const k = 1.5 * J2 * (RE / p) ** 2 * n;
  return {
    aKm, e, i,
    node0: o.RA_OF_ASC_NODE * D2R, peri0: o.ARG_OF_PERICENTER * D2R, m0: o.MEAN_ANOMALY * D2R,
    n, dNode: -k * Math.cos(i), dPeri: k * (2 - 2.5 * Math.sin(i) ** 2),
    epochJd: jdFromDate(new Date(o.EPOCH.endsWith("Z") ? o.EPOCH : `${o.EPOCH}Z`)),
  };
}

/** Geocentric ecliptic position in AU. */
export function satPosition(s: SatElements, jd: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const t = jd - s.epochJd;
  const E = solveKepler(s.m0 + s.n * t, s.e);
  const node = s.node0 + s.dNode * t, peri = s.peri0 + s.dPeri * t;
  const nu = 2 * Math.atan2(Math.sqrt(1 + s.e) * Math.sin(E / 2), Math.sqrt(1 - s.e) * Math.cos(E / 2));
  const r = s.aKm * (1 - s.e * Math.cos(E));
  const u = peri + nu;
  const cn = Math.cos(node), sn = Math.sin(node), cu = Math.cos(u), su = Math.sin(u), ci = Math.cos(s.i), si = Math.sin(s.i);
  // equatorial (TEME ≈ equator of date) to ecliptic
  const x = r * (cn * cu - sn * su * ci), y = r * (sn * cu + cn * su * ci), z = r * su * si;
  out[0] = x / AU_KM;
  out[1] = (y * Math.cos(OBL) + z * Math.sin(OBL)) / AU_KM;
  out[2] = (-y * Math.sin(OBL) + z * Math.cos(OBL)) / AU_KM;
  return out;
}

const vertexShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aE1;   // a (AU), e, i
attribute vec3 aE2;   // node0, peri0, M0
attribute vec3 aE3;   // n, dNode, dPeri (rad/day)
attribute vec2 aInfo; // group, epoch minus reference (days)
uniform float uT;     // jd minus reference (days)
uniform vec4 uOn;     // Starlink, other active, stations, debris
uniform float uPixelRatio;
varying vec3 vColor;
const float OBL = 0.40909280;
void main() {
  float g = aInfo.x;
  vec4 onehot = vec4(step(g, 0.5), step(abs(g - 1.0), 0.5), step(abs(g - 2.0), 0.5), step(2.5, g));
  if (dot(uOn, onehot) < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float t = uT - aInfo.y;
  float e = aE1.y;
  float M = mod(aE2.z + mod(aE3.x * t, 6.28318530718), 6.28318530718);
  float E = e < 0.8 ? M : PI;
  for (int k = 0; k < 8; k++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
  float nu = 2.0 * atan(sqrt(1.0 + e) * sin(0.5 * E), sqrt(1.0 - e) * cos(0.5 * E));
  float r = aE1.x * (1.0 - e * cos(E));
  float node = aE2.x + aE3.y * t, u = aE2.y + aE3.z * t + nu;
  float cn = cos(node), sn = sin(node), cu = cos(u), su = sin(u), ci = cos(aE1.z), si = sin(aE1.z);
  vec3 q = r * vec3(cn * cu - sn * su * ci, sn * cu + cn * su * ci, su * si);
  vec3 ecl = vec3(q.x, q.y * cos(OBL) + q.z * sin(OBL), -q.y * sin(OBL) + q.z * cos(OBL));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(ecl.x, ecl.z, -ecl.y, 1.0);
  #include <logdepthbuf_vertex>
  gl_PointSize = (g > 1.5 && g < 2.5 ? 6.0 : g < 0.5 ? 1.6 : 2.2) * uPixelRatio;
  vColor = g < 0.5 ? vec3(0.75, 0.8, 0.9) : g < 1.5 ? vec3(0.4, 0.75, 1.0) : g < 2.5 ? vec3(1.0, 0.85, 0.3) : vec3(1.0, 0.4, 0.33);
}`;

const fragmentShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
void main() {
  #include <logdepthbuf_fragment>
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  gl_FragColor = vec4(vColor, smoothstep(1.0, 0.3, d));
}`;

/** All satellites as one point cloud drawn around Earth; place `points` at Earth's position. */
export class SatelliteCloud {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  readonly els: SatElements[];
  readonly refJd: number;

  constructor(readonly sources: SatSource[]) {
    this.els = sources.map((s) => elementsOf(s.omm));
    this.refJd = this.els.length ? this.els[0].epochJd : 0;
    const n = sources.length;
    const e1 = new Float32Array(n * 3), e2 = new Float32Array(n * 3), e3 = new Float32Array(n * 3), info = new Float32Array(n * 2);
    this.els.forEach((s, k) => {
      e1.set([s.aKm / AU_KM, s.e, s.i], k * 3);
      e2.set([s.node0, s.peri0, s.m0], k * 3);
      e3.set([s.n, s.dNode, s.dPeri], k * 3);
      info.set([sources[k].group, s.epochJd - this.refJd], k * 2);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute("aE1", new THREE.BufferAttribute(e1, 3));
    geo.setAttribute("aE2", new THREE.BufferAttribute(e2, 3));
    geo.setAttribute("aE3", new THREE.BufferAttribute(e3, 3));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 2));
    this.material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
      uniforms: { uT: { value: 0 }, uOn: { value: new THREE.Vector4(1, 1, 1, 1) }, uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) } },
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }

  setTime(jd: number): void {
    this.material.uniforms.uT.value = jd - this.refJd;
  }

  isOn(k: number): boolean {
    return (this.material.uniforms.uOn.value as THREE.Vector4).getComponent(this.sources[k].group) > 0.5;
  }

  /** Nearest visible satellite to a screen point (positions relative to `earth`, in scene coords). */
  pick(jd: number, earth: THREE.Vector3, camera: THREE.Camera, nx: number, ny: number, w: number, h: number, maxPx: number): number {
    const v = new THREE.Vector3();
    const p: Vec3 = [0, 0, 0];
    let best = -1, bestD = maxPx * maxPx;
    for (let k = 0; k < this.els.length; k++) {
      if (!this.isOn(k)) continue;
      satPosition(this.els[k], jd, p);
      v.set(p[0], p[2], -p[1]).add(earth).project(camera);
      if (v.z > 1) continue;
      const dx = ((v.x - nx) * w) / 2, dy = ((v.y - ny) * h) / 2;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = k; }
    }
    return best;
  }
}

/** Debris clouds and their origin stories (Russian UI). */
export const DEBRIS_ORIGIN: Record<string, string> = {
  debris_fy1c: "Обломок китайского метеоспутника «Фэнъюнь-1C»: в 2007 году его сбили ракетой при испытании противоспутникового оружия. Это крупнейшее облако обломков в истории.",
  debris_iridium: "Обломок спутника связи Iridium 33: 10 февраля 2009 года он столкнулся с отработавшим российским спутником «Космос-2251». Первое столкновение двух спутников.",
  debris_cosmos: "Обломок отработавшего российского спутника «Космос-2251», который в 2009 году врезался в Iridium 33 на скорости около 11,7 км/с.",
};
