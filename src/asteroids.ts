// Asteroid cloud: orbits are propagated on the GPU, one point per object.
import * as THREE from "three";
import { type Elements, positionAt, type Vec3 } from "./orbit";

const vertexShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aElem1;  // a, e, i
attribute vec3 aElem2;  // node, peri, M at ref epoch
attribute vec2 aExtra;  // H, flags
attribute float aComp;  // composition group: 0 unknown, 1 C, 2 S, 3 X, 4 V
uniform float uDt;      // days since ref epoch
uniform vec4 uClassOn;  // APO, AMO, ATE, IEO
uniform float uPhaOnly;
uniform float uPixelRatio;
uniform float uSizeScale;
uniform float uCompMode; // 1: colour by composition instead of orbit class
uniform float uPalette;
uniform float uHMax;
uniform float uAlpha;    // fades dense clouds when seen from far away     // show only objects brighter than this (the share slider)  // 0 near-Earth classes, 1 outer groups, 2 main belt
varying vec3 vColor;
varying vec3 vSunV;   // view-space direction to the Sun
varying float vSize;  // point size in pixels
varying float vSeed;
const float K_GAUSS = 0.01720209895;
const float TAU = 6.28318530718;

void main() {
  float flags = aExtra.y;
  float pha = step(7.5, flags);
  float cls = flags - 8.0 * pha;
  vec4 onehot = vec4(step(cls, 0.5), step(abs(cls - 1.0), 0.5), step(abs(cls - 2.0), 0.5), step(2.5, cls));
  float visible = dot(uClassOn, onehot) * max(pha, 1.0 - uPhaOnly) * step(aExtra.x, uHMax);
  if (visible < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  float a = aElem1.x, e = aElem1.y, inc = aElem1.z;
  float n = K_GAUSS / (a * sqrt(a));
  float M = mod(aElem2.z + mod(n * uDt, TAU), TAU);
  float E = e < 0.8 ? M : PI;
  for (int k = 0; k < 12; k++) {
    E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
  }
  float nu = 2.0 * atan(sqrt(1.0 + e) * sin(0.5 * E), sqrt(1.0 - e) * cos(0.5 * E));
  float r = a * (1.0 - e * cos(E));
  float u = aElem2.y + nu;
  float cu = cos(u), su = sin(u), cn = cos(aElem2.x), sn = sin(aElem2.x);
  float ci = cos(inc), si = sin(inc);
  vec3 ecl = r * vec3(cn * cu - sn * su * ci, sn * cu + cn * su * ci, su * si);
  vec4 mv = modelViewMatrix * vec4(ecl.x, ecl.z, -ecl.y, 1.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
  float h = aExtra.x;
  float base = clamp(1.6 + (22.0 - h) * 0.32, 1.4, 7.0);
  // objects near the camera grow, so they can be seen as rocks (not to scale)
  float grow = clamp(0.03 / max(-mv.z, 1e-9), 1.0, 14.0);
  vSize = min(base * grow, 90.0) * uPixelRatio * uSizeScale;
  gl_PointSize = vSize;
  vSunV = normalize((viewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz - mv.xyz);
  vSeed = float(gl_VertexID);
  vec3 c = cls < 0.5 ? vec3(1.0, 0.84, 0.35)
         : cls < 1.5 ? vec3(0.45, 0.85, 1.0)
         : cls < 2.5 ? vec3(1.0, 0.6, 0.3)
         : vec3(0.85, 0.55, 1.0);
  vColor = pha > 0.5 ? vec3(1.0, 0.28, 0.28) : c;
  if (uPalette > 1.5) {
    vColor = vec3(0.62, 0.63, 0.68); // main belt
  } else if (uPalette > 0.5) {
    vColor = cls < 0.5 ? vec3(0.85, 0.62, 0.42)  // Hildas
           : cls < 1.5 ? vec3(0.5, 0.78, 0.55)  // Jupiter Trojans
           : cls < 2.5 ? vec3(0.8, 0.6, 1.0)    // Centaurs
           : vec3(0.45, 0.7, 1.0);              // Kuiper belt and beyond
  }
  if (uCompMode > 0.5 && uPalette < 0.5) {
    vColor = aComp < 0.5 ? vec3(0.22)
           : aComp < 1.5 ? vec3(0.45, 0.55, 0.75)
           : aComp < 2.5 ? vec3(0.85, 0.7, 0.45)
           : aComp < 3.5 ? vec3(0.8, 0.82, 0.86)
           : vec3(0.75, 0.45, 0.65);
    if (aComp > 0.5) vSize = max(vSize, 5.0 * uPixelRatio);
    gl_PointSize = vSize;
  }
}`;

const fragmentShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
varying vec3 vSunV;
varying float vSize;
varying float vSeed;
uniform float uAlpha;
float h1(float n) { return fract(sin(n) * 43758.5453); }
float n2(vec2 p, float s) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = h1(dot(i, vec2(17.1, 113.7)) + s), b = h1(dot(i + vec2(1, 0), vec2(17.1, 113.7)) + s);
  float c = h1(dot(i + vec2(0, 1), vec2(17.1, 113.7)) + s), d = h1(dot(i + vec2(1, 1), vec2(17.1, 113.7)) + s);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main() {
  #include <logdepthbuf_fragment>
  vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
  float d = length(p);
  if (vSize < 9.0) {
    // far away: a soft coloured dot (colour = orbit class)
    if (d > 1.0) discard;
    float alpha = smoothstep(1.0, 0.25, d) * uAlpha;
    gl_FragColor = vec4(vColor, alpha);
    return;
  }
  // close up: a lumpy rock lit by the Sun
  float ang = atan(p.y, p.x);
  float s = h1(vSeed) * 100.0;
  vec2 q = vec2(cos(ang), sin(ang));
  float r = 0.72 + 0.16 * n2(q * 1.6 + s, s) + 0.07 * n2(q * 4.0 + s, s + 1.0);
  vec2 sq = p * vec2(1.0, 0.75 + 0.25 * h1(vSeed + 3.0));  // elongation
  float dd = length(sq);
  if (dd > r) discard;
  float z = sqrt(max(r * r - dd * dd, 0.0)) / r;
  vec3 nrm = normalize(vec3(sq / r, z));
  float bump = n2(sq * 7.0 + s, s + 2.0) - 0.5;
  float crater = smoothstep(0.55, 0.75, n2(sq * 4.0 + s * 0.7, s + 5.0));
  nrm = normalize(nrm + vec3(bump * 0.35));
  float lit = max(dot(nrm, normalize(vSunV)), 0.0);
  vec3 rock = mix(vec3(0.42, 0.38, 0.34), vec3(0.6, 0.55, 0.5), n2(sq * 3.0 + s, s + 7.0));
  rock = mix(rock, vColor, 0.18) * (1.0 - 0.35 * crater);
  float edge = smoothstep(r, r - 0.06, dd);
  gl_FragColor = vec4(rock * (0.04 + 1.15 * lit), edge);
}`;

export const CLASS_ORDER = ["APO", "AMO", "ATE", "IEO"] as const;

export class AsteroidCloud {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  readonly count: number;
  private readonly stride: number;

  constructor(private readonly elems: Float32Array, stride: number, private readonly refJd: number, comp?: Float32Array) {
    this.stride = stride;
    this.count = Math.floor(elems.length / stride);
    const e1 = new Float32Array(this.count * 3);
    const e2 = new Float32Array(this.count * 3);
    const ex = new Float32Array(this.count * 2);
    for (let k = 0; k < this.count; k++) {
      const o = k * stride;
      e1.set([elems[o], elems[o + 1], elems[o + 2]], k * 3);
      e2.set([elems[o + 3], elems[o + 4], elems[o + 5]], k * 3);
      ex.set([elems[o + 6], elems[o + 7]], k * 2);
    }
    const geom = new THREE.BufferGeometry();
    // positions are computed in the shader; this attribute only sets the draw count
    geom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.count * 3), 3));
    geom.setAttribute("aElem1", new THREE.BufferAttribute(e1, 3));
    geom.setAttribute("aElem2", new THREE.BufferAttribute(e2, 3));
    geom.setAttribute("aExtra", new THREE.BufferAttribute(ex, 2));
    geom.setAttribute("aComp", new THREE.BufferAttribute(comp ?? new Float32Array(this.count), 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uDt: { value: 0 },
        uClassOn: { value: new THREE.Vector4(1, 1, 1, 1) },
        uPhaOnly: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
        uSizeScale: { value: 1 },
        uCompMode: { value: 0 },
        uPalette: { value: 0 },
        uHMax: { value: 99 },
        uAlpha: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.points = new THREE.Points(geom, this.material);
    this.points.frustumCulled = false;
  }

  setTime(jd: number): void {
    this.material.uniforms.uDt.value = jd - this.refJd;
  }

  setFilter(classOn: Record<string, boolean>, phaOnly: boolean): void {
    const v = this.material.uniforms.uClassOn.value as THREE.Vector4;
    v.set(...(CLASS_ORDER.map((c) => (classOn[c] ? 1 : 0)) as [number, number, number, number]));
    this.material.uniforms.uPhaOnly.value = phaOnly ? 1 : 0;
  }

  isPha(k: number): boolean {
    return this.elems[k * this.stride + 7] >= 8;
  }

  classCode(k: number): number {
    return this.elems[k * this.stride + 7] % 8;
  }

  private sortedH: Float32Array | null = null;

  /** Show only the brightest share (0.25..1) of the objects: faint ones are hidden first. */
  setShare(share: number): void {
    if (share >= 0.999) {
      this.material.uniforms.uHMax.value = 99;
      return;
    }
    if (!this.sortedH) {
      this.sortedH = new Float32Array(this.count);
      for (let k = 0; k < this.count; k++) this.sortedH[k] = this.elems[k * this.stride + 6];
      this.sortedH.sort();
    }
    this.material.uniforms.uHMax.value = this.sortedH[Math.max(0, Math.floor(this.count * share) - 1)];
  }

  isVisible(k: number): boolean {
    const u = this.material.uniforms;
    const on = (u.uClassOn.value as THREE.Vector4).getComponent(this.classCode(k));
    return on > 0.5 && (u.uPhaOnly.value < 0.5 || this.isPha(k)) && this.h(k) <= u.uHMax.value;
  }

  visibleCount(): number {
    let n = 0;
    for (let k = 0; k < this.count; k++) if (this.isVisible(k)) n++;
    return n;
  }

  h(k: number): number {
    return this.elems[k * this.stride + 6];
  }

  elements(k: number): Elements {
    const o = k * this.stride;
    const el = this.elems;
    return { a: el[o], e: el[o + 1], i: el[o + 2], node: el[o + 3], peri: el[o + 4], m0: el[o + 5], epoch: this.refJd };
  }

  position(k: number, jd: number, out?: Vec3): Vec3 {
    return positionAt(this.elements(k), jd, out);
  }

  /** Index of the visible asteroid nearest to a screen point, or -1. */
  pick(jd: number, camera: THREE.Camera, ndcX: number, ndcY: number, width: number, height: number, maxPx: number): number {
    const v = new THREE.Vector3();
    const tmp: Vec3 = [0, 0, 0];
    let best = -1;
    let bestD = maxPx * maxPx;
    for (let k = 0; k < this.count; k++) {
      if (!this.isVisible(k)) continue;
      this.position(k, jd, tmp);
      v.set(tmp[0], tmp[2], -tmp[1]).project(camera);
      if (v.z > 1 || v.z < -1) continue;
      const dx = ((v.x - ndcX) * width) / 2;
      const dy = ((v.y - ndcY) * height) / 2;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    return best;
  }
}
