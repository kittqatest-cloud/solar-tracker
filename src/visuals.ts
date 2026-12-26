// Visual bodies: textured planets oriented by IAU pole and rotation data, the Sun,
// Saturn's rings, the star sky and procedural asteroid rocks.
import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { createEarth, type Earth } from "./earth";
import { createGlobe, type Globe, type GlobeOptions, updateGlobes } from "./globe";
import { createSunVisual } from "./sun";
import { fbm3, mulberry32 } from "./noise";

const TEX = `${import.meta.env.BASE_URL}textures/`;
const loader = new THREE.TextureLoader();
const OBLIQUITY = 23.4392911 * (Math.PI / 180);

export function tex(file: string): THREE.Texture {
  const t = loader.load(TEX + file);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Equatorial J2000 unit vector to scene coordinates (ecliptic x, z, -y). */
export function equatorialToScene(raDeg: number, decDeg: number, out = new THREE.Vector3()): THREE.Vector3 {
  const ra = (raDeg * Math.PI) / 180, dec = (decDeg * Math.PI) / 180;
  const x = Math.cos(dec) * Math.cos(ra), y = Math.cos(dec) * Math.sin(ra), z = Math.sin(dec);
  const ye = y * Math.cos(OBLIQUITY) + z * Math.sin(OBLIQUITY);
  const ze = -y * Math.sin(OBLIQUITY) + z * Math.cos(OBLIQUITY);
  return out.set(x, ze, -ye);
}

// IAU WGCCRE rotation elements (J2000): pole RA/Dec and prime meridian W = w0 + wd * days
interface Rotation { ra: number; dec: number; w0: number; wd: number }
export const ROTATION: Record<string, Rotation> = {
  sun: { ra: 286.13, dec: 63.87, w0: 84.176, wd: 14.1844 },
  mercury: { ra: 281.0103, dec: 61.4155, w0: 329.5988, wd: 6.1385108 },
  venus: { ra: 272.76, dec: 67.16, w0: 160.2, wd: -1.4813688 },
  earth: { ra: 0, dec: 90, w0: 190.147, wd: 360.9856235 },
  mars: { ra: 317.269, dec: 54.432, w0: 176.049, wd: 350.891983 },
  jupiter: { ra: 268.056595, dec: 64.495303, w0: 284.95, wd: 870.536 },
  saturn: { ra: 40.589, dec: 83.537, w0: 38.9, wd: 810.7939024 },
  uranus: { ra: 257.311, dec: -15.175, w0: 203.81, wd: -501.1600928 },
  neptune: { ra: 299.36, dec: 43.46, w0: 249.978, wd: 541.1397757 },
};

/** Latitude and longitude (degrees, east positive) of a direction from Earth's centre given in ecliptic coordinates. */
export function eclipticToLatLon(dir: [number, number, number], jd: number): [number, number] {
  const v = new THREE.Vector3(dir[0], dir[2], -dir[1]).applyQuaternion(orientation("earth", jd).invert()).normalize();
  return [(Math.asin(v.y) * 180) / Math.PI, (Math.atan2(-v.z, v.x) * 180) / Math.PI];
}

/** Inverse of eclipticToLatLon: unit direction (ecliptic) of a place on Earth at a given time. */
export function latLonToEcliptic(latDeg: number, lonDeg: number, jd: number): [number, number, number] {
  const la = (latDeg * Math.PI) / 180, lo = (lonDeg * Math.PI) / 180;
  const v = new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)).applyQuaternion(orientation("earth", jd));
  return [v.x, -v.z, v.y];
}

/** Orientation of a body: local +y is the north pole, local +x the prime meridian. */
export function orientation(id: string, jd: number, out = new THREE.Quaternion()): THREE.Quaternion {
  const r = ROTATION[id];
  const pole = equatorialToScene(r.ra, r.dec);
  const node = equatorialToScene(r.ra + 90, 0); // ascending node of the body's equator
  const z = new THREE.Vector3().crossVectors(node, pole);
  const basis = new THREE.Matrix4().makeBasis(node, pole, z);
  out.setFromRotationMatrix(basis);
  const w = (((r.w0 + r.wd * (jd - 2_451_545.0)) % 360) * Math.PI) / 180;
  return out.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), w));
}

