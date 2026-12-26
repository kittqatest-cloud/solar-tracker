// The Milky Way as a place, not a picture. ESA's Gaia map is split into light and dust
// (data/prepare_galaxy.py), and every pixel follows its own ray through a disc of real thickness:
// a thin layer of dust inside a thicker layer of stars, and a bar and bulge standing out of it. So the
// dust lanes hide what is behind them, the disc shows its edge, and from the inside it closes into
// the band we see in the night sky. Around the Sun the stars are spread evenly over every scale, from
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
uniform float uHaze; // dust in the plane swallows the far stars
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(-mv.z, 1e-6), size = uPx * aSize / dist;
  vColor = color * uFade * exp(-dist * uHaze) * min(1.0, size * size + 0.05);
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
  return new THREE.ShaderMaterial({ uniforms: { uPx: px, uFade: { value: 1 }, uMax: { value: max }, uHaze: { value: 0 } }, vertexShader: starVertex, fragmentShader: starFragment, ...additive });
}

/** Width of the map in thousands of light-years (40 kpc, by the distance rings of ESA's labelled copy). */
export const GALAXY_SIZE = 130.5;
/** The Sun's place on it: 8.2 kpc, or 26,600 light-years, from the centre, at 6 o'clock. */
export const SUN_Z = 0.2036 * GALAXY_SIZE;

const screenVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vRay;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uAhead;
void main() {
  vUv = uv;
  vRay = uAhead + position.x * uRight + position.y * uUp;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const volumeFragment = /* glsl */ `
precision highp sampler3D;
uniform sampler2D uLight; // RGB starlight without the dust
uniform sampler2D uDust;  // R dust, G glowing hydrogen
uniform sampler3D uNoise;
uniform vec3 uEye;        // the camera in the galaxy's own frame, thousands of light-years
uniform float uPixel;     // width of a pixel at unit distance
varying vec3 vRay;
const float S = ${GALAXY_SIZE.toFixed(1)}, H = 8.0, R = 65.0;
void main() {
  vec3 rd = normalize(vRay), ro = uEye;
  // the part of the ray inside a flat cylinder round the disc
  float t0 = 0.0, t1 = 1e6;
  if (abs(rd.y) > 1e-5) {
    float a = (-H - ro.y) / rd.y, b = (H - ro.y) / rd.y;
    t0 = max(t0, min(a, b)); t1 = min(t1, max(a, b));
  } else if (abs(ro.y) > H) discard;
  float qa = dot(rd.xz, rd.xz), qb = dot(ro.xz, rd.xz), qd = qb * qb - qa * (dot(ro.xz, ro.xz) - R * R);
  if (qd < 0.0) discard;
  qd = sqrt(qd);
  t0 = max(t0, (-qb - qd) / qa); t1 = min(t1, (-qb + qd) / qa);
  if (t1 <= t0) discard;

  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 acc = vec3(0.0), tr = vec3(1.0);
  float slope = max(abs(rd.y), 0.02), t = t0;
  for (int i = 0; i < STEPS; i++) {
    float y0 = abs(ro.y + rd.y * t);
    // short steps in the thin dusty middle and close to the eye, long ones in the thin air above
    float dt = min(min((0.13 + 0.4 * y0) / slope, 0.03 + 0.2 * t), LONGEST);
    vec3 p = ro + rd * (t + dt * jitter);
    float far = t + dt * jitter;
    t += dt;
    if (far > t1) break;
    float r = length(p.xz);
    vec2 uv = vec2(p.x / S + 0.5, 0.5 - p.z / S);
    float lod = log2(max(far * uPixel, 1e-4) * 2048.0 / S);
    vec3 n = vec3(texture(uNoise, p * vec3(0.11, 0.2, 0.11)).r, texture(uNoise, p * vec3(0.43, 0.6, 0.43)).r, 0.5);
    // finer and finer wisps only near the eye, where the map has nothing more to tell
    float close = 1.0 - smoothstep(4.0, 26.0, far);
    if (close > 0.0) n.z = mix(0.5, texture(uNoise, p * 1.7).r * 0.65 + texture(uNoise, p * 5.3).r * 0.35, close);
    float clumps = dot(n, mix(vec3(0.5, 0.32, 0.18), vec3(0.36, 0.32, 0.32), close));
    vec3 light = textureLod(uLight, uv, lod).rgb;
    // the map is seen through brown haze: blue-white arms outside, golden light toward the centre
    light = mix(dot(light, vec3(0.33)) * vec3(1.6, 0.86, 0.4), light, smoothstep(5.0, 13.0, r)); // the overexposed bar is grey there
    light *= mix(vec3(1.05, 0.95, 0.8), vec3(0.7, 1.12, 1.3), smoothstep(6.0, 26.0, r));
    light *= (0.35 + 2.4 * dot(light, vec3(0.33))) * (1.0 - 0.85 * exp(-r * r / 30.0));
    vec2 gas = textureLod(uDust, uv, lod).rg;

    // stars: a disc about 1,000 light-years thick that flares outwards
    float hs = 0.42 + 0.012 * r;
    vec3 glow = light * exp(-abs(p.y) / hs) / (2.0 * hs) * mix(0.6 + 0.8 * clumps, 2.6 * clumps * clumps + 0.35, close);
    // hydrogen lit by newborn stars
    glow += vec3(1.0, 0.24, 0.3) * gas.g * gas.g * exp(-abs(p.y) / 0.2) * 1.5;
    // the bar and the bulge: old golden stars, 27 degrees off the line to the Sun
    vec2 q = vec2(dot(p.xz, vec2(0.454, -0.891)), dot(p.xz, vec2(0.891, 0.454)));
    // close by, light comes from single stars and not from a glow: the sky is dark between them
    glow *= 1.0 - exp(-far / 7.0);
    float m = length(vec3(q.x / 7.2, q.y / 3.0, p.y / 3.4));
    glow += mix(vec3(1.0, 0.83, 0.58), vec3(1.0, 0.52, 0.2), smoothstep(0.05, 1.2, m)) * (2.2 * exp(-4.6 * m) + 0.09 * exp(-2.3 * m));

    // dust: a thinner, ragged layer that lifts above and sinks below the middle of the disc
    float yd = p.y - (n.x - 0.5) * 0.5, hd = 0.17;
    float dust = (gas.r * gas.r * 2.6 + gas.r * 0.5 + 0.1 * smoothstep(52.0, 20.0, r) * smoothstep(3.0, 9.0, r)) * smoothstep(0.25, 0.7, clumps) * (3.2 + 1.2 * close);
    vec3 fog = dust * exp(-abs(yd) / hd) / (2.0 * hd) * vec3(0.72, 1.0, 1.3);
    glow *= smoothstep(H, H * 0.45, abs(p.y));
    vec3 pass = exp(-fog * dt);
    acc += tr * glow * dt * (0.5 + 0.5 * pass);
    tr *= pass;
    if (tr.g < 0.01) break;
  }
  gl_FragColor = vec4(acc, 1.0);
}`;
const screenFragment = /* glsl */ `
uniform sampler2D uPicture;
uniform float uExposure;
uniform float uBloom;
uniform float uSmooth;
varying vec2 vUv;
vec3 soft(float lod) {
  vec2 e = exp2(lod) / vec2(textureSize(uPicture, 0));
  vec3 sum = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
    sum += textureLod(uPicture, vUv + e * vec2(x, y), lod).rgb * float((2 - abs(x)) * (2 - abs(y)));
  return sum / 16.0;
}
void main() {
  vec3 c = mix(textureLod(uPicture, vUv, 0.0).rgb, soft(0.0), uSmooth);
  // light spilling round the bright parts, as in a long exposure
  c += uBloom * (soft(2.0) * 0.4 + soft(4.0) * 0.35 + soft(6.0) * 0.25);
  c *= uExposure;
  // film-like: highlights roll off toward warm white instead of clipping
  float top = max(c.r, max(c.g, c.b));
  vec3 mapped = 1.0 - exp(-c);
  c = mix(c / max(top, 1e-5) * (1.0 - exp(-top)), mapped, 0.55);
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += grain / 255.0;
}`;

/** A cube of soft noise that repeats without a seam. */
function noiseCube(rand: () => number): THREE.Data3DTexture {
  const n = 64, out = new Float32Array(n ** 3);
  for (const [cells, weight] of [[4, 0.5], [8, 0.28], [16, 0.15], [32, 0.07]]) {
    const grid = Float32Array.from({ length: cells ** 3 }, () => rand());
    const lo = new Int32Array(n), hi = new Int32Array(n), f = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / n) * cells;
      lo[i] = Math.floor(x); hi[i] = (lo[i] + 1) % cells;
      const w = x - lo[i]; f[i] = w * w * (3 - 2 * w);
    }
    let o = 0;
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) {
      const row = (zz: number, yy: number, xx: number) => grid[(zz * cells + yy) * cells + xx];
      for (let x = 0; x < n; x++) {
        const at = (xx: number) => {
          const a = row(lo[z], lo[y], xx) * (1 - f[y]) + row(lo[z], hi[y], xx) * f[y];
          const b = row(hi[z], lo[y], xx) * (1 - f[y]) + row(hi[z], hi[y], xx) * f[y];
          return a * (1 - f[z]) + b * f[z];
        };
        out[o++] += weight * (at(lo[x]) * (1 - f[x]) + at(hi[x]) * f[x]);
      }
    }
  }
  // the sum of octaves crowds round the middle: spread it over the whole range
  const data = Uint8Array.from(out, (v) => Math.max(0, Math.min(255, (v - 0.5) * 2.1 * 255 + 128)));
  const t = new THREE.Data3DTexture(data, n, n, n);
  t.format = THREE.RedFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export interface GalaxyVolume {
  /** Stars and clusters, in the galaxy's own frame. */
  stars: THREE.Group;
  starMats: THREE.ShaderMaterial[];
  light: THREE.Texture;
  dust: THREE.Texture;
  /** Draws the disc over the whole screen; call before the rest of the scene. */
  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, frame: THREE.Matrix4, exposure: number): void;
  /** Uploads the textures and builds the shaders while nothing is on screen yet. */
  warm(renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}

