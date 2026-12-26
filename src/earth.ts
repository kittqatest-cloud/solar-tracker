// Earth close up: day and night maps, NASA GIBS map tiles streamed in under the camera (down to
// 500 m per pixel), clouds with fine structure, the Sun's glint on the oceans and a thin atmosphere.
// Offline, or if GIBS does not answer, the built-in 4096-pixel map simply stays.
import * as THREE from "three";

const GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg4326/best";
const DAY = (z: number, y: number, x: number) => `${GIBS}/BlueMarble_ShadedRelief_Bathymetry/default/2004-08/500m/${z}/${y}/${x}.jpeg`;
const NIGHT = (z: number, y: number, x: number) => `${GIBS}/VIIRS_CityLights_2012/default/500m/${z}/${y}/${x}.jpeg`;
const SPAN0 = 288; // degrees covered by one tile at level 0
const Z_MIN = 3, Z_MAX = 7;

const vertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform vec4 uRect; // where this piece sits on the whole map: u0, v0, width, height
varying vec2 vUv;
varying vec2 vMap;
varying vec3 vN;
varying vec3 vP;
varying vec3 vDir;
void main() {
  vUv = uv;
  vMap = uRect.xy + uv * uRect.zw;
  vDir = normalize(position);
  vN = normalize(normalMatrix * vDir);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vP = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const surfaceFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uMap;
uniform sampler2D uNight;
uniform sampler2D uClouds;
uniform float uCloudsGrey;
uniform vec3 uSunDir;
uniform float uAlpha;
uniform float uLights; // 1: this piece carries city lights instead of the daytime ground
varying vec3 vDir;
uniform vec4 uMoon; // the Moon in the globe's own axes, Earth radii; w: 1 while an eclipse is shown
uniform vec3 uSunL;
float sunLeft(vec3 p) { // share of the Sun not hidden by the Moon at a point of the ground
  if (uMoon.w < 0.5) return 1.0;
  vec3 m = uMoon.xyz - p;
  float dm = length(m), rm = 0.2724 / dm, rs = 0.0046, d = length(cross(m / dm, uSunL));
  return 1.0 - 0.995 * pow(clamp((rm + rs - d) / (2.0 * rs), 0.0, 1.0), 1.35);
}
varying vec2 vUv;
varying vec2 vMap;
varying vec3 vN;
varying vec3 vP;
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN), V = normalize(-vP), S = normalize(mat3(viewMatrix) * uSunDir);
  float l = dot(N, S), nv = max(dot(N, V), 0.0);
  vec3 map = texture2D(uMap, vUv).rgb;
  float ocean = smoothstep(0.35, 0.75, (map.b - map.r) / (map.b + 0.004)) * (1.0 - uLights);
  map = mix(map, vec3(0.008, 0.036, 0.105) + map * 0.42, ocean); // one sea colour for map and tiles
  vec4 c = texture2D(uClouds, vMap);
  float shade = 1.0 - 0.4 * mix(c.a * c.r, c.r, uCloudsGrey);
  float lit = max(l, 0.0);
  vec3 warm = mix(vec3(1.25, 0.82, 0.6), vec3(1.0), smoothstep(0.0, 0.28, l));
  vec3 day = map * (0.04 + 1.55 * lit * shade) * warm;
  vec3 H = normalize(S + V);
  float nh = max(dot(N, H), 0.0);
  day += vec3(1.0, 0.93, 0.8) * ocean * shade * step(0.0, l) * (0.5 * pow(nh, 420.0) + 0.09 * pow(nh, 60.0));
  // air between us and the ground: bluish toward the horizon
  float air = pow(1.0 - nv, 3.5);
  day = mix(day, vec3(0.32, 0.55, 1.0) * lit * 1.05, 0.8 * air + 0.025);
  day *= sunLeft(vDir);
  vec3 lights = mix(texture2D(uNight, vMap).rgb, map, uLights);
  lights *= 0.1 + smoothstep(0.015, 0.1, lights.r); // keep the lamps, quieten the blue ground tint
  vec3 night = lights * 1.7 * (1.0 - 0.6 * air);
  gl_FragColor = vec4(mix(night, day, smoothstep(-0.12, 0.1, l)), uAlpha);
  #include <colorspace_fragment>
}`;

const cloudFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uClouds;
uniform float uCloudsGrey;
uniform float uDetail;
uniform vec3 uSunDir;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vP;
varying vec3 vDir;
uniform vec4 uMoon; // the Moon in the globe's own axes, Earth radii; w: 1 while an eclipse is shown
uniform vec3 uSunL;
float sunLeft(vec3 p) { // share of the Sun not hidden by the Moon at a point of the ground
  if (uMoon.w < 0.5) return 1.0;
  vec3 m = uMoon.xyz - p;
  float dm = length(m), rm = 0.2724 / dm, rs = 0.0046, d = length(cross(m / dm, uSunL));
  return 1.0 - 0.995 * pow(clamp((rm + rs - d) / (2.0 * rs), 0.0, 1.0), 1.35);
}
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
void main() {
  #include <logdepthbuf_fragment>
  vec4 t = texture2D(uClouds, vUv);
  float base = mix(t.a * t.r, t.r, uCloudsGrey);
  float a = base;
  if (uDetail > 0.01) { // the map is 10 km per pixel; close up, noise breaks it into cloudlets
    vec3 p = vDir * 150.0;
    float n = 0.0, w = 0.5;
    vec3 q = p + 1.6 * vec3(noise(p * 0.7), noise(p * 0.7 + 9.0), noise(p * 0.7 + 21.0));
    for (int i = 0; i < OCTAVES; i++) { n += w * noise(q); q *= 2.13; w *= 0.5; }
    float edge = smoothstep(0.03, 0.3, base);
    float fine = clamp(base * 1.05 + (n - 0.5) * 1.7 * edge * (1.1 - 0.6 * base), 0.0, 1.0);
    a = mix(base, smoothstep(0.08, 0.95, fine), uDetail);
  }
  vec3 N = normalize(vN), S = normalize(mat3(viewMatrix) * uSunDir);
  float l = dot(N, S), nv = max(dot(N, normalize(-vP)), 0.0);
  vec3 warm = mix(vec3(1.2, 0.72, 0.5), vec3(1.0), smoothstep(0.0, 0.25, l));
  vec3 col = warm * (0.012 + 1.05 * max(l, 0.0)) * (0.8 + 0.25 * a);
  col = mix(col, vec3(0.45, 0.65, 1.0) * max(l, 0.0), 0.6 * pow(1.0 - nv, 4.0));
  col *= sunLeft(vDir);
  gl_FragColor = vec4(col, a * 0.95);
  #include <colorspace_fragment>
}`;

const airVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vP;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vP = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

// Glow along each line of sight that passes over the horizon, from its lowest point above the ground.
const airFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uCentre; // Earth's centre in view space, in Earth radii
uniform float uRadius;
uniform float uScale; // scale height, in Earth radii
uniform vec3 uSunDir;
varying vec3 vP;
void main() {
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vP);
  float along = max(dot(uCentre, d), 0.0);
  vec3 low = d * along - uCentre; // from the centre to the lowest point of the ray
  float h = max(length(low) - 1.0, 0.0);
  float l = dot(normalize(low), normalize(mat3(viewMatrix) * uSunDir));
  float dens = exp(-h / uScale), high = exp(-h / (uScale * 2.6));
  float lit = smoothstep(-0.22, 0.18, l), dusk = smoothstep(-0.25, 0.0, l) * (1.0 - smoothstep(0.02, 0.35, l));
  vec3 blue = mix(vec3(0.16, 0.4, 1.0), vec3(0.62, 0.82, 1.0), dens);
  vec3 col = blue * (0.95 * dens + 0.4 * high) * lit + vec3(1.0, 0.38, 0.1) * dens * dusk * 0.9;
  float a = clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0);
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

interface Tile {
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  z: number;
  wanted: number; // last time it was wanted, ms
  born: number; // when its picture arrived; 0 while loading
}

export interface Earth {
  body: THREE.Object3D;
  /** The part that carries the map (turns with the Earth). */
  setSun(dir: THREE.Vector3): void;
  /** Cast the Moon's shadow: its place and the Sun's direction in the globe's own axes, Earth radii. */
  setMoon(at: THREE.Vector3, sun: THREE.Vector3): void;
  /** Call once a frame: streams map tiles, fades cloud detail in, keeps the atmosphere thin. */
  update(camera: THREE.PerspectiveCamera, viewHeight: number, now: number): void;
  /** The cloud layer, for the detailed map that loads on approach. */
  clouds: THREE.Mesh;
  setCloudMap(t: THREE.Texture | null): void;
}