// ---------- procedural textures ----------

function canvasTexture(w: number, h: number, paint: (img: ImageData) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const img = g.createImageData(w, h);
  paint(img);
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Sample fractal noise on the sphere, so equirectangular maps have no seam. */
function sphereNoise(img: ImageData, fn: (lat: number, lon: number, p: [number, number, number]) => [number, number, number]): void {
  const { width: w, height: h, data } = img;
  for (let y = 0; y < h; y++) {
    const lat = Math.PI / 2 - ((y + 0.5) / h) * Math.PI;
    for (let x = 0; x < w; x++) {
      const lon = ((x + 0.5) / w) * Math.PI * 2;
      const p: [number, number, number] = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
      const [r, g, b] = fn(lat, lon, p);
      const o = (y * w + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
}

function uranusTexture(): THREE.Texture {
  return canvasTexture(512, 256, (img) =>
    sphereNoise(img, (lat, _lon, p) => {
      const deg = (lat * 180) / Math.PI;
      const band = 0.022 * Math.sin(lat * 11) + 0.03 * (fbm3(p[0] * 2, p[1] * 18, p[2] * 2, 4, 3) - 0.5);
      // the bright haze cap over the pole that faces the Sun now, with a paler collar at 45 degrees
      const hood = 0.13 / (1 + Math.exp((46 - deg) / 4)) + 0.05 * Math.exp(-(((deg - 45) / 5) ** 2));
      const south = -0.05 / (1 + Math.exp((deg + 40) / 8));
      const v = band + hood + south;
      return [(0.6 + v * 1.25) * 255, (0.83 + v) * 255, (0.87 + v * 0.8) * 255];
    }));
}

/**
 * Saturn: NASA map plus the north polar hexagon, which the map lacks. The hexagonal jet
 * stream sits near 78°N (Cassini); the cloud deck inside it and the polar vortex are drawn
 * in the equirectangular map, so the hexagon turns with the planet.
 */
function saturnTexture(file = "saturn.jpg", w = 2048, h = 1024, onReady?: (t: THREE.Texture) => void): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const img = new Image();
  img.onload = () => {
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0, w, h);
    const rows = Math.ceil(h * (24 / 180)); // latitudes 66°..90°N
    const data = g.getImageData(0, 0, w, rows);
    const apothem = 12; // degrees of colatitude: flat sides at ~78°N
    for (let y = 0; y < rows; y++) {
      const colat = ((y + 0.5) / h) * 180;
      for (let x = 0; x < w; x++) {
        const lon = ((x + 0.5) / w) * Math.PI * 2;
        const px = colat * Math.cos(lon), py = colat * Math.sin(lon);
        let hex = 0;
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3;
          hex = Math.max(hex, px * Math.cos(a) + py * Math.sin(a));
        }
        const o = (y * w + x) * 4;
        const d = data.data;
        const edge = Math.exp(-(((hex - apothem) / 0.55) ** 2)); // the jet stream band
        const inside = hex < apothem ? 1 : Math.max(0, 1 - (hex - apothem) / 1.5);
        const vortex = Math.exp(-((colat / 2.2) ** 2));
        // inside: grey-blue haze; band: pale; centre: dark vortex
        let r = d[o], gr = d[o + 1], b = d[o + 2];
        r = r + (150 - r) * 0.55 * inside; gr = gr + (160 - gr) * 0.55 * inside; b = b + (165 - b) * 0.55 * inside;
        r += 60 * edge; gr += 52 * edge; b += 38 * edge;
        r *= 1 - 0.7 * vortex; gr *= 1 - 0.7 * vortex; b *= 1 - 0.65 * vortex;
        d[o] = r; d[o + 1] = gr; d[o + 2] = b;
      }
    }
    g.putImageData(data, 0, 0);
    t.needsUpdate = true;
    onReady?.(t);
  };
  img.src = TEX + file;
  return t;
}

/** Saturn's rings, by distance from Saturn's centre in km: opacity and colour after the Cassini scans. */
function saturnRings(inner: number, outer: number): THREE.Texture {
  const regions: [number, number, number, number, [number, number, number]][] = [
    // from, to, opacity at both ends, colour
    [66_900, 74_510, 0.0, 0.015, [120, 112, 104]], // D ring
    [74_658, 92_000, 0.07, 0.2, [138, 126, 112]], // C ring
    [92_000, 99_000, 0.72, 0.8, [196, 172, 138]], // B ring, inner
    [99_000, 104_500, 0.84, 0.95, [214, 190, 152]],
    [104_500, 110_000, 0.96, 0.98, [226, 204, 168]],
    [110_000, 117_580, 0.95, 0.88, [222, 200, 166]],
    [117_580, 122_170, 0.07, 0.11, [150, 138, 122]], // Cassini Division
    [122_170, 133_423, 0.72, 0.52, [205, 188, 160]], // A ring
    [133_745, 136_500, 0.52, 0.56, [200, 184, 160]],
    [136_530, 136_775, 0.5, 0.5, [200, 184, 160]], // past the Keeler Gap
    [140_100, 140_260, 0.35, 0.35, [205, 195, 180]], // F ring
  ];
  const gaps: [number, number][] = [[77_870, 150], [87_491, 270], [117_800, 330], [119_950, 60]]; // Colombo, Maxwell, Huygens
  const w = 4096;
  return canvasTexture(w, 2, (img) => {
    for (let x = 0; x < w; x++) {
      const r = inner + ((x + 0.5) / w) * (outer - inner);
      let a = 0, col: [number, number, number] = [200, 184, 160];
      for (const [r0, r1, a0, a1, c] of regions) if (r >= r0 && r < r1) { a = a0 + ((a1 - a0) * (r - r0)) / (r1 - r0); col = c; }
      const wave = fbm3(r / 900, 1.7, 0.3, 5, 9) - 0.5, fine = fbm3(r / 160, 4.1, 0.9, 4, 21) - 0.5;
      const rough = r > 92_000 && r < 117_580 ? 0.55 : r < 92_000 ? 1.5 : 0.35;
      a *= 1 + rough * (wave * 1.3 + fine);
      for (const [at, width] of gaps) if (Math.abs(r - at) < width / 2) a *= 0.05;
      const tone = 1 + 0.3 * wave + 0.22 * fine;
      for (let y = 0; y < 2; y++) {
        const o = (y * w + x) * 4;
        for (let k = 0; k < 3; k++) img.data[o + k] = Math.min(255, col[k] * tone);
        img.data[o + 3] = Math.max(0, Math.min(1, a)) * 255;
      }
    }
  });
}

/** The narrow dark rings of Uranus (km), drawn wider than they are so they can be seen at all. */
function uranusRings(inner: number, outer: number): THREE.Texture {
  const rings: [number, number, number][] = [
    [41_837, 90, 0.2], [42_234, 90, 0.2], [42_570, 90, 0.2], [44_718, 130, 0.3], [45_661, 130, 0.3],
    [47_175, 90, 0.2], [47_627, 110, 0.3], [48_300, 110, 0.3], [51_149, 260, 0.75],
  ];
  const w = 2048;
  return canvasTexture(w, 2, (img) => {
    for (let x = 0; x < w; x++) {
      const r = inner + ((x + 0.5) / w) * (outer - inner);
      let a = 0;
      for (const [at, half, op] of rings) a = Math.max(a, op * Math.exp(-(((r - at) / half) ** 2)));
      for (let y = 0; y < 2; y++) img.data.set([150, 150, 156, a * 255], (y * w + x) * 4);
    }
  });
}

// ---------- detailed maps on approach ----------
// Each body starts with a light map (public/textures). When it grows past HD_IN pixels on screen the
// 4096 x 2048 map from public/textures/hd/ is loaded and swapped in; below HD_OUT it is dropped again,
// and no more than HD_MAX are kept, so a phone never holds more than a few of them.

const HD_IN = 140, HD_OUT = 50, HD_MAX = 3;

interface HdEntry {
  mesh: THREE.Mesh;
  load(done: (t: THREE.Texture) => void): void;
  apply(t: THREE.Texture | null): void;
  state: "idle" | "loading" | "on" | "failed";
  tex: THREE.Texture | null;
  px: number;
}
const hdEntries: HdEntry[] = [];
const earths: Earth[] = [];
let hdBusy = false;

function hdFile(id: string): (done: (t: THREE.Texture) => void) => void {
  return (done) => loader.load(`${TEX}hd/${id}.jpg`, (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    done(t);
  }, undefined, () => done(null as unknown as THREE.Texture));
}

/** The same for a globe: the detailed map, and for rocky worlds the relief that goes with it. */
function hdGlobe(globe: Globe, id: string, relief: boolean): void {
  const light = window.matchMedia("(pointer: coarse)").matches; // phones get the relief at half size
  let rough: THREE.Texture | null = null, wanted = false;
  hdEntries.push({
    mesh: globe.mesh, state: "idle", tex: null, px: 0,
    load: (done) => {
      wanted = true;
      if (relief) loader.load(`${TEX}hd/${id}_n${light ? "2k" : ""}.webp`, (n) => {
        if (!wanted) { n.dispose(); return; }
        n.anisotropy = 8;
        rough = n;
        globe.setRelief(n);
      }, undefined, () => undefined);
      if (id === "saturn") saturnTexture("hd/saturn.jpg", 4096, 2048, done); // with the polar hexagon painted in
      else hdFile(id)(done);
    },
    apply(t) {
      globe.setMap(t);
      if (t) return;
      wanted = false;
      globe.setRelief(null);
      rough?.dispose();
      rough = null;
    },
  });
}

/** Swap mat.map for the detailed map of id while the body is big on screen. */
function hdMap(mesh: THREE.Mesh, id: string, mat: THREE.MeshStandardMaterial): void {
  const base = mat.map;
  hdEntries.push({
    mesh, load: hdFile(id), state: "idle", tex: null, px: 0,
    apply(t) { mat.map = t ?? base; mat.needsUpdate = true; },
  });
}

const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
/** Call once a frame: loads detailed maps for bodies that fill the screen, drops far ones. */
export function updateDetailedMaps(camera: THREE.PerspectiveCamera, viewHeight: number): void {
  for (const e of earths) e.update(camera, viewHeight, performance.now());
  updateGlobes(camera, viewHeight, performance.now() / 1000);
  const k = viewHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  for (const e of hdEntries) {
    if (!e.mesh.geometry.boundingSphere) e.mesh.geometry.computeBoundingSphere();
    e.mesh.getWorldPosition(_p);
    e.mesh.getWorldScale(_s);
    const r = e.mesh.geometry.boundingSphere!.radius * Math.max(_s.x, _s.y, _s.z);
    const d = Math.max(camera.position.distanceTo(_p) - r, r * 0.05);
    e.px = visibleInScene(e.mesh) ? (r / d) * k : 0;
  }
  for (const e of hdEntries) {
    if (e.state === "on" && e.px < HD_OUT) {
      e.apply(null);
      e.tex?.dispose();
      e.tex = null;
      e.state = "idle";
    }
  }
  const on = hdEntries.filter((e) => e.state === "on").sort((a, b) => a.px - b.px);
  while (on.length > HD_MAX) {
    const e = on.shift()!;
    e.apply(null);
    e.tex?.dispose();
    e.tex = null;
    e.state = "idle";
  }
  if (hdBusy) return;
  const next = hdEntries.filter((e) => e.state === "idle" && e.px > HD_IN).sort((a, b) => b.px - a.px)[0];
  if (!next) return;
  hdBusy = true;
  next.state = "loading";
  next.load((t) => {
    hdBusy = false;
    if (!t) { next.state = "failed"; return; } // no detailed map on this site: keep the light one
    next.tex = t;
    next.state = "on";
    next.apply(t);
  });
}

function visibleInScene(o: THREE.Object3D): boolean {
  for (let x: THREE.Object3D | null = o; x; x = x.parent) if (!x.visible) return false;
  return true;
}

// ---------- factories ----------

export interface PlanetVisual {
  body: THREE.Object3D; // oriented by orientation(id, jd)
  update(jd: number, sunDirWorld: THREE.Vector3, time: number): void;
}

const rgb = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

/** How each planet looks: clouds or rock, colour of its haze, thickness of its air. */
export function globeOptions(id: string): GlobeOptions {
  switch (id) {
    case "mercury": return { map: tex("mercury.jpg"), tint: rgb(1.12, 1.05, 0.97), saturation: 0.75 };
    case "venus": return {
      map: tex("venus.jpg"), veil: tex("venus_clouds.jpg"), tint: rgb(1.02, 0.98, 0.9), saturation: 0.85,
      haze: { color: rgb(1.0, 0.9, 0.68), amount: 0.55 },
      air: { color: rgb(1.0, 0.86, 0.6), dusk: rgb(1.0, 0.55, 0.22), height: 0.0045, power: 0.8 },
    };
    case "mars": return {
      map: tex("mars.jpg"), tint: rgb(1.1, 1.02, 0.95), saturation: 0.9,
      haze: { color: rgb(0.86, 0.6, 0.44), amount: 0.5 },
      air: { color: rgb(0.8, 0.52, 0.38), dusk: rgb(0.35, 0.5, 0.75), height: 0.0032, power: 0.55 },
    };
    case "jupiter": return {
      map: tex("jupiter.jpg"), flat: 0.935, gas: true, flow: 1, tint: rgb(1.06, 0.98, 0.87),
      haze: { color: rgb(0.62, 0.55, 0.5), amount: 0.35 },
    };
    case "saturn": {
      const inner = 66_900, outer = 140_500, R = 58_232;
      return {
        map: saturnTexture(), flat: 0.902, gas: true, flow: 0.5, tint: rgb(0.91, 0.86, 0.75), saturation: 0.95,
        haze: { color: rgb(0.8, 0.7, 0.5), amount: 0.35 },
        rings: { inner: inner / R, outer: outer / R, map: saturnRings(inner, outer), gain: 1.05 },
      };
    }
    case "uranus": {
      const inner = 41_000, outer = 52_000, R = 25_362;
      return {
        map: uranusTexture(), flat: 0.977, gas: true, tint: rgb(0.78, 0.84, 0.86), haze: { color: rgb(0.62, 0.9, 0.98), amount: 0.45 },
        air: { color: rgb(0.45, 0.82, 0.95), dusk: rgb(0.2, 0.4, 0.55), height: 0.0035, power: 0.5 },
        rings: { inner: inner / R, outer: outer / R, map: uranusRings(inner, outer), gain: 0.55 },
      };
    }
    default: return {
      map: tex("neptune.jpg"), flat: 0.983, gas: true, flow: 0.8, tint: rgb(1.15, 1.2, 1.12), saturation: 0.82,
      haze: { color: rgb(0.42, 0.62, 1.0), amount: 0.5 },
      air: { color: rgb(0.32, 0.55, 1.0), dusk: rgb(0.15, 0.25, 0.6), height: 0.0035, power: 0.55 },
    };
  }
}

export function createPlanet(id: string, radius: number): PlanetVisual {
  const body = new THREE.Group();
  let setSun: ((dir: THREE.Vector3) => void) | null = null;
  if (id === "earth") {
    const earth = createEarth(radius, tex);
    earths.push(earth);
    hdEntries.push({ mesh: earth.clouds, load: hdFile("earth_clouds"), state: "idle", tex: null, px: 0, apply: earth.setCloudMap });
    body.add(earth.body);
    setSun = earth.setSun;
  } else {
    const globe = createGlobe(body, radius, globeOptions(id));
    if (id !== "uranus") hdGlobe(globe, id, id === "mars" || id === "mercury");
  }
  return {
    body,
    update(jd, sunDir) {
      orientation(id, jd, body.quaternion);
      setSun?.(sunDir);
    },
  };
}

export function createSun(radius: number): { group: THREE.Group; update(jd: number, camera: THREE.PerspectiveCamera, time: number): void } {
  const sun = createSunVisual(radius);
  const group = new THREE.Group();
  group.add(sun.mesh, sun.halo);
  const q = new THREE.Quaternion();
  return { group, update: (jd, camera, time) => sun.update(orientation("sun", jd, q), camera, time) };
}

/** The Moon: the returned group carries the map (local +x faces the Earth). */
export function createMoon(radius: number): THREE.Object3D {
  const group = new THREE.Group();
  hdGlobe(createGlobe(group, radius, { map: tex("moon.jpg"), tint: rgb(1.12, 1.08, 1.02) }), "moon", true);
  return group;
}

const starVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aBright;
attribute vec3 aColor;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
  float s = sqrt(aBright);
  gl_PointSize = (1.6 + 4.6 * s) * uPixelRatio;
  vColor = aColor;
  vAlpha = 0.5 + 0.5 * min(1.0, s * 1.8);
}`;

const starFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
varying float vAlpha;
void main() {
  #include <logdepthbuf_fragment>
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = smoothstep(1.0, 0.0, d);
  gl_FragColor = vec4(vColor, a * a * vAlpha);
}`;

