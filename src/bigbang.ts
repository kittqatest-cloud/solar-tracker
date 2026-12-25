// The opening: a point of light, a flash, a sea of glowing plasma that cools from blue-white to deep
// red and clears; its matter then gathers into the threads of the cosmic web, where the first galaxies
// light up. An illustration of the idea, not a simulation: billions of years pass in ten seconds.
import * as THREE from "three";
import { mulberry32 } from "./noise";

/** Length of the whole sequence, seconds; the last FADE seconds dissolve into the galaxy scene. */
export const BANG_S = 11;
export const BANG_FADE_S = 2.6;
const FLASH_AT = 1.3;

export const ERAS: { from: number; to: number; title: string; sub: string }[] = [
  { from: 0, to: 3.4, title: "The Big Bang", sub: "Большой взрыв · 13,8 млрд лет назад" },
  { from: 4.1, to: 6.3, title: "First atoms", sub: "Первые атомы · через 380 тысяч лет" },
  { from: 6.7, to: 9.0, title: "First stars and galaxies", sub: "Первые звёзды и галактики · сотни млн лет спустя" },
];

export interface BigBang {
  /** Draws the sequence at time t (seconds) with the given strength; returns the white flash (0..1). */
  render(renderer: THREE.WebGLRenderer, t: number, strength: number, aspect: number): number;
  /** How much of the bang is still visible over the galaxy scene (0..1). */
  visibility(t: number): number;
  /** Compiles everything ahead of the show. */
  warm(renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}

const NOISE = /* glsl */ `
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < OCT; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }`;

const HEAT = /* glsl */ `
vec3 heat(float k) { // 1: just after the flash, 0: cooled down
  vec3 c = mix(vec3(0.16, 0.02, 0.03), vec3(0.75, 0.16, 0.05), smoothstep(0.0, 0.28, k));
  c = mix(c, vec3(1.0, 0.52, 0.16), smoothstep(0.22, 0.48, k));
  c = mix(c, vec3(1.0, 0.87, 0.6), smoothstep(0.44, 0.7, k));
  return mix(c, vec3(0.8, 0.89, 1.0), smoothstep(0.68, 0.96, k));
}`;

const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const plasmaFragment = /* glsl */ `
uniform float uT;      // seconds since the flash; negative before it
uniform float uAspect;
varying vec2 vUv;
${NOISE}
${HEAT}
void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0) * 2.0;
  float r = length(p);
  vec3 col = vec3(0.0);
  if (uT < 0.0) {
    // the singularity: a hard point, a breathing halo and thin rings of light falling in
    float k = 1.0 + uT / ${FLASH_AT.toFixed(1)};
    float beat = 0.5 + 0.5 * sin(uT * 9.0);
    float point = exp(-r * r * 9000.0) * 1.6 + exp(-r * (46.0 - 26.0 * k)) * (0.35 + 0.4 * k + 0.2 * beat * k);
    float ring = 0.0;
    for (int i = 0; i < 3; i++) {
      float f = fract(k * 1.5 + float(i) / 3.0), at = 0.62 * (1.0 - f) * (1.0 - f);
      ring += exp(-pow((r - at) / 0.006, 2.0)) * f * (1.0 - f) * k;
    }
    float glint = exp(-abs(p.y) * 260.0) * exp(-abs(p.x) * 5.0) * k * k;
    col = vec3(0.86, 0.92, 1.0) * point + vec3(0.45, 0.62, 1.0) * (ring * 0.9 + glint * 0.7);
  } else {
    float k = clamp(1.0 - uT / 4.2, 0.0, 1.0);
    float front = 2.9 * (1.0 - exp(-uT * 1.9));          // the fireball's edge runs off the screen
    float grow = 0.35 + 1.5 * (1.0 - exp(-uT * 0.8));    // the pattern itself stretches with space
    vec3 q = vec3(p / grow * 1.7, uT * 0.22);
    vec3 w = vec3(fbm(q), fbm(q + 5.2), fbm(q + 9.7));
    float cloud = fbm(q * 1.6 + w * 2.4);
    float veins = 1.0 - abs(2.0 * fbm(q * 2.3 + w * 3.6 + 3.0) - 1.0);
    vec2 e = p / max(r, 1e-3);
    float rays = pow(fbm(vec3(e * 5.0, uT * 0.12 + r * 0.25)), 2.0) * exp(-uT * 0.9);
    float body = smoothstep(front, front * 0.55, r);
    float density = smoothstep(0.25, 0.75, cloud) * 0.75 + pow(veins, 5.0) * 0.55;
    float temp = clamp(k * (0.78 + 0.5 * cloud) + 0.22 * exp(-r * 1.2) * k, 0.0, 1.0);
    float clear = 1.0 - smoothstep(2.1, 4.6, uT);         // atoms form and the fog lifts
    col = heat(temp) * (density * body * (0.35 + 1.0 * k) + rays * 1.3) * clear;
    col += heat(min(1.0, k + 0.2)) * exp(-r * (1.1 + uT * 1.4)) * exp(-uT * 0.75) * 1.7;
    float shock = exp(-pow((r - front * 0.92) / (0.05 + 0.05 * uT), 2.0)) * exp(-uT * 1.5);
    col += vec3(0.75, 0.86, 1.0) * shock * 0.8;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const copyFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uK;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(uMap, vUv).rgb * uK;
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; // no banding in the dark reds
  gl_FragColor = vec4(c, 1.0);
}`;

const matterVertex = /* glsl */ `
attribute vec3 aDir;
attribute vec3 aHome;
attribute vec3 aInfo; // seed, size, 1 near a node of the web
uniform float uT;
uniform float uPx;
varying vec3 vColor;
varying float vA;
${HEAT}
void main() {
  float e = max(uT, 0.0);
  float gather = smoothstep(2.0 + aInfo.x * 1.4, 5.6 + aInfo.x * 1.6, e);
  vec3 burst = aDir * 46.0 * (1.0 - exp(-e * 0.62));
  vec3 at = mix(burst, aHome, gather);
  at += 0.5 * sin(vec3(1.7, 2.3, 1.1) * (aInfo.x * 40.0) + e * 0.35) * (1.0 - gather * 0.8);
  vec4 mv = modelViewMatrix * vec4(at, 1.0);
  float k = clamp(1.0 - e / 4.0, 0.0, 1.0);
  vec3 web = mix(vec3(0.3, 0.38, 0.95), vec3(1.0, 0.72, 0.5), aInfo.z);
  vColor = mix(heat(k * (0.8 + 0.4 * aInfo.x)), web, smoothstep(2.6, 5.4, e));
  float dist = max(-mv.z, 0.01);
  float size = uPx * aInfo.y * (1.0 + 1.6 * k + 1.1 * gather) / dist;
  vA = smoothstep(0.0, 0.25, uT) * smoothstep(0.3, 2.2, dist) * (0.4 + 0.6 * k + 1.25 * gather);
  vA *= min(1.0, 0.25 + 0.75 * size / 1.6);
  gl_PointSize = clamp(size, 1.4, 26.0);
  gl_Position = projectionMatrix * mv;
}`;

const matterFragment = /* glsl */ `
uniform float uK;
varying vec3 vColor;
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 4.5) - 0.011;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(vColor * a * vA * uK, 1.0);
}`;

const galaxyVertex = /* glsl */ `
attribute vec4 aInfo; // birth, size, turn, squash
attribute vec3 color;
uniform float uT;
uniform float uPx;
varying vec3 vColor;
varying vec4 vInfo;
varying float vA;
varying float vSpin;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float age = uT - aInfo.x, dist = max(-mv.z, 0.01);
  vA = smoothstep(0.0, 1.2, age) * (1.0 + 1.4 * exp(-pow((age - 0.5) * 2.6, 2.0))) * smoothstep(0.8, 4.0, dist);
  vColor = color; vInfo = aInfo; vSpin = aInfo.z + age * 0.25;
  gl_PointSize = clamp(uPx * aInfo.y / dist, 2.0, 190.0);
  gl_Position = projectionMatrix * mv;
}`;

const galaxyFragment = /* glsl */ `
uniform float uK;
varying vec3 vColor;
varying vec4 vInfo;
varying float vA;
varying float vSpin;
void main() {
  vec2 p = (gl_PointCoord - 0.5) * 2.0;
  float c = cos(vInfo.z), s = sin(vInfo.z);
  p = mat2(c, -s, s, c) * p;
  p.y /= vInfo.w;
  float r = length(p);
  if (r > 1.0) discard;
  float arms = 0.5 + 0.5 * cos(2.0 * atan(p.y, p.x) - log(r + 0.04) * 5.5 + vSpin * 2.0);
  float disc = exp(-r * 4.2) * (0.35 + 0.95 * arms), core = exp(-r * r * 60.0) * 1.3;
  float edge = smoothstep(1.0, 0.6, r);
  gl_FragColor = vec4((vColor * disc + vec3(1.0, 0.86, 0.68) * core) * vA * edge * uK, 1.0);
}`;

export function createBigBang(): BigBang {
  const rand = mulberry32(1380);
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const uT = { value: -FLASH_AT }, uK = { value: 1 }, uPx = { value: 800 };
  const own: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(o: T): T => { own.push(o); return o; };

  // the plasma is soft, so it is drawn at half size and stretched
  const target = keep(new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, type: THREE.HalfFloatType }));
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const plane = keep(new THREE.PlaneGeometry(2, 2));
  const plasma = keep(new THREE.ShaderMaterial({
    uniforms: { uT, uAspect: { value: 1 } }, defines: { OCT: touch ? 3 : 5 },
    vertexShader: quadVertex, fragmentShader: plasmaFragment, depthTest: false, depthWrite: false,
  }));
  const copy = keep(new THREE.ShaderMaterial({
    uniforms: { uMap: { value: target.texture }, uK }, vertexShader: quadVertex, fragmentShader: copyFragment,
    depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
  }));
  const plasmaScene = new THREE.Scene(), copyScene = new THREE.Scene();
  for (const [sc, mat] of [[plasmaScene, plasma], [copyScene, copy]] as const) {
    const m = new THREE.Mesh(plane, mat);
    m.frustumCulled = false;
    sc.add(m);
  }

  // the cosmic web: nodes, and threads from each to its nearest neighbours
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 400);
  const nodes = Array.from({ length: 110 }, () => new THREE.Vector3((rand() - 0.5) * 84, (rand() - 0.5) * 56, (rand() - 0.5) * 84));
  const threads: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [];
  for (const a of nodes) {
    const near = nodes.filter((b) => b !== a).sort((p, q) => p.distanceToSquared(a) - q.distanceToSquared(a)).slice(0, 3);
    for (const b of near) threads.push([a, b, new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(13)]);
  }
  const gauss = () => (rand() + rand() + rand() + rand() - 2) * 0.9;
  const n = touch ? 20000 : 46000;
  const dir = new Float32Array(n * 3), home = new Float32Array(n * 3), info = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let k = 0; k < n; k++) {
    const u = rand() * 2 - 1, a = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u), speed = 0.12 + rand() ** 1.7;
    dir.set([s * Math.cos(a) * speed, u * speed, s * Math.sin(a) * speed], k * 3);
    let node = 0;
    if (rand() < 0.27) {
      const spread = 0.5 + 1.5 * rand();
      v.copy(nodes[Math.floor(rand() * nodes.length)]).add(new THREE.Vector3(gauss() * spread, gauss() * spread, gauss() * spread));
      node = 1 - spread / 2.4;
    } else {
      const [p, q, bend] = threads[Math.floor(rand() * threads.length)];
      const t = rand(), w = 0.22 + 0.75 * (4 * t * (1 - t));
      v.copy(p).lerp(q, t).addScaledVector(bend, 4 * t * (1 - t) * 0.5).add(new THREE.Vector3(gauss() * w, gauss() * w, gauss() * w));
    }
    home.set([v.x, v.y, v.z], k * 3);
    info.set([rand(), 0.035 + 0.06 * rand() ** 3, node], k * 3);
  }
  const matter = keep(new THREE.BufferGeometry());
  matter.setAttribute("position", new THREE.BufferAttribute(home, 3));
  matter.setAttribute("aHome", new THREE.BufferAttribute(home, 3));
  matter.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
  matter.setAttribute("aInfo", new THREE.BufferAttribute(info, 3));
  const additive = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending } as const;
  const cloud = new THREE.Points(matter, keep(new THREE.ShaderMaterial({ uniforms: { uT, uPx, uK }, vertexShader: matterVertex, fragmentShader: matterFragment, ...additive })));
  cloud.frustumCulled = false;
  scene.add(cloud);

  const gp: number[] = [], gi: number[] = [], gc: number[] = [];
  for (const node of nodes) {
    for (let k = 0; k < 3; k++) {
      gp.push(node.x + gauss() * 1.6, node.y + gauss() * 1.6, node.z + gauss() * 1.6);
      gi.push(4.6 + rand() * 2.6, (k ? 0.8 : 2.1) * (0.6 + rand()), rand() * Math.PI, 0.3 + 0.65 * rand());
      const blue = rand();
      gc.push(0.55 + 0.45 * (1 - blue), 0.68, 0.6 + 0.4 * blue);
    }
  }
  const galaxies = keep(new THREE.BufferGeometry());
  galaxies.setAttribute("position", new THREE.Float32BufferAttribute(gp, 3));
  galaxies.setAttribute("aInfo", new THREE.Float32BufferAttribute(gi, 4));
  galaxies.setAttribute("color", new THREE.Float32BufferAttribute(gc, 3));
  const lights = new THREE.Points(galaxies, keep(new THREE.ShaderMaterial({ uniforms: { uT, uPx, uK }, vertexShader: galaxyVertex, fragmentShader: galaxyFragment, ...additive })));
  lights.frustumCulled = false;
  scene.add(lights);

  const size = new THREE.Vector2();
  const render = (renderer: THREE.WebGLRenderer, t: number, strength: number, aspect: number): number => {
    const e = t - FLASH_AT;
    renderer.getDrawingBufferSize(size);
    const w = Math.max(2, Math.round(size.x / 2)), h = Math.max(2, Math.round(size.y / 2));
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    uT.value = e;
    uK.value = strength;
    uPx.value = size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    plasma.uniforms.uAspect.value = aspect;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    // one long glide forward, turning a little, so the web opens up around us
    const g = Math.max(e, 0);
    camera.position.set(3 * Math.sin(g * 0.16), 1.6 * Math.sin(g * 0.21), 46 * (1 - Math.exp(-g * 0.9)) + 26 * Math.exp(-g * 0.9) - 2.5 * g);
    camera.rotation.set(-0.01 * g, 0.012 * g, 0.04 * g);
    if (e < 4.8) {
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(plasmaScene, flat);
      renderer.setRenderTarget(null);
      renderer.render(copyScene, flat);
    }
    if (e > 0) renderer.render(scene, camera);
    return e < 0 ? 0 : e < 0.14 ? e / 0.14 : Math.max(0, 1 - (e - 0.14) / 1.3) ** 2;
  };
  return {
    render,
    visibility: (t) => {
      const k = Math.max(0, Math.min(1, (BANG_S - t) / BANG_FADE_S));
      return k * k * (3 - 2 * k);
    },
    warm(renderer) {
      renderer.compile(plasmaScene, flat);
      renderer.compile(copyScene, flat);
      renderer.compile(scene, camera);
    },
    dispose: () => { for (const o of own) o.dispose(); },
  };
}
