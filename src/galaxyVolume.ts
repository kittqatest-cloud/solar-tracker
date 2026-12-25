// The Milky Way as a place, not a picture. From afar the flat Gaia map does the work; as the camera
// comes down, the map steps back wherever its pixels would show, and glowing gas, dark dust and stars
// with real thickness take over. Around the Sun the stars are spread evenly over every scale, from
// 25,000 light-years down to a fraction of one, so all the way in there is something to fly past.
// The gas and stars follow the map's light, but each single one is made up.
import * as THREE from "three";
import { fbm3 } from "./noise";

const starVertex = /* glsl */ `
attribute vec3 color;
attribute float aSize;
uniform float uPx;
uniform float uFade;
uniform float uMax;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(-mv.z, 1e-6), size = uPx * aSize / dist;
  vColor = color * uFade * min(1.0, size * size + 0.05);
  gl_PointSize = clamp(size, 1.4, uMax);
  gl_Position = projectionMatrix * mv;
}`;
const starFragment = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 5.0) - 0.0067;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}`;

const additive = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending } as const;

/** Stars that keep a sensible size on screen however close the camera gets. */
export function starMaterial(px: { value: number }, max = 5): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: { uPx: px, uFade: { value: 1 }, uMax: { value: max } }, vertexShader: starVertex, fragmentShader: starFragment, ...additive });
}

const discVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vW;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const discFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uNear;
varying vec2 vUv;
varying vec3 vW;
void main() {
  vec3 d = cameraPosition - vW;
  float dist = length(d), slope = abs(d.y) / dist;
  float k = smoothstep(uNear * 0.25, uNear, dist) * smoothstep(0.02, 0.3, slope);
  // the overexposed core turns gold as it dims, instead of flat grey
  vec3 c = pow(texture2D(uMap, vUv).rgb, mix(vec3(1.5, 2.3, 4.0), vec3(1.0), smoothstep(0.3, 1.0, k)));
  c *= mix(vec3(1.0, 0.72, 0.42), vec3(1.0), smoothstep(0.35, 1.0, k));
  gl_FragColor = vec4(c * k, 1.0);
  #include <colorspace_fragment>
}`;

/** The flat map; it fades out closer than `near`, where a pixel of it would be seen. */
export function discMaterial(map: THREE.Texture, near: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: { uMap: { value: map }, uNear: { value: near } }, vertexShader: discVertex, fragmentShader: discFragment, ...additive });
}

const puffVertex = /* glsl */ `
attribute vec3 aPos;
attribute vec4 aInfo; // size, turn, which cloud, strength
attribute vec3 aColor;
uniform float uFar;
varying vec2 vUv;
varying vec3 vColor;
varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
  float dist = length(mv.xyz), c = cos(aInfo.y), s = sin(aInfo.y);
  // strongest from inside the disc, a hint of depth from outside, and never a wall in front of the lens
  vA = aInfo.w * mix(0.22, 1.0, 1.0 - smoothstep(uFar * 0.3, uFar, dist)) * smoothstep(0.35 * aInfo.x, 1.5 * aInfo.x, dist);
  mv.xy += mat2(c, -s, s, c) * position.xy * aInfo.x;
  vUv = (uv + vec2(mod(aInfo.z, 2.0), floor(aInfo.z / 2.0))) * 0.5;
  vColor = aColor;
  gl_Position = vA < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
}`;
const puffFragment = /* glsl */ `
uniform sampler2D uCloud;
uniform float uFade;
uniform float uDark;
varying vec2 vUv;
varying vec3 vColor;
varying float vA;
void main() {
  float a = texture2D(uCloud, vUv).r * vA * uFade;
  // additive blending multiplies by alpha, so glowing gas carries its strength in the colour
  gl_FragColor = uDark > 0.5 ? vec4(vColor, a) : vec4(vColor * a, 1.0);
}`;