/** A planet's moon with its NASA surface map (public/textures/moons). */
/**
 * Moons that are not quite balls. Real triaxial sizes relative to the mean radius, in the order
 * x = toward the planet (main.ts turns x to it: all of these are tidally locked), y = the pole,
 * z = along the orbit. Phobos (27 x 22 x 18 km) and Deimos (15 x 12 x 11 km) are lumpy, with
 * Phobos's crater Stickney; Mimas is stretched toward Saturn by 5 %; Iapetus is flattened and
 * carries its 20 km equatorial ridge; the rest differ from a ball by 0.5-2 %.
 */
interface Shape { axes: [number, number, number]; bumps?: number; seed?: number; crater?: [number, number, number]; ridge?: number }
const IRREGULAR: Record<string, Shape> = {
  phobos: { axes: [1.17, 0.82, 1.03], bumps: 0.09, seed: 11, crater: [0.656, -0.02, 0.755] }, // Stickney, ~49° W
  deimos: { axes: [1.26, 0.82, 0.97], bumps: 0.06, seed: 23 },
  mimas: { axes: [1.048, 0.962, 0.992] },
  enceladus: { axes: [1.018, 0.985, 0.997] },
  tethys: { axes: [1.014, 0.991, 0.995] },
  miranda: { axes: [1.02, 0.988, 0.993] },
  iapetus: { axes: [1.015, 0.97, 1.015], ridge: 0.026 },
  io: { axes: [1.004, 0.997, 0.999] },
};

