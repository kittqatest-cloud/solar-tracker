// Visual bodies: textured planets oriented by IAU pole and rotation data, the Sun,
// Saturn's rings, the star sky and procedural asteroid rocks.
import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { fbm3, mulberry32 } from "./noise";

const TEX = `${import.meta.env.BASE_URL}textures/`;
const loader = new THREE.TextureLoader();
const OBLIQUITY = 23.4392911 * (Math.PI / 180);

function tex(file: string): THREE.Texture {
  const t = loader.load(TEX + file);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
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

function mercuryTexture(): THREE.Texture {
  // no NASA map in the set: cratered grey-brown surface, generated
  const rand = mulberry32(7);
  const craters = Array.from({ length: 260 }, () => {
    const z = rand() * 2 - 1, a = rand() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    return { c: [r * Math.cos(a), z, r * Math.sin(a)], size: 0.015 + rand() ** 3 * 0.12 };
  });
  return canvasTexture(1024, 512, (img) =>
    sphereNoise(img, (_lat, _lon, p) => {
      let v = 0.42 + 0.35 * (fbm3(p[0] * 3, p[1] * 3, p[2] * 3, 6, 11) - 0.5) + 0.12 * (fbm3(p[0] * 14, p[1] * 14, p[2] * 14, 3, 5) - 0.5);
      for (const k of craters) {
        const d = Math.hypot(p[0] - k.c[0], p[1] - k.c[1], p[2] - k.c[2]) / k.size;
        if (d < 1.25) v += d < 0.85 ? -0.09 * (1 - d) : 0.12 * (1.25 - d);
      }
      const c = Math.max(0, Math.min(1, v)) * 255;
      return [c * 1.02, c * 0.97, c * 0.9];
    }));
}

function uranusTexture(): THREE.Texture {
  return canvasTexture(512, 256, (img) =>
    sphereNoise(img, (lat, _lon, p) => {
      const band = 0.03 * Math.sin(lat * 9) + 0.04 * (fbm3(p[0] * 2, p[1] * 18, p[2] * 2, 4, 3) - 0.5);
      const polar = 0.06 * Math.max(0, Math.sin(lat));
      return [(0.62 + band + polar) * 255, (0.86 + band + polar) * 255, (0.9 + band) * 255];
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

/** Saturn's rings: transmission profile from the known ring regions (km from Saturn's centre). */
function ringTexture(inner: number, outer: number): THREE.Texture {
  const regions: [number, number, number][] = [
    [74_658, 92_000, 0.18], // C ring
    [92_000, 117_580, 0.95], // B ring
    [117_580, 122_170, 0.06], // Cassini Division
    [122_170, 133_423, 0.62], // A ring
    [133_423, 133_745, 0.0], // Encke Gap
    [133_745, 136_775, 0.55], // A ring outer part
    [140_100, 140_300, 0.5], // F ring
  ];
  const w = 1024;
  const rand = mulberry32(3);
  const ripple = Array.from({ length: w }, () => rand());
  return canvasTexture(w, 4, (img) => {
    for (let x = 0; x < w; x++) {
      const r = inner + ((x + 0.5) / w) * (outer - inner);
      let a = 0;
      for (const [r0, r1, op] of regions) if (r >= r0 && r < r1) a = op;
      a *= 0.8 + 0.4 * ripple[x];
      const t = (r - inner) / (outer - inner);
      const col = [222 - 40 * t, 200 - 45 * t, 160 - 50 * t];
      for (let y = 0; y < 4; y++) {
        const o = (y * w + x) * 4;
        img.data[o] = col[0];
        img.data[o + 1] = col[1];
        img.data[o + 2] = col[2];
        img.data[o + 3] = Math.min(255, a * 255);
      }
    }
  });
}

// ---------- shaders ----------

const earthVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv;
varying vec3 vNormalW;
void main() {
  vUv = uv;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;

const earthFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform vec3 uSunDir;
varying vec2 vUv;
varying vec3 vNormalW;
void main() {
  #include <logdepthbuf_fragment>
  float l = dot(normalize(vNormalW), uSunDir);
  vec3 day = texture2D(uDay, vUv).rgb * (0.06 + 1.1 * max(l, 0.0));
  vec3 night = texture2D(uNight, vUv).rgb * 1.6;
  float k = smoothstep(-0.12, 0.1, l);
  gl_FragColor = vec4(mix(night, day, k), 1.0);
  #include <colorspace_fragment>
}`;

const glowVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vNormalV;
varying vec3 vNormalW;
varying vec3 vViewDir;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormalV = normalize(normalMatrix * normal);
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vViewDir = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const atmosphereFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uSunDir;
uniform vec3 uColor;
varying vec3 vNormalV;
varying vec3 vNormalW;
varying vec3 vViewDir;
void main() {
  #include <logdepthbuf_fragment>
  float rim = pow(1.0 - max(dot(vNormalV, vViewDir), 0.0), 3.0);
  float lit = smoothstep(-0.3, 0.4, dot(vNormalW, uSunDir));
  gl_FragColor = vec4(uColor * rim * lit * 1.6, rim * lit);
}`;

const sunFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
varying vec3 vNormalV;
varying vec3 vNormalW;
varying vec3 vViewDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.1; a *= 0.5; }
  return s;
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 p = vNormalW * 18.0;
  float g = fbm(p + vec3(0.0, uTime * 0.05, uTime * 0.03));
  float spots = smoothstep(0.72, 0.8, fbm(vNormalW * 3.0 + 7.0));
  float mu = max(dot(vNormalV, vViewDir), 0.0);
  float limb = 0.4 + 0.6 * pow(mu, 0.5); // limb darkening
  vec3 c = mix(vec3(1.0, 0.55, 0.12), vec3(1.0, 0.93, 0.7), g);
  c *= limb * (1.0 - 0.6 * spots);
  gl_FragColor = vec4(c * 1.25, 1.0);
}`;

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
let hdBusy = false;

function hdFile(id: string): (done: (t: THREE.Texture) => void) => void {
  return (done) => loader.load(`${TEX}hd/${id}.jpg`, (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    done(t);
  }, undefined, () => done(null as unknown as THREE.Texture));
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

export function createPlanet(id: string, radius: number): PlanetVisual {
  const geo = new THREE.SphereGeometry(radius, 96, 48);
  const body = new THREE.Group();
  const spin = new THREE.Group();
  body.add(spin);
  const extras: { update?: (sunDir: THREE.Vector3) => void } = {};

  if (id === "earth") {
    const uniforms = {
      uDay: { value: tex("earth_day.jpg") },
      uNight: { value: tex("earth_night.jpg") },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    };
    spin.add(new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms, vertexShader: earthVertex, fragmentShader: earthFragment })));
    const cloudMat = new THREE.MeshStandardMaterial({ map: tex("earth_clouds.png"), transparent: true, depthWrite: false, roughness: 1 });
    const clouds = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.008, 96, 48), cloudMat);
    spin.add(clouds);
    // the detailed cloud map is a grey JPEG: it serves as both colour and transparency
    const baseClouds = cloudMat.map;
    hdEntries.push({
      mesh: clouds, load: hdFile("earth_clouds"), state: "idle", tex: null, px: 0,
      apply(t) {
        cloudMat.map = t ?? baseClouds;
        cloudMat.alphaMap = t;
        cloudMat.needsUpdate = true;
      },
    });
    const atmo = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.035, 64, 32),
      new THREE.ShaderMaterial({
        uniforms: { uSunDir: uniforms.uSunDir, uColor: { value: new THREE.Color(0.35, 0.6, 1.0) } },
        vertexShader: glowVertex, fragmentShader: atmosphereFragment,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    body.add(atmo);
    extras.update = (sunDir) => uniforms.uSunDir.value.copy(sunDir);
  } else {
    const maps: Record<string, string> = {
      venus: "venus.jpg", mars: "mars.jpg", jupiter: "jupiter.jpg", neptune: "neptune.jpg",
    };
    const map = id === "saturn" ? saturnTexture() : maps[id] ? tex(maps[id]) : id === "mercury" ? mercuryTexture() : uranusTexture();
    // NASA's Saturn map is very saturated; tone it toward the observed pale gold
    const color = id === "saturn" ? new THREE.Color(0.92, 0.88, 0.8) : new THREE.Color(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ map, color, roughness: 1, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    spin.add(mesh);
    if (id === "saturn") {
      // the detailed Saturn gets the same polar hexagon painted in
      hdEntries.push({
        mesh, state: "idle", tex: null, px: 0,
        load: (done) => { saturnTexture("hd/saturn.jpg", 4096, 2048, done); },
        apply(t) { mat.map = t ?? map; mat.needsUpdate = true; },
      });
    } else if (id !== "uranus") {
      hdMap(mesh, id, mat);
    }
    if (id === "venus" || id === "mars" || id === "neptune" || id === "uranus") {
      const tint: Record<string, [number, number, number]> = {
        venus: [1.0, 0.85, 0.55], mars: [1.0, 0.6, 0.45], neptune: [0.35, 0.55, 1.0], uranus: [0.55, 0.9, 1.0],
      };
      const sunDir = { value: new THREE.Vector3(1, 0, 0) };
      body.add(new THREE.Mesh(
        new THREE.SphereGeometry(radius * 1.03, 64, 32),
        new THREE.ShaderMaterial({
          uniforms: { uSunDir: sunDir, uColor: { value: new THREE.Color(...tint[id]) } },
          vertexShader: glowVertex, fragmentShader: atmosphereFragment,
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        }),
      ));
      extras.update = (d) => sunDir.value.copy(d);
    }
    if (id === "saturn") {
      const km = radius / 58_232;
      const inner = 74_000, outer = 140_400;
      const ringGeo = new THREE.RingGeometry(inner * km, outer * km, 256, 1);
      const pos = ringGeo.attributes.position as THREE.BufferAttribute;
      const uv = ringGeo.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) {
        const r = Math.hypot(pos.getX(k), pos.getY(k)) / km;
        uv.setXY(k, (r - inner) / (outer - inner), 0.5);
      }
      // Sunlight grazes the rings around Saturn's 2025 equinox, so plain lighting leaves them
      // almost black; a little emission stands in for light scattered inside the rings.
      const ringMap = ringTexture(inner, outer);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshStandardMaterial({
        map: ringMap, emissiveMap: ringMap, emissive: new THREE.Color(0.32, 0.3, 0.27),
        transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 1,
      }));
      ring.rotation.x = -Math.PI / 2; // ring plane = equator (local xz)
      body.add(ring);
    }
  }

  return {
    body,
    update(jd, sunDir) {
      orientation(id, jd, body.quaternion);
      extras.update?.(sunDir);
    },
  };
}

export function createSun(radius: number): { mesh: THREE.Mesh; update(jd: number, time: number): void } {
  const uniforms = { uTime: { value: 0 } };
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 96, 48),
    new THREE.ShaderMaterial({ uniforms, vertexShader: glowVertex, fragmentShader: sunFragment }),
  );
  return {
    mesh,
    update(jd, time) {
      orientation("sun", jd, mesh.quaternion);
      uniforms.uTime.value = time;
    },
  };
}

export function createMoon(radius: number): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({ map: tex("moon.jpg"), roughness: 1, metalness: 0 });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 128, 64), mat);
  hdMap(mesh, "moon", mat);
  return mesh;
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
export function rockGeometry(seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed * 7919 + 13);
  // merge the icosphere's per-face vertices so normals are smooth, not faceted
  const ico = new THREE.IcosahedronGeometry(1, 6);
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
