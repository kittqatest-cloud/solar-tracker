// How a planet is lit: real relief on Mars, the Moon and Mercury, drifting cloud belts on the gas
// giants, the rings' shadow on Saturn and Saturn's shadow on the rings, and a thin shell of air.
// Everything is computed in the body's own frame, where the planet is a unit sphere (flattened
// giants are stretched back to one), so nothing depends on how far from the Sun the body sits.
import * as THREE from "three";

const vertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv;
varying vec3 vDir;
varying vec3 vN;
varying vec3 vP;
void main() {
  vUv = uv;
  vDir = normalize(position);
  vN = normalize(normalMatrix * vDir);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vP = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const NOISE = /* glsl */ `
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

const fragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uMap;
uniform sampler2D uRelief;
uniform sampler2D uVeil;
uniform sampler2D uRings;
uniform float uHasRelief;
uniform float uVeilOn;
uniform vec3 uSunDir;   // world
uniform vec3 uSunLocal; // the body's frame, unit sphere
uniform vec3 uTint;
uniform float uSaturation;
uniform vec3 uHaze;
uniform float uHazeAmount;
uniform float uGas;     // 1: soft cloud deck, 0: rock
uniform float uFlow;
uniform float uTime;
uniform vec2 uRingSpan; // inner and outer radius, in planet radii; 0 = no rings
uniform float uFlat;
varying vec2 vUv;
varying vec3 vDir;
varying vec3 vN;
varying vec3 vP;
${NOISE}
vec3 surface(vec2 uv) {
#ifdef FLOW
  // belts and zones drift past each other; small eddies churn along their edges
  float lat = vDir.y;
  float wind = sin(lat * 23.0) * 0.6 + sin(lat * 41.0 + 1.3) * 0.4;
  vec3 q = vDir * vec3(26.0, 60.0, 26.0);
  float px = length(fwidth(vDir));
  float near = 1.0 - smoothstep(0.004, 0.016, px);
  vec2 eddy = (vec2(noise(q + uTime * 0.05), noise(q + 31.0 - uTime * 0.04)) - 0.5) * vec2(0.0032, 0.0018) * near;
  float a = fract(uTime * 0.012), b = fract(a + 0.5);
  vec2 da = vec2(wind * (a - 0.5) * 0.006, 0.0), db = vec2(wind * (b - 0.5) * 0.006, 0.0);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  vec3 ca = textureGrad(uMap, uv + da * uFlow + eddy * uFlow, dx, dy).rgb;
  vec3 cb = textureGrad(uMap, uv + db * uFlow + eddy * uFlow, dx, dy).rgb;
  vec3 c = mix(ca, cb, abs(2.0 * a - 1.0));
  float fine = noise(vDir * vec3(90.0, 300.0, 90.0) + vec3(eddy * 900.0, 0.0)) * 0.6 + noise(vDir * vec3(210.0, 640.0, 210.0)) * 0.4;
  return c * (1.0 + (fine - 0.5) * 0.22 * near * uFlow);
#else
  return texture2D(uMap, uv).rgb;
#endif
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 V = normalize(-vP), S = normalize(mat3(viewMatrix) * uSunDir), G = normalize(vN);
  vec3 N = G;
  if (uHasRelief > 0.0) {
    vec3 t = texture2D(uRelief, vUv).xyz * 2.0 - 1.0;
    vec3 east = normalize(vec3(vDir.z, 0.0, -vDir.x) + 1e-6), north = cross(vDir, east);
    vec3 n = normalize(mix(vDir, normalize(east * t.x + north * t.y + vDir * t.z), uHasRelief * (1.0 - uVeilOn)));
    N = normalize(mat3(viewMatrix) * (LOCAL_TO_WORLD * n));
  }
  vec3 c = surface(vUv);
  if (uVeilOn > 0.0) c = mix(c, texture2D(uVeil, vUv + vec2(uTime * 0.0004, 0.0)).rgb, uVeilOn);
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSaturation) * uTint;
  float g = dot(G, S), l = dot(N, S), nv = max(dot(G, V), 0.0);
  // rock scatters light back evenly across the disc; cloud decks darken toward the edge
  float rock = max(l, 0.0) * mix(1.0, 1.9 / (max(l, 0.0) + max(dot(N, V), 0.05) + 0.12), 0.45) * smoothstep(-0.02, 0.06, g);
  float gas = pow(max((g + 0.03) / 1.03, 0.0), 0.85) * (0.5 + 0.5 * pow(nv, 0.45)) * 1.12;
  float lit = mix(rock, gas, max(uGas, uVeilOn));
  if (uRingSpan.y > 0.0) { // the shadow of the rings falls on the clouds
    vec3 p = vec3(vDir.x, vDir.y * uFlat, vDir.z), s = normalize(vec3(uSunLocal.x, uSunLocal.y * uFlat, uSunLocal.z));
    float k = -p.y / (abs(s.y) < 1e-4 ? 1e-4 : s.y);
    if (k > 0.0) {
      float r = length((p + s * k).xz);
      float w = (r - uRingSpan.x) / (uRingSpan.y - uRingSpan.x);
      if (w > 0.0 && w < 1.0) lit *= 1.0 - 0.86 * texture2D(uRings, vec2(w, 0.5)).a;
    }
  }
  vec3 col = c * (lit * 1.45 + 0.012);
  float edge = pow(1.0 - nv, 3.2);
  float day = smoothstep(-0.12, 0.35, g);
  col = mix(col, uHaze * (0.15 + 0.95 * max(g, 0.0)), clamp(edge * uHazeAmount * day, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const airVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vL;
void main() {
  vL = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;

// Glow of each line of sight that passes over the horizon, by its lowest point above the planet.
const airFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uCam; // camera in the body's frame, planet radii
uniform vec3 uSunLocal;
uniform float uScale;
uniform float uShell;
uniform vec3 uColor;
uniform vec3 uDusk;
uniform float uPower;
varying vec3 vL;
void main() {
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vL * uShell - uCam);
  vec3 low = uCam + d * max(-dot(uCam, d), 0.0);
  float h = max(length(low) - 1.0, 0.0);
  float l = dot(normalize(low), uSunLocal);
  float dens = exp(-h / uScale), high = exp(-h / (uScale * 2.6));
  float lit = smoothstep(-0.2, 0.25, l), dusk = smoothstep(-0.28, -0.02, l) * (1.0 - smoothstep(0.0, 0.32, l));
  vec3 col = (uColor * (0.85 * dens + 0.32 * high) * lit + uDusk * dens * dusk) * uPower;
  gl_FragColor = vec4(col, clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0));
  #include <colorspace_fragment>
}`;

const ringVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vL;
varying vec3 vP;
varying vec3 vUp;
void main() {
  vL = position;
  vUp = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vP = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const ringFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uRings;
uniform vec2 uRingSpan;
uniform vec3 uSunLocal;
uniform float uRadius;
uniform float uFlat;
uniform float uGain;
varying vec3 vL;
varying vec3 vP;
varying vec3 vUp;
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main() {
  #include <logdepthbuf_fragment>
  vec3 p = vec3(vL.x, 0.0, -vL.y) / uRadius; // ring plane -> the planet's frame
  float r = length(p);
  float w = (r - uRingSpan.x) / (uRingSpan.y - uRingSpan.x);
  if (w <= 0.0 || w >= 1.0) discard;
  vec4 t = texture2D(uRings, vec2(w, 0.5));
  // close up the ringlets break into finer and finer ones
  float px = fwidth(r);
  float f1 = 1.0 - smoothstep(0.0006, 0.002, px), f2 = 1.0 - smoothstep(0.00015, 0.0005, px);
  float ringlets = 1.0 + 0.34 * f1 * (n1(r * 700.0) - 0.5) + 0.3 * f2 * (n1(r * 3100.0) - 0.5);
  float a = clamp(t.a * ringlets, 0.0, 1.0);
  // the planet's shadow
  vec3 s = normalize(vec3(uSunLocal.x, uSunLocal.y * uFlat, uSunLocal.z));
  vec3 q = vec3(p.x, p.y, p.z), sq = normalize(vec3(s.x, s.y / uFlat, s.z));
  float b = dot(q, sq);
  float miss = sqrt(max(dot(q, q) - b * b, 0.0));
  float shade = b < 0.0 ? smoothstep(0.988, 1.012, miss) : 1.0;
  // lit face: dense rings are bright; from behind, light sifts only through the thin ones
  vec3 V = normalize(-vP);
  float same = dot(V, vUp) * uSunLocal.y;
  float seen = max(abs(dot(V, vUp)), 0.03);
  float front = 0.55 + 0.45 * a, back = 1.7 * a * exp(-2.6 * a) + 0.05;
  float light = mix(back, front, smoothstep(-0.002, 0.002, same)) * ringlets;
  float slant = 1.0 - pow(1.0 - a, 1.0 / mix(1.0, seen, 0.5)); // seen edge-on, rings look denser
  gl_FragColor = vec4(t.rgb * light * (shade * 1.12 + 0.02) * uGain, slant);
  #include <colorspace_fragment>
}`;

export interface GlobeOptions {
  map: THREE.Texture;
  flat?: number; // polar radius / equatorial radius
  tint?: THREE.Color;
  saturation?: number;
  gas?: boolean;
  flow?: number;
  haze?: { color: THREE.Color; amount: number };
  air?: { color: THREE.Color; dusk: THREE.Color; height: number; power: number };
  rings?: { inner: number; outer: number; map: THREE.Texture; gain: number }; // planet radii
  lit?: THREE.Vector3; // a fixed direction to the light instead of the Sun at the origin
  veil?: THREE.Texture; // clouds that hide the ground until the camera comes close
}

export interface Globe {
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  setMap(t: THREE.Texture | null): void;
  setRelief(t: THREE.Texture | null): void;
}

const globes: { update(camera: THREE.PerspectiveCamera, viewHeight: number, time: number): void }[] = [];

/** Call once a frame, after the bodies have been placed (the Sun is at the scene's origin). */
export function updateGlobes(camera: THREE.PerspectiveCamera, viewHeight: number, time: number, from = 0): void {
  for (let k = from; k < globes.length; k++) globes[k].update(camera, viewHeight, time);
}
/** A scene of its own notes how many globes there were and lets go of the later ones when it ends. */
export const globeCount = () => globes.length;
export const trimGlobes = (n: number): void => { globes.length = Math.min(globes.length, n); };

/** A lit planet, added to parent (whose +y is the planet's north pole). */
export function createGlobe(parent: THREE.Object3D, radius: number, o: GlobeOptions): Globe {
  const flat = o.flat ?? 1;
  const blank = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  blank.needsUpdate = true;
  const sunDir = { value: new THREE.Vector3(1, 0, 0) }, sunLocal = { value: new THREE.Vector3(1, 0, 0) };
  const span = o.rings ? new THREE.Vector2(o.rings.inner, o.rings.outer) : new THREE.Vector2();
  const localToWorld = { value: new THREE.Matrix3() };
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: o.map }, uRelief: { value: blank }, uHasRelief: { value: 0 },
      uVeil: { value: o.veil ?? blank }, uVeilOn: { value: o.veil ? 1 : 0 },
      uRings: { value: o.rings?.map ?? blank }, uRingSpan: { value: span }, uFlat: { value: flat },
      uSunDir: sunDir, uSunLocal: sunLocal, uToWorld: localToWorld,
      uTint: { value: o.tint ?? new THREE.Color(1, 1, 1) }, uSaturation: { value: o.saturation ?? 1 },
      uHaze: { value: o.haze?.color ?? new THREE.Color(0, 0, 0) }, uHazeAmount: { value: o.haze?.amount ?? 0 },
      uGas: { value: o.gas ? 1 : 0 }, uFlow: { value: o.flow ?? 0 }, uTime: { value: 0 },
    },
    defines: o.flow ? { FLOW: 1 } : {},
    vertexShader: vertex,
    fragmentShader: fragment.replace("uniform float uTime;", "uniform float uTime;\nuniform mat3 uToWorld;").replace("LOCAL_TO_WORLD", "uToWorld"),
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 192, 96), mat);
  mesh.scale.y = flat;
  parent.add(mesh);

  let air: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> | null = null;
  if (o.air) {
    air = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), new THREE.ShaderMaterial({
      uniforms: {
        uCam: { value: new THREE.Vector3() }, uSunLocal: sunLocal, uScale: { value: o.air.height }, uShell: { value: 1 },
        uColor: { value: o.air.color }, uDusk: { value: o.air.dusk }, uPower: { value: o.air.power },
      },
      vertexShader: airVertex, fragmentShader: airFragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
    }));
    air.renderOrder = 4;
    parent.add(air);
  }
  if (o.rings) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(o.rings.inner * radius, o.rings.outer * radius, 256, 1),
      new THREE.ShaderMaterial({
        uniforms: {
          uRings: { value: o.rings.map }, uRingSpan: { value: span }, uSunLocal: sunLocal,
          uRadius: { value: radius }, uFlat: { value: flat }, uGain: { value: o.rings.gain },
        },
        vertexShader: ringVertex, fragmentShader: ringFragment, transparent: true, side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2; // ring plane = equator (local xz)
    parent.add(ring);
  }

  const at = new THREE.Vector3(), cam = new THREE.Vector3(), inv = new THREE.Quaternion();
  globes.push({
    update(camera, viewHeight, time) {
      parent.getWorldPosition(at);
      if (o.lit) sunDir.value.copy(o.lit);
      else sunDir.value.copy(at).negate().normalize();
      parent.getWorldQuaternion(inv);
      localToWorld.value.setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(inv));
      inv.invert();
      sunLocal.value.copy(sunDir.value).applyQuaternion(inv);
      const dist = camera.position.distanceTo(at) / radius;
      mat.uniforms.uTime.value = time % 5000;
      if (o.veil) mat.uniforms.uVeilOn.value = THREE.MathUtils.smoothstep(dist, 2.1, 3.4);
      if (air) {
        // never thinner than a pixel and a half, so a distant planet keeps its rim of light
        const px = (dist * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / viewHeight;
        const h = Math.max(o.air!.height, px * 1.3), shell = 1 + h * 11;
        air.visible = dist < 2500;
        air.scale.set(radius * shell, radius * shell * flat, radius * shell);
        air.material.uniforms.uScale.value = h;
        air.material.uniforms.uShell.value = shell;
        cam.copy(camera.position).sub(at).applyQuaternion(inv).divideScalar(radius);
        cam.y /= flat;
        air.material.uniforms.uCam.value.copy(cam);
      }
    },
  });
  return {
    mesh,
    setMap(t) { mat.uniforms.uMap.value = t ?? o.map; },
    setRelief(t) {
      mat.uniforms.uRelief.value = t ?? blank;
      mat.uniforms.uHasRelief.value = t ? 1 : 0;
    },
  };
}