function irregularGeometry(radius: number, shape: Shape): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 128, 64);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const crater = shape.crater ? new THREE.Vector3(...shape.crater).normalize() : null;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let r = 1;
    if (shape.bumps) r += shape.bumps * (fbm3(v.x * 2.2, v.y * 2.2, v.z * 2.2, 5, shape.seed ?? 1) - 0.5) * 2;
    if (crater) {
      // a bowl about 9 km across with a raised rim
      const d = v.angleTo(crater);
      const w = 0.42;
      if (d < w * 1.3) r -= 0.16 * Math.max(0, 1 - (d / w) ** 2) - 0.03 * Math.exp(-(((d - w) / 0.08) ** 2));
    }
    if (shape.ridge) {
      // a narrow wall right on the equator (y = 0), highest across one hemisphere and fading out
      const along = Math.max(0, Math.atan2(v.z, v.x) / Math.PI + 0.6);
      r += shape.ridge * Math.exp(-((v.y / 0.025) ** 2)) * Math.min(1, along);
    }
    pos.setXYZ(i, v.x * r * radius * shape.axes[0], v.y * r * radius * shape.axes[1], v.z * r * radius * shape.axes[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createSatellite(id: string, radius: number): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({ map: tex(`moons/${id}.jpg`), roughness: 1, metalness: 0 });
  const shape = IRREGULAR[id];
  const mesh = new THREE.Mesh(shape ? irregularGeometry(radius, shape) : new THREE.SphereGeometry(radius, 96, 48), mat);
  if (HD_MOONS.has(id)) hdMap(mesh, id, mat);
  return mesh;
}

/** Moons with a detailed map in public/textures/hd (data/fetch_hd_maps.py). */
const HD_MOONS = new Set(["io", "europa", "ganymede", "callisto", "titan", "triton", "mimas", "enceladus", "tethys", "dione", "rhea", "iapetus"]);

/** Point stars found on the NASA Tycho map by data/make_sky.py: [ra, dec, brightness, r, g, b]. */
function createStarPoints(stars: number[][]): THREE.Points {
  const pos = new Float32Array(stars.length * 3);
  const bright = new Float32Array(stars.length);
  const color = new Float32Array(stars.length * 3);
  stars.forEach(([ra, dec, b, r, g, bl], k) => {
    const a = (ra * Math.PI) / 180, d = (dec * Math.PI) / 180;
    // sky-local frame: +x = RA 0h, +y = north celestial pole, RA 6h = -z
    pos.set([4900 * Math.cos(d) * Math.cos(a), 4900 * Math.sin(d), -4900 * Math.cos(d) * Math.sin(a)], k * 3);
    bright[k] = b;
    color.set([r, g, bl], k * 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aBright", new THREE.BufferAttribute(bright, 1));
  geo.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
  const pts = new THREE.Points(geo, new THREE.ShaderMaterial({
    vertexShader: starVertex, fragmentShader: starFragment,
    uniforms: { uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  pts.frustumCulled = false;
  return pts;
}

/**
 * Real sky in equatorial J2000 coordinates: a soft Milky Way glow (the NASA Tycho map with
 * its stars filtered out) plus the stars themselves as round points.
 */
export function createSky(stars: number[][]): THREE.Mesh {
  const t = tex("milkyway.jpg");
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(5000, 64, 32),
    new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, depthWrite: false, color: new THREE.Color(1.5, 1.5, 1.6) }),
  );
  if (stars.length) sky.add(createStarPoints(stars));
  // local frame: +x = vernal equinox, +y = celestial north pole
  const pole = equatorialToScene(0, 90);
  const x = equatorialToScene(0, 0);
  sky.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, pole, new THREE.Vector3().crossVectors(x, pole)));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}

/** Irregular asteroid shape: displaced icosphere, elongated, with crater dimples. */
export function rockGeometry(seed: number, detail = 6): THREE.BufferGeometry {
  const rand = mulberry32(seed * 7919 + 13);
  // merge the icosphere's per-face vertices so normals are smooth, not faceted
  const ico = new THREE.IcosahedronGeometry(1, detail);
  ico.deleteAttribute("normal");
  ico.deleteAttribute("uv");
  const geo = mergeVertices(ico);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const stretch = [1 + rand() * 0.8, 0.7 + rand() * 0.3, 0.6 + rand() * 0.3];
  const craters = Array.from({ length: 14 }, () => {
    const z = rand() * 2 - 1, a = rand() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    return { c: new THREE.Vector3(r * Math.cos(a), z, r * Math.sin(a)), s: 0.15 + rand() * 0.35 };
  });
  const v = new THREE.Vector3();
  for (let k = 0; k < pos.count; k++) {
    v.fromBufferAttribute(pos, k).normalize();
    let h = 1 + 0.45 * (fbm3(v.x * 1.6 + seed, v.y * 1.6, v.z * 1.6, 4, seed) - 0.5)
      + 0.08 * (fbm3(v.x * 7, v.y * 7, v.z * 7, 3, seed + 1) - 0.5);
    let shade = 0.85 + 0.3 * (fbm3(v.x * 4 + 9, v.y * 4, v.z * 4, 4, seed + 2) - 0.5);
    for (const c of craters) {
      const d = v.distanceTo(c.c) / c.s;
      if (d < 1.2) {
        h += d < 1 ? -0.07 * c.s * (1 - d * d) : 0.03 * c.s;
        shade *= d < 1 ? 0.82 + 0.18 * d : 1.08;
      }
    }
    pos.setXYZ(k, v.x * h * stretch[0], v.y * h * stretch[1], v.z * h * stretch[2]);
    colors.set([shade, shade * 0.96, shade * 0.9], k * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

// ---------- belts, dust and the Oort cloud (illustrative particle fields) ----------

const dustVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aSize;
uniform float uPixelRatio;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
  gl_PointSize = aSize * uPixelRatio;
}`;

const dustFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uOpacity;
void main() {
  #include <logdepthbuf_fragment>
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  gl_FragColor = vec4(uColor, (1.0 - d) * uOpacity);
}`;

function particleField(points: number[], sizes: number[], color: number, opacity: number): THREE.Points {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(points), 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(sizes), 1));
  const pts = new THREE.Points(geo, new THREE.ShaderMaterial({
    vertexShader: dustVertex, fragmentShader: dustFragment,
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  pts.frustumCulled = false;
  return pts;
}

/** Dust disk between rIn and rOut (AU), thickness as a fraction of the radius. Dust is real; this density is illustrative. */
export function createDustDisk(rIn: number, rOut: number, thickness: number, count: number, color: number, opacity: number, seed: number): THREE.Points {
  const rand = mulberry32(seed);
  const pts: number[] = [], sizes: number[] = [];
  for (let k = 0; k < count; k++) {
    const r = Math.sqrt(rIn * rIn + rand() * (rOut * rOut - rIn * rIn));
    const a = rand() * Math.PI * 2;
    const y = (rand() + rand() + rand() - 1.5) * thickness * r;
    pts.push(r * Math.cos(a), y, r * Math.sin(a));
    sizes.push(1 + rand() * 2.5);
  }
  return particleField(pts, sizes, color, opacity);
}

/** The Oort cloud: a hypothetical shell of comets 2,000-100,000 AU out; nobody has seen it directly. */
export function createOortCloud(count: number): THREE.Points {
  const rand = mulberry32(42);
  const pts: number[] = [], sizes: number[] = [];
  for (let k = 0; k < count; k++) {
    // inner cloud flattened toward the ecliptic, outer cloud nearly spherical
    const r = 2000 * Math.pow(50, rand());
    const z = rand() * 2 - 1;
    const flat = r < 20000 ? 0.45 : 1;
    const a = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - z * z);
    pts.push(r * s * Math.cos(a), r * z * flat, r * s * Math.sin(a));
    sizes.push(1 + rand() * 1.5);
  }
  return particleField(pts, sizes, 0x9fc4ff, 0.55);
}

/** A thin circle in the ecliptic (for the heliopause and similar marks). */
export function createRing(radius: number, color: number, opacity: number): THREE.Line {
  const pts: THREE.Vector3[] = [];
  for (let k = 0; k <= 256; k++) {
    const a = (k / 256) * Math.PI * 2;
    pts.push(new THREE.Vector3(radius * Math.cos(a), 0, radius * Math.sin(a)));
  }
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
}