function cloudAtlas(): THREE.CanvasTexture {
  const n = 128, c = document.createElement("canvas");
  c.width = c.height = n * 2;
  const g = c.getContext("2d")!, img = g.createImageData(n * 2, n * 2);
  for (let k = 0; k < 4; k++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1, r = Math.hypot(u, v);
    let a = 0;
    if (r < 1) {
      const w = fbm3(u * 1.6 + 9 * k, v * 1.6, 2.5, 3, 5 + k);
      const f = fbm3(u * 2.4 + w * 2.2, v * 2.4 + w * 2.2, k * 3.3, 5, 40 + k);
      a = Math.max(0, f - 0.3) * 2.1 * (1 - r) ** 1.3;
    }
    const o = ((y + n * (k >> 1)) * n * 2 + x + n * (k & 1)) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.min(255, a * 255);
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

interface Puff { p: [number, number, number]; size: number; color: [number, number, number]; power: number }
function puffs(list: Puff[], cloud: THREE.Texture, far: number, dark: boolean, rand: () => number): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const quad = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute("position", quad.attributes.position);
  geo.setAttribute("uv", quad.attributes.uv);
  geo.setAttribute("aPos", new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((q) => q.p)), 3));
  geo.setAttribute("aInfo", new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((q) => [q.size, rand() * 6.28, Math.floor(rand() * 4), q.power])), 4));
  geo.setAttribute("aColor", new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((q) => q.color)), 3));
  geo.instanceCount = list.length;
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { uCloud: { value: cloud }, uFade: { value: 1 }, uFar: { value: far }, uDark: { value: dark ? 1 : 0 } },
    vertexShader: puffVertex, fragmentShader: puffFragment, ...additive,
    blending: dark ? THREE.NormalBlending : THREE.AdditiveBlending,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

/** Stars, gas and dust sampled from the map's own light. */
export function galaxyVolume(img: CanvasImageSource, width: number, px: { value: number }, rand: () => number, touch: boolean): THREE.Group {
  const N = 512, c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, N, N);
  const map = g.getImageData(0, 0, N, N).data;
  const gauss = () => (rand() + rand() + rand() + rand() - 2) * 0.85;
  /** Half-thickness, thousands of light-years: a thin disc that swells into the bulge. */
  const thick = (r: number) => 0.42 + 3.1 * Math.exp(-((r / 5.5) ** 2));
  const pick = (power: number): { x: number; z: number; r: number; o: number; lum: number } | null => {
    const ix = Math.floor(rand() * N), iy = Math.floor(rand() * N), o = (iy * N + ix) * 4;
    const lum = (map[o] + map[o + 1] + map[o + 2]) / 765;
    if (rand() > lum ** power * 1.6) return null; // brighter parts of the map get more
    const x = ((ix + rand()) / N - 0.5) * width, z = ((iy + rand()) / N - 0.5) * width, r = Math.hypot(x, z);
    return rand() < 0.75 * Math.exp(-((r / 7) ** 2)) ? null : { x, z, r, o, lum }; // no pile-up in the core
  };
  const group = new THREE.Group();

  const pos: number[] = [], col: number[] = [], size: number[] = [];
  const want = touch ? 42000 : 80000;
  for (let k = 0; k < 3_000_000 && size.length < want; k++) {
    const s = pick(2);
    if (!s) continue;
    pos.push(s.x, gauss() * thick(s.r), s.z);
    const soft = 1.1 - 0.4 * Math.exp(-((s.r / 8) ** 2));
    for (let j = 0; j < 3; j++) col.push(Math.min(1, (map[s.o + j] / 255) * soft + 0.06));
    size.push(0.07 + 0.16 * rand() ** 5);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("aSize", new THREE.Float32BufferAttribute(size, 1));
  const stars = new THREE.Points(geo, starMaterial(px));
  stars.name = "stars";

  const cloud = cloudAtlas();
  const gas: Puff[] = [], dust: Puff[] = [];
  const gasN = touch ? 520 : 1100, dustN = touch ? 160 : 360;
  for (let k = 0; k < 400_000 && gas.length < gasN; k++) {
    const s = pick(1.3);
    if (!s || s.r > 56) continue;
    const top = Math.max(map[s.o], map[s.o + 1], map[s.o + 2], 40) / 255;
    const pink = s.r > 9 && rand() < 0.035; // star-forming regions glow red-pink
    gas.push({
      p: [s.x, gauss() * thick(s.r) * 0.7, s.z], size: 3 + rand() * 6,
      color: pink ? [0.85, 0.3, 0.38] : [(map[s.o] / 255 / top) ** 1.5, (map[s.o + 1] / 255 / top) ** 1.25, (map[s.o + 2] / 255 / top) ** 1.15],
      power: pink ? 0.15 : 0.045 + 0.085 * s.lum,
    });
  }
  for (let k = 0; k < 200_000 && dust.length < dustN; k++) {
    const s = pick(0.8);
    if (!s || s.r < 7 || s.r > 48) continue;
    dust.push({ p: [s.x, gauss() * 0.16, s.z], size: 2 + rand() * 4, color: [0.012, 0.007, 0.004], power: 0.5 });
  }
  const gasMesh = puffs(gas, cloud, 75, false, rand), dustMesh = puffs(dust, cloud, 42, true, rand);
  gasMesh.renderOrder = 1; dustMesh.renderOrder = 2; stars.renderOrder = 3;
  group.add(gasMesh, dustMesh, stars);
  return group;
}