export function createGalaxy(px: { value: number }, rand: () => number, touch: boolean, onReady: () => void): GalaxyVolume {
  const manager = new THREE.LoadingManager(), loader = new THREE.TextureLoader(manager);
  const load = (name: string) => loader.load(`${import.meta.env.BASE_URL}textures/${name}.webp`);
  const light = load("galaxy_light"), dust = load("galaxy_dust");
  light.colorSpace = THREE.SRGBColorSpace;
  light.anisotropy = 4;
  const noise = noiseCube(rand);
  const stars = new THREE.Group(), starMats: THREE.ShaderMaterial[] = [];
  let ready = false;
  let quality = 1, pace = 16, last = 0, counted = 0;
  manager.onLoad = () => {
    ready = true;
    for (const p of discStars(light.image as CanvasImageSource, dust.image as CanvasImageSource, px, rand, touch)) {
      stars.add(p);
      starMats.push(p.material);
    }
    onReady();
  };

  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const view = { uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uAhead: { value: new THREE.Vector3() } };
  const plain = { depthTest: false, depthWrite: false, blending: THREE.NoBlending } as const;
  const march = new THREE.ShaderMaterial({
    uniforms: { ...view, uLight: { value: light }, uDust: { value: dust }, uNoise: { value: noise }, uEye: { value: new THREE.Vector3() }, uPixel: { value: 0.001 } },
    defines: { STEPS: touch ? 44 : 64, LONGEST: touch ? "3.2" : "2.2" },
    vertexShader: screenVertex, fragmentShader: volumeFragment, ...plain,
  });
  const show = new THREE.ShaderMaterial({
    uniforms: { ...view, uPicture: { value: target.texture }, uExposure: { value: 1 }, uBloom: { value: 0.35 }, uSmooth: { value: 0 } },
    vertexShader: screenVertex, fragmentShader: screenFragment, ...plain,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), march);
  quad.frustumCulled = false;
  const stage = new THREE.Scene(), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  stage.add(quad);
  const size = new THREE.Vector2(), inverse = new THREE.Matrix4(), rot = new THREE.Matrix3();
  return {
    stars, starMats, light, dust,
    render(renderer, camera, frame, exposure) {
      if (!ready) return;
      // the gas is soft, so fewer pixels than the screen has are enough; the stars stay sharp
      renderer.getDrawingBufferSize(size);
      const now = performance.now(), gap = now - last;
      last = now;
      if (gap < 90) { // longer gaps are the app loading or a hidden page, not a slow graphics chip
        pace += (gap - pace) * 0.08;
        if (++counted > 40 && pace > 25 && quality > 0.3) { quality *= 0.75; counted = 0; pace = 16; }
      }
      const k = Math.min(1, Math.sqrt((quality * (touch ? 420_000 : 650_000)) / (size.x * size.y)));
      const w = Math.round(size.x * k), h = Math.round(size.y * k);
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      camera.updateMatrixWorld();
      inverse.copy(frame).invert();
      march.uniforms.uEye.value.copy(camera.position).applyMatrix4(inverse);
      rot.setFromMatrix4(inverse.multiply(camera.matrixWorld));
      const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), e = rot.elements;
      view.uRight.value.set(e[0], e[1], e[2]).multiplyScalar(tan * camera.aspect);
      view.uUp.value.set(e[3], e[4], e[5]).multiplyScalar(tan);
      view.uAhead.value.set(-e[6], -e[7], -e[8]);
      march.uniforms.uPixel.value = (2 * tan) / h;
      show.uniforms.uExposure.value = exposure;
      show.uniforms.uSmooth.value = 1 - THREE.MathUtils.smoothstep(Math.abs(march.uniforms.uEye.value.y), 2, 14);
      quad.material = march;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(stage, flat);
      renderer.setRenderTarget(null);
      quad.material = show;
      renderer.render(stage, flat);
    },
    warm(renderer) {
      for (const t of [light, dust, noise]) renderer.initTexture(t);
      const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
      camera.position.set(0, 60, 60);
      camera.lookAt(0, 0, 0);
      this.render(renderer, camera, new THREE.Matrix4(), 0); // black, but the shaders are built
    },
    dispose() {
      for (const x of [light, dust, noise, target, march, show, quad.geometry]) x.dispose();
    },
  };
}