export function createEarth(radius: number, tex: (file: string) => THREE.Texture): Earth {
  const body = new THREE.Group();
  const spin = new THREE.Group();
  const touch = window.matchMedia("(pointer: coarse)").matches; // phones and tablets: lighter shader, fewer tiles
  body.add(spin);
  const baseClouds = tex("earth_clouds.png");
  const shared = {
    uNight: { value: tex("earth_night.jpg") },
    uClouds: { value: baseClouds },
    uCloudsGrey: { value: 0 },
    uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    uMoon: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSunL: { value: new THREE.Vector3(1, 0, 0) },
  };
  const surface = (map: THREE.Texture | null, rect: THREE.Vector4, transparent: boolean) => new THREE.ShaderMaterial({
    uniforms: { ...shared, uMap: { value: map }, uRect: { value: rect }, uAlpha: { value: 1 }, uLights: { value: 0 } },
    vertexShader: vertex, fragmentShader: surfaceFragment, transparent, depthWrite: !transparent,
  });
  spin.add(new THREE.Mesh(new THREE.SphereGeometry(radius, 256, 128), surface(tex("earth_day.jpg"), new THREE.Vector4(0, 0, 1, 1), false)));

  const cloudMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uDetail: { value: 0 }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) } },
    defines: { OCTAVES: touch ? 3 : 5 }, vertexShader: vertex, fragmentShader: cloudFragment, transparent: true, depthWrite: false,
  });
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.0018, 256, 128), cloudMat);
  clouds.renderOrder = 3;
  spin.add(clouds);

  const airMat = new THREE.ShaderMaterial({
    uniforms: { uCentre: { value: new THREE.Vector3() }, uRadius: { value: radius }, uScale: { value: 0.003 }, uSunDir: shared.uSunDir },
    vertexShader: airVertex, fragmentShader: airFragment,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
  });
  const air = new THREE.Mesh(new THREE.SphereGeometry(radius, 128, 64), airMat);
  air.renderOrder = 4;
  body.add(air);

  // ---------- map tiles ----------
  const tiles = new Map<string, Tile>();
  const loader = new THREE.TextureLoader().setCrossOrigin("anonymous");
  const maxTiles = touch ? 40 : 72;
  let loading = 0, failures = 0, checked = 0;

  const mid = new THREE.Vector3();
  const want = (z: number, y: number, x: number, now: number): boolean => {
    // city lights where the Sun is well below the horizon, the daytime map elsewhere
    const s0 = SPAN0 / 2 ** z, th = THREE.MathUtils.degToRad(Math.min((y + 0.5) * s0, 179)), ph = THREE.MathUtils.degToRad((x + 0.5) * s0);
    mid.set(-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th)).transformDirection(spin.matrixWorld);
    const night = mid.dot(shared.uSunDir.value) < -0.2;
    const key = `${z}/${y}/${x}/${night ? "n" : "d"}`;
    const have = tiles.get(key);
    if (have) { have.wanted = now; return false; }
    if (loading >= 8 || failures > 6) return false;
    const span = SPAN0 / 2 ** z;
    const w = Math.min(span, 360 - x * span), h = Math.min(span, 180 - y * span);
    // tiles at the map's right and bottom edges reach past it: show only the part on the globe
    const rect = new THREE.Vector4((x * span) / 360, 1 - (y * span + h) / 180, w / 360, h / 180);
    const mat = surface(null, rect, true);
    mat.uniforms.uAlpha.value = 0;
    mat.uniforms.uLights.value = night ? 1 : 0;
    const geo = new THREE.SphereGeometry(radius * (1.0002 + z * 0.00004), 24, 24, THREE.MathUtils.degToRad(x * span), THREE.MathUtils.degToRad(w), THREE.MathUtils.degToRad(y * span), THREE.MathUtils.degToRad(h));
    if (w < span || h < span) {
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / span, 1 - ((1 - uv.getY(i)) * h) / span);
      rect.set((x * span) / 360, 1 - ((y + 1) * span) / 180, span / 360, span / 180);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = 1 + z * 0.1;
    spin.add(mesh);
    const tile: Tile = { mesh, z, wanted: now, born: 0 };
    tiles.set(key, tile);
    loading++;
    loader.load((night ? NIGHT : DAY)(z, y, x), (t) => {
      loading--;
      failures = 0;
      if (tiles.get(key) !== tile) { t.dispose(); return; }
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      mat.uniforms.uMap.value = t;
      tile.born = performance.now();
      mesh.visible = true;
      const other = `${z}/${y}/${x}/${night ? "d" : "n"}`, stale = tiles.get(other);
      if (stale) drop(other, stale);
    }, undefined, () => {
      loading--;
      failures++; // offline or refused: stop asking after a few, try again in a minute
      drop(key, tile);
      if (failures === 7) window.setTimeout(() => { failures = 0; }, 60_000);
    });
    return true;
  };

  const drop = (key: string, t: Tile): void => {
    spin.remove(t.mesh);
    t.mesh.geometry.dispose();
    (t.mesh.material.uniforms.uMap.value as THREE.Texture | null)?.dispose();
    t.mesh.material.dispose();
    tiles.delete(key);
  };

  const cam = new THREE.Vector3(), dir = new THREE.Vector3(), hit = new THREE.Vector3(), centre = new THREE.Vector3();
  const inv = new THREE.Matrix4();

  function stream(camera: THREE.PerspectiveCamera, viewHeight: number, now: number, alt: number): void {
    // the point on the ground in the middle of the view (or straight below, looking past the Earth)
    camera.getWorldDirection(dir).transformDirection(inv);
    const b = cam.dot(dir), disc = b * b - (cam.lengthSq() - 1);
    if (b < 0 && disc > 0) hit.copy(cam).addScaledVector(dir, -b - Math.sqrt(disc));
    else hit.copy(cam).addScaledVector(dir, Math.min(-b, 0) < 0 ? -b : 0);
    hit.normalize();
    // looking along the horizon from low orbit, favour the ground nearer to us
    const below = cam.clone().normalize();
    const horizon = Math.acos(1 / (1 + alt));
    const away = hit.angleTo(below);
    if (away > horizon * 0.6) hit.lerp(below, 1 - (horizon * 0.6) / away).normalize();
    const lat = 90 - THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(hit.y, -1, 1)));
    const lon = THREE.MathUtils.euclideanModulo(THREE.MathUtils.radToDeg(Math.atan2(hit.z, -hit.x)), 360); // from the map's left edge
    const perPx = (cam.distanceTo(hit) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / viewHeight;
    const zBest = Math.ceil(Math.log2(0.5625 / THREE.MathUtils.radToDeg(perPx)) - 0.35);
    if (zBest < Z_MIN) return;
    const z = Math.min(Z_MAX, zBest);
    const levels = z - 2 >= Z_MIN ? [z - 2, z] : [z];
    for (const lv of levels) { // the coarse level first: something sharp-ish under everything at once
      const span = SPAN0 / 2 ** lv, rows = Math.ceil(180 / span), cols = Math.ceil(360 / span);
      const cy = (90 - lat) / span, cx = lon / span;
      const ry = lv === z ? 2.6 : 1.6, rx = Math.min(cols / 2, ry / Math.max(0.2, Math.cos(THREE.MathUtils.degToRad(lat))));
      const list: [number, number, number][] = [];
      for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(rows - 1, Math.floor(cy + ry)); y++) {
        for (let x = Math.floor(cx - rx); x <= Math.floor(cx + rx); x++) {
          list.push([y, THREE.MathUtils.euclideanModulo(x, cols), Math.hypot(y + 0.5 - cy, ((x + 0.5 - cx) * ry) / rx)]);
        }
      }
      list.sort((p, q) => p[2] - q[2]);
      for (const [y, x] of list.slice(0, lv === z ? 34 : 12)) want(lv, y, x, now);
    }
    if (tiles.size > maxTiles) {
      const old = [...tiles].filter(([, t]) => t.wanted < now - 400 && t.born).sort((p, q) => p[1].wanted - q[1].wanted);
      for (const [key, t] of old.slice(0, tiles.size - maxTiles)) drop(key, t);
    }
  }

  return {
    body, clouds,
    setSun: (d) => { shared.uSunDir.value.copy(d); },
    setMoon: (at, sun) => { shared.uMoon.value.set(at.x, at.y, at.z, 1); shared.uSunL.value.copy(sun).normalize(); },
    setCloudMap: (t) => {
      shared.uClouds.value = t ?? baseClouds;
      shared.uCloudsGrey.value = t ? 1 : 0;
    },
    update(camera, viewHeight, now) {
      body.updateWorldMatrix(true, false);
      spin.updateWorldMatrix(false, false);
      const dist = camera.position.distanceTo(centre.setFromMatrixPosition(body.matrixWorld)) / radius;
      // atmosphere: 14 km scale height near, never thinner than a pixel and a half from afar
      const px = (dist * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / viewHeight;
      const H = Math.max(0.0022, px * 1.3);
      airMat.uniforms.uScale.value = H;
      air.scale.setScalar(1 + H * 11);
      airMat.uniforms.uCentre.value.copy(centre).applyMatrix4(camera.matrixWorldInverse).divideScalar(radius);
      air.visible = dist < 3000;
      cloudMat.uniforms.uDetail.value = THREE.MathUtils.clamp((1.9 - dist) / 0.6, 0, 1);
      const near = dist < 2.6;
      if (near && now - checked > 160) {
        checked = now;
        inv.copy(spin.matrixWorld).invert();
        cam.copy(camera.position).applyMatrix4(inv).divideScalar(radius);
        inv.setPosition(0, 0, 0);
        stream(camera, viewHeight, now, Math.max(dist - 1, 0.002));
      } else if (!near && tiles.size) for (const [key, t] of [...tiles]) if (t.born) drop(key, t);
      const wall = performance.now();
      for (const t of tiles.values()) if (t.born) t.mesh.material.uniforms.uAlpha.value = Math.min(1, (wall - t.born) / 450);
    },
  };
}
