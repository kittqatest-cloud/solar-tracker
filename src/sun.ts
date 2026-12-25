// The Sun: boiling granules, spots with bright plages around them, loops of hot plasma over the
// active regions, flames along the edge and a corona with streamers. A drawing after what the solar
// telescopes show, not today's picture of the Sun: the spots are not where they are right now.
import * as THREE from "three";
import { mulberry32 } from "./noise";

const NOISE = /* glsl */ `
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < OCTAVES; i++) { s += a * noise(p); p = p * 2.07 + 11.3; a *= 0.5; }
  return s;
}`;

const vertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vDir;
varying vec3 vN;
varying vec3 vP;
void main() {
  vDir = normalize(position);
  vN = normalize(normalMatrix * vDir);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vP = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const surface = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform vec4 uRegions[REGIONS]; // direction, size
varying vec3 vDir;
varying vec3 vN;
varying vec3 vP;
${NOISE}
void main() {
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vDir);
  float mu = max(dot(normalize(vN), normalize(-vP)), 0.0);
  float px = length(fwidth(d));
  float t = uTime * 0.02;
  // slow large-scale churning, bent into filaments
  vec3 w = vec3(fbm(d * 4.0 + t), fbm(d * 4.0 + 17.0 - t), fbm(d * 4.0 + 41.0));
  float big = fbm(d * 7.0 + w * 2.6);
  float thread = 1.0 - abs(2.0 * fbm(d * 13.0 + w * 5.0 - t) - 1.0);
  // granules: hot cells with dark lanes, only while they are bigger than a pixel
  float near = 1.0 - smoothstep(0.004, 0.02, px), close = 1.0 - smoothstep(0.0012, 0.005, px);
  // two lattices turned against each other, so the cells do not line up in squares
  vec3 d2 = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6) * d;
  vec3 bend = w * 6.0;
  float cells = mix(0.5, 0.5 + 0.8 * (noise(d * 95.0 + bend + vec3(0.0, uTime * 0.12, 0.0)) + noise(d2 * 122.0 + bend.yzx) - 1.0), near);
  cells = mix(cells, 0.45 * cells + 0.55 * (0.5 + 0.8 * (noise(d * 300.0 + bend * 2.0 + vec3(uTime * 0.2, 0.0, 0.0)) + noise(d2 * 390.0 + bend.zxy * 2.0) - 1.0)), close);
  // active regions
  float umbra = 0.0, penumbra = 0.0, plage = 0.0;
  for (int i = 0; i < REGIONS; i++) {
    float r = distance(d, uRegions[i].xyz) / uRegions[i].w;
    if (r > 6.0) continue;
    float wob = (fbm(d * 60.0 + float(i) * 7.0) - 0.5) * 1.1;
    float q = r + wob;
    umbra = max(umbra, 1.0 - smoothstep(0.45, 0.62, q));
    penumbra = max(penumbra, 1.0 - smoothstep(0.95, 1.2, q));
    plage = max(plage, (1.0 - smoothstep(1.0, 5.0, r)) * smoothstep(0.42, 0.72, thread));
  }
  float heat = 0.40 + 0.34 * big + 0.24 * (thread - 0.5) + 0.34 * (cells - 0.5) + 0.42 * plage;
  heat *= 0.52 + 0.48 * pow(mu, 0.55);         // the edge is cooler and redder
  heat = mix(heat, heat * 0.52, penumbra);
  heat = mix(heat, 0.05, umbra);
  vec3 c = mix(vec3(0.20, 0.025, 0.0), vec3(0.93, 0.28, 0.02), smoothstep(0.0, 0.36, heat));
  c = mix(c, vec3(1.0, 0.63, 0.13), smoothstep(0.3, 0.58, heat));
  c = mix(c, vec3(1.0, 0.93, 0.66), smoothstep(0.54, 0.92, heat));
  c += vec3(1.0, 0.36, 0.06) * pow(1.0 - mu, 4.0) * 0.55; // thin glowing chromosphere at the limb
  gl_FragColor = vec4(c, 1.0);
}`;

const coronaVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uRadius;
uniform float uDist; // camera distance in solar radii
varying vec2 vQ;
void main() {
  // a card that always faces the camera; vQ counts in apparent solar radii
  float edge = uDist / sqrt(max(uDist * uDist - 1.0, 0.02)); // the visible limb is a bit wider than the radius
  vQ = position.xy * EXTENT;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * EXTENT * uRadius * edge;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const corona = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform vec2 uAxis; // the Sun's north on screen
varying vec2 vQ;
${NOISE}
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vQ);
  if (r < 0.97 || r > EXTENT) discard;
  vec2 e = vQ / r;
  float h = r - 1.0;
  float lat = dot(e, uAxis);                       // +1 at the north pole
  float belt = 1.0 - lat * lat;                    // streamers grow from the equator
  float t = uTime * 0.015;
  float rays = fbm(vec3(e * 3.2, t + h * 0.12)) * 0.65 + fbm(vec3(e * 11.0, t * 1.6 + h * 0.2)) * 0.35;
  rays = smoothstep(0.26, 0.72, rays);
  float plume = smoothstep(0.35, 0.8, noise(vec3(e * 34.0, 3.0 + t))) * (1.0 - belt);
  float inner = exp(-h * 7.0), mid = exp(-h * (2.3 - 0.9 * belt * rays)), far = 1.0 / (1.0 + 10.0 * h * h);
  float glow = 0.85 * inner + mid * (0.16 + 0.55 * rays * (0.35 + 0.65 * belt) + 0.18 * plume) + 0.05 * far;
  glow *= 1.0 - smoothstep(EXTENT * 0.55, EXTENT, r);
  vec3 col = mix(vec3(1.0, 0.45, 0.12), vec3(1.0, 0.82, 0.58), smoothstep(0.0, 0.8, h)) * glow;
  // flames and spicules hugging the limb
  float lick = fbm(vec3(e * 26.0, uTime * 0.05 - h * 7.0)) + 0.55 * fbm(vec3(e * 7.0, 9.0 + t));
  float reach = 0.012 + 0.10 * pow(smoothstep(0.62, 1.05, lick), 2.0);
  float flame = (1.0 - smoothstep(0.0, reach, h)) * smoothstep(-0.03, 0.0, h);
  col += vec3(1.0, 0.33, 0.07) * flame * 0.95;
  col *= smoothstep(0.97, 1.0, r);
  gl_FragColor = vec4(col, 1.0);
}`;

const loopVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aSeed;
varying vec2 vUv;
varying float vSeed;
varying float vFace;
void main() {
  vUv = uv; vSeed = aSeed;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vFace = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const loopFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
varying vec2 vUv;
varying float vSeed;
varying float vFace;
${NOISE}
void main() {
  #include <logdepthbuf_fragment>
  float flow = fbm(vec3(vUv.x * 9.0 - uTime * 0.12 * (0.5 + vSeed), vSeed * 40.0, uTime * 0.03));
  float breathe = 0.55 + 0.45 * sin(uTime * (0.06 + 0.08 * vSeed) + vSeed * 30.0);
  float a = pow(vFace, 1.6) * smoothstep(0.25, 0.75, flow) * breathe * 0.75;
  gl_FragColor = vec4(mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.86, 0.6), flow) * a, 1.0);
}`;

const EXTENT = 7;

export interface SunVisual {
  mesh: THREE.Mesh; // the ball, turning with the Sun
  halo: THREE.Mesh; // the corona, facing the camera
  update(quaternion: THREE.Quaternion, camera: THREE.PerspectiveCamera, time: number): void;
}

export function createSunVisual(radius: number): SunVisual {
  const rand = mulberry32(1610);
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const time = { value: 0 };
  // spots come in pairs, 8 to 32 degrees from the equator
  const regions: THREE.Vector4[] = [];
  const pairs: [THREE.Vector3, THREE.Vector3, number][] = [];
  for (let k = 0; k < 6; k++) {
    const lat = (k % 2 ? -1 : 1) * (8 + rand() * 24) * (Math.PI / 180), lon = (k / 6) * Math.PI * 2 + rand() * 0.6;
    const size = 0.022 + rand() * 0.028, gap = 0.1 + rand() * 0.07;
    const at = (la: number, lo: number) => new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo));
    const a = at(lat, lon), b = at(lat * 1.12, lon + gap);
    regions.push(new THREE.Vector4(a.x, a.y, a.z, size), new THREE.Vector4(b.x, b.y, b.z, size * 0.62));
    pairs.push([a, b, size]);
  }
  const octaves = { OCTAVES: touch ? 3 : 5 };
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 192, 96),
    new THREE.ShaderMaterial({
      uniforms: { uTime: time, uRegions: { value: regions } }, defines: { ...octaves, REGIONS: regions.length },
      vertexShader: vertex, fragmentShader: surface,
    }),
  );

  // plasma loops joining the two spots of a pair
  const geos: THREE.BufferGeometry[] = [];
  for (const [a, b, size] of pairs) {
    for (let k = 0; k < 9; k++) {
      const jitter = () => new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(size * 1.9);
      const p = a.clone().add(jitter()).normalize(), q = b.clone().add(jitter()).normalize();
      const lean = jitter().multiplyScalar(1.4), top = 0.04 + 0.085 * rand() + size;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16, up = Math.sin(t * Math.PI);
        pts.push(p.clone().lerp(q, t).normalize().addScaledVector(lean, up).normalize().multiplyScalar(0.997 + top * up ** 0.8));
      }
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.0022 + rand() * 0.0022, 5);
      g.setAttribute("aSeed", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(rand()), 1));
      geos.push(g);
    }
  }
  const loopMat = new THREE.ShaderMaterial({
    uniforms: { uTime: time }, defines: { OCTAVES: 3 }, vertexShader: loopVertex, fragmentShader: loopFragment,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const loops = new THREE.Group();
  for (const g of geos) { g.scale(radius, radius, radius); loops.add(new THREE.Mesh(g, loopMat)); }
  mesh.add(loops);

  const axis = { value: new THREE.Vector2(0, 1) }, dist = { value: 10 };
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { uTime: time, uAxis: axis, uRadius: { value: radius }, uDist: dist },
      defines: { OCTAVES: touch ? 3 : 4, EXTENT: EXTENT.toFixed(1) },
      vertexShader: coronaVertex, fragmentShader: corona, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }),
  );
  halo.frustumCulled = false;
  halo.renderOrder = 2;

  const north = new THREE.Vector3();
  return {
    mesh, halo,
    update(quaternion, camera, now) {
      mesh.quaternion.copy(quaternion);
      time.value = now % 20000;
      dist.value = Math.max(camera.position.length() / radius, 1.02);
      loops.visible = dist.value < 60;
      halo.visible = dist.value < 1200;
      north.set(0, 1, 0).applyQuaternion(quaternion).transformDirection(camera.matrixWorldInverse);
      const len = Math.hypot(north.x, north.y);
      if (len > 1e-3) axis.value.set(north.x / len, north.y / len);
    },
  };
}