const spiralFragment = /* glsl */ `
uniform sampler2D uLight;
uniform sampler2D uDust;
uniform vec3 uArms;
uniform vec3 uHeart;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  vec3 c = texture2D(uLight, vUv).rgb;
  float dust = texture2D(uDust, vUv).r;
  c = mix(vec3(dot(c, vec3(0.33))), c, 0.6) * mix(uHeart, uArms, smoothstep(0.1, 0.5, r)) * (1.0 - 0.75 * dust);
  c += uHeart * (0.9 * exp(-r * 13.0) + 0.16 * exp(-r * 4.5));
  gl_FragColor = vec4((1.0 - exp(-c * 2.2)) * smoothstep(1.0, 0.8, r), 1.0);
  #include <colorspace_fragment>
}`;
/** Another spiral galaxy seen from far away: flat, with its own colours. */
export function spiralMaterial(light: THREE.Texture, dust: THREE.Texture, arms: number, heart: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uLight: { value: light }, uDust: { value: dust }, uArms: { value: new THREE.Color(arms) }, uHeart: { value: new THREE.Color(heart) } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: spiralFragment, ...additive, side: THREE.DoubleSide,
  });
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

/** Single stars, young blue clusters in the arms, and the globular clusters that swarm round the centre. */
function discStars(light: CanvasImageSource, dust: CanvasImageSource, px: { value: number }, rand: () => number, touch: boolean): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>[] {
  const N = 512;
  const read = (img: CanvasImageSource) => {
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, N, N);
    return g.getImageData(0, 0, N, N).data;
  };
  const map = read(light), gas = read(dust);
  const gauss = () => (rand() + rand() + rand() + rand() - 2) * 0.85;
  const pos: number[] = [], col: number[] = [], size: number[] = [];
  const put = (x: number, y: number, z: number, c: number[], b: number, s: number) => { pos.push(x, y, z); col.push(c[0] * b, c[1] * b, c[2] * b); size.push(s); };
  const cloud = (max: number) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos.splice(0), 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col.splice(0), 3));
    geo.setAttribute("aSize", new THREE.Float32BufferAttribute(size.splice(0), 1));
    const p = new THREE.Points(geo, starMaterial(px, max));
    p.renderOrder = 3;
    return p;
  };
  const place = (o: number) => [((o % N + rand()) / N - 0.5) * GALAXY_SIZE, ((Math.floor(o / N) + rand()) / N - 0.5) * GALAXY_SIZE];

  // countless faint ones and a few bright: that is what makes it sparkle instead of looking like salt
  const want = touch ? 26000 : 60000;
  for (let k = 0, n = 0; k < 4_000_000 && n < want; k++) {
    const o = Math.floor(rand() * N * N), i = o * 4, lum = (map[i] + map[i + 1] + map[i + 2]) / 765;
    if (rand() > lum * 1.7 * (1 - 0.8 * gas[i] / 255)) continue;
    const [x, z] = place(o), r = Math.hypot(x, z);
    if (rand() < 0.8 * Math.exp(-((r / 8) ** 2))) continue; // no pile-up in the core
    const top = Math.max(map[i], map[i + 1], map[i + 2], 30), white = 0.35 * rand();
    const c = [0, 1, 2].map((j) => Math.min(1, map[i + j] / top + white));
    const b = 0.1 + 0.9 * rand() ** 9;
    put(x, gauss() * (0.45 + 0.012 * r), z, c, b * 0.75, 0.05 + 0.13 * b);
    n++;
  }
  const disc = cloud(5);
  const blue: number[] = [];
  for (let o = 0; o < N * N; o++) if (gas[o * 4 + 2] > 45 && gas[o * 4 + 1] < 60) blue.push(o);
  for (let k = 0; blue.length && k < (touch ? 1100 : 2200); k++) {
    const o = blue[Math.floor(rand() * blue.length)], [x, z] = place(o), b = rand() ** 3;
    if (Math.hypot(x, z) < 9) continue;
    put(x, gauss() * 0.2, z, rand() < 0.75 ? [0.55, 0.72, 1] : [0.9, 0.95, 1], 0.2 + 0.7 * b, 0.12 + 0.3 * b);
  }
  // the Milky Way has about 150 known globular clusters: old, golden, all round the centre
  for (let k = 0; k < 150; k++) {
    const r = 5 + 42 * rand() ** 1.6, u = rand() * 2 - 1, a = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    put(r * s * Math.cos(a), r * u, r * s * Math.sin(a), [1, 0.86, 0.62], 0.22 + 0.25 * rand(), 0.18 + 0.16 * rand());
  }
  return [disc, cloud(9)];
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
      list.push({ p: [centre[0] + (rand() - 0.5) * w, centre[1] + (rand() - 0.5) * w * 0.7, centre[2] + (rand() - 0.5) * w], size: r * (0.26 + 0.4 * rand()), color, power: 0.11 });
    }
  }
  const nebulae = puffs(list, cloudAtlas(), 60, false, rand);
  nebulae.renderOrder = 4;
  group.add(nebulae, stars);
  return {
    group,
    update(distance) {
      uD.value = distance;
      nebulae.material.uniforms.uFade.value = (1 - THREE.MathUtils.smoothstep(distance, 14, 42)) * (0.7 + 0.3 * THREE.MathUtils.smoothstep(distance, 0.1, 3));
      group.visible = distance < 160;
    },
  };
}