const nearVertex = /* glsl */ `
attribute vec3 color;
attribute vec2 aInfo; // own distance from the Sun, size
uniform float uD;     // the camera's distance from the Sun
uniform float uScale; // device pixels per CSS pixel
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = length(mv.xyz), near = aInfo.x / max(dist, 1e-9);
  // each star shows up when the flight reaches its own scale; from further out it would only blur
  float show = 1.0 - smoothstep(1.6, 7.0, uD / aInfo.x);
  show *= smoothstep(0.004, 0.05, dist / aInfo.x);
  float size = aInfo.y * clamp(0.75 + 0.55 * near, 0.7, 5.0) * uScale;
  vColor = color * show * min(1.0, 0.35 + 0.35 * near);
  gl_PointSize = show < 0.01 ? 0.0 : max(size, 1.3);
  gl_Position = show < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
}`;

/** Everything within 25,000 light-years of the Sun; its own frame is centred on the Sun. */
export function sunSurroundings(rand: () => number, touch: boolean): { group: THREE.Group; update(distance: number): void } {
  const group = new THREE.Group();
  const uD = { value: 100 }, uScale = { value: Math.min(window.devicePixelRatio, 2) };
  const flatten = (r: number) => (r < 0.4 ? 1 : 0.4 / r); // the disc is thin on the large scale, not on the small
  const at = (r: number): [number, number, number] => {
    const u = rand() * 2 - 1, a = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    return [s * Math.cos(a) * r, u * r * flatten(r), s * Math.sin(a) * r];
  };
  const reach = (lo: number, hi: number) => lo * (hi / lo) ** rand(); // evenly over the scales
  const KINDS: [number, number, number][] = [[0.6, 0.74, 1], [0.86, 0.92, 1], [1, 0.96, 0.86], [1, 0.8, 0.52], [1, 0.58, 0.34]];
  const n = touch ? 9000 : 17000, pos: number[] = [], col: number[] = [], info: number[] = [];
  for (let k = 0; k < n; k++) {
    const r = reach(0.00025, 26);
    pos.push(...at(r));
    const c = KINDS[Math.floor(rand() * KINDS.length)], b = 0.35 + 0.65 * rand() ** 2;
    col.push(c[0] * b, c[1] * b, c[2] * b);
    info.push(r, 1.5 + 3.2 * rand() ** 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 2));
  const stars = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: { uD, uScale }, vertexShader: nearVertex, fragmentShader: starFragment, ...additive }));
  stars.frustumCulled = false;
  stars.renderOrder = 5;

  // nebulae: pink where new stars light up hydrogen, blue where dust reflects starlight
  const list: Puff[] = [];
  for (let k = 0; k < (touch ? 90 : 170); k++) {
    const r = reach(0.25, 13), centre = at(r), t = rand();
    const color: [number, number, number] = t < 0.26 ? [0.8, 0.26, 0.34] : t < 0.62 ? [0.2, 0.38, 0.9] : t < 0.78 ? [0.16, 0.5, 0.55] : [0.85, 0.55, 0.3];
    for (let j = 0; j < 3; j++) {
      const w = r * (0.14 + 0.2 * rand());
      list.push({ p: [centre[0] + (rand() - 0.5) * w, centre[1] + (rand() - 0.5) * w * 0.7, centre[2] + (rand() - 0.5) * w], size: r * (0.26 + 0.4 * rand()), color, power: 0.12 });
    }
  }
  const nebulae = puffs(list, cloudAtlas(), 60, false, rand);
  nebulae.renderOrder = 4;
  group.add(nebulae, stars);
  return {
    group,
    update(distance) {
      uD.value = distance;
      nebulae.material.uniforms.uFade.value = 1 - THREE.MathUtils.smoothstep(distance, 14, 42);
      group.visible = distance < 160;
    },
  };
}
