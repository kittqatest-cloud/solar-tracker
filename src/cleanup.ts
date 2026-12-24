// Mission "Clean up the orbit": a cleaner spacecraft chases a real dead object (Envisat, an H-IIA
// stage, a Zenit-2 stage) on its real orbit, catches it (arms, net, harpoon or magnet) and drags
// it down into the atmosphere, where both burn up. The orbits are real (CelesTrak); the cleaner and
// the timings are a model after ClearSpace-1, RemoveDEBRIS, ELSA-d and ADRAS-J.
import * as THREE from "three";
import { at, bar, barrel, box, bus, cyl, dish, group, M, mirrorX, nozzle, radiator, tube, wing } from "./modelKit";
import { mulberry32 } from "./noise";
import { AU_KM, type Vec3 } from "./orbit";
import { elementsOf, type Omm, satPosition, type SatElements } from "./satellites";

const METRE = 1 / (AU_KM * 1000); // in AU
const RE_KM = 6378.137;

export type CaptureMethod = "arms" | "net" | "harpoon" | "magnet";

export interface DerelictInfo { name: string; massT: number; size: string; story: string; model: "envisat" | "h2a" | "zenit" }
export const DERELICT_INFO: Record<number, DerelictInfo> = {
  27386: {
    name: "Спутник Envisat", massT: 8.2, size: "26 м с солнечной батареей", model: "envisat",
    story: "Спутник Европейского космического агентства для наблюдения Земли. Замолчал в 2012 году и с тех пор медленно кувыркается. Самый тяжёлый «мёртвый» спутник: 8 тонн, размером с автобус. Сам он упадёт лет через 150.",
  },
  33500: {
    name: "Ступень ракеты H-IIA", massT: 3, size: "11 × 4 м", model: "h2a",
    story: "Вторая ступень японской ракеты, летает с 2009 года. В 2024 году аппарат ADRAS-J компании Astroscale подлетел к ней на 15 метров и снял её на видео — первая встреча с мусором вблизи.",
  },
  22220: {
    name: "Ступень «Зенит-2»", massT: 9, size: "11,5 × 3,9 м", model: "zenit",
    story: "Вторая ступень советской ракеты «Зенит-2», 9 тонн. На высоте около 840 км таких летает почти два десятка: столкновение двух из них дало бы тысячи новых обломков.",
  },
};

export const METHODS: Record<CaptureMethod, { name: string; story: string; works: boolean }> = {
  arms: { name: "Руки-захваты", works: true, story: "Четыре манипулятора обхватывают объект, как пальцы. Так задумана миссия ClearSpace-1 Европейского космического агентства." },
  net: { name: "Сеть", works: true, story: "Уборщик выстреливает сетью, она обволакивает объект, и его тянут на тросе. Британский аппарат RemoveDEBRIS поймал так мишень в 2018 году." },
  harpoon: { name: "Гарпун", works: true, story: "Гарпун пробивает обшивку и держит объект на тросе. RemoveDEBRIS испытал его в 2018 году на мишени на штанге." },
  magnet: { name: "Магнит", works: false, story: "Магнит притягивает стыковочную пластину. Аппарат ELSA-d проверил это в 2021 году — но пластину ставят на спутник заранее, ещё на Земле." },
};

// ---------- models (metres) ----------

function envisatModel(): THREE.Group {
  const g = bus(2.8, 2.8, 9.5, "gold", 27386, 0.9);
  // the single 14 m solar wing on its arm, the ASAR radar antenna along the body, instruments on top
  const w = wing(7, 1.95, 4.9, { gap: 0.04, yoke: 2.4 });
  g.add(at(w, 1.4, 0, -3.4));
  g.add(at(box(0.16, 1.3, 9.8, M("white"), 0.02), -1.75, -0.7, 0.3));
  for (let k = -4; k <= 4; k++) g.add(at(box(0.05, 1.3, 0.04, M("grey"), 0.01), -1.85, -0.7, 0.3 + k * 1.06));
  g.add(at(box(1.9, 0.9, 1.6, M("silver")), 0.2, 1.8, 2.8), at(barrel(0.42, 1.1), -0.6, 2.0, 1.2), at(box(1.2, 0.7, 1.3, M("gold")), 0.5, 1.7, -0.6));
  g.add(at(dish(1.1).rotateX(-0.6), 0.7, 1.9, 4.2), at(radiator(2.2, 1.9).rotateY(Math.PI / 2), 1.44, 0.2, 2.2), at(box(0.5, 0.5, 1.2, M("black")), 0, -1.6, 3.4));
  return g;
}

function stageModel(len: number, dia: number, body: number, band: number): THREE.Group {
  const paint = (c: number, r = 0.55) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.15, roughness: r, side: THREE.DoubleSide });
  const g = new THREE.Group(), R = dia / 2, tank = len * 0.62;
  g.add(cyl(R, tank, paint(body), 64));
  for (const s of [1, -1]) { // domed ends
    const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), paint(body, 0.4));
    dome.scale.set(1, 0.42 * s, 1);
    g.add(at(dome, 0, (s * tank) / 2, 0));
  }
  for (const y of [-0.5, -0.16, 0.18, 0.5]) g.add(at(tube(R + 0.03, R + 0.03, len * 0.022, paint(band), 64, true), 0, y * tank, 0));
  g.add(at(tube(R + 0.01, R + 0.01, len * 0.09, paint(band), 64, true), 0, tank * 0.5 + len * 0.04, 0)); // payload adapter
  g.add(at(tube(R * 0.7, R * 0.7, 0.08, M("metal"), 48, true), 0, tank * 0.5 + len * 0.1, 0));
  for (let k = 0; k < 3; k++) { // cable ducts along the tank
    const a = k * 2.1;
    g.add(at(box(0.16, tank * 0.96, 0.12, M("white"), 0.02).rotateY(Math.PI / 2 - a), Math.cos(a) * (R + 0.05), 0, Math.sin(a) * (R + 0.05)));
  }
  // engine bay: thrust frame, bottles, bell
  const y0 = -tank / 2 - R * 0.42;
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    g.add(bar([Math.cos(a) * R * 0.85, -tank / 2, Math.sin(a) * R * 0.85], [Math.cos(a) * 0.3, y0 - 0.5, Math.sin(a) * 0.3], 0.06));
    if (k % 2) g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 16), M("amber")), Math.cos(a) * R * 0.62, y0, Math.sin(a) * R * 0.62));
  }
  g.add(at(nozzle(dia * 0.24, len * 0.2), 0, y0 - 0.7, 0));
  g.rotation.x = Math.PI / 2;
  return group(g);
}

interface Cleaner { group: THREE.Group; arms: THREE.Object3D[]; plumes: THREE.Mesh[]; beacon: THREE.Sprite }

/** The cleaner looks along +z: four jointed arms in front, engines behind. `sideways` tilts the engines
 *  outwards, so that on a tether the exhaust does not hit what it pulls. */
function cleanerModel(glow: THREE.Texture, sideways: boolean): Cleaner {
  const body = bus(1.5, 1.5, 1.7, "gold", 404, 0.4);
  const w = at(wing(2, 1.5, 1.35, { yoke: 0.7 }), 0.75, 0, -0.2);
  body.add(w, mirrorX(w));
  body.add(at(dish(0.6).rotateX(-0.5), 0, 0.95, -0.5), at(barrel(0.11, 0.35).rotateX(Math.PI / 2), 0.3, 0.45, 0.95), at(barrel(0.07, 0.25).rotateX(Math.PI / 2), -0.3, 0.45, 0.92), at(cyl(0.42, 0.14, M("metal")).rotateX(Math.PI / 2), 0, 0, 0.9));
  const arms: THREE.Object3D[] = [];
  for (let k = 0; k < 4; k++) {
    const hinge = new THREE.Group(), a = (k * Math.PI) / 2 + Math.PI / 4;
    hinge.position.set(Math.cos(a) * 0.85, Math.sin(a) * 0.85, 0.8);
    hinge.rotation.z = a;
    const pivot = group(bar([0, 0, 0], [0, 0, 1.6], 0.055, M("white")), new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), M("grey")));
    const fore = group(bar([0, 0, 0], [0, 0, 1.5], 0.045, M("white")), new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), M("grey")), at(box(0.2, 0.26, 0.08, M("carbon"), 0.02), -0.05, 0, 1.52));
    fore.position.z = 1.6;
    fore.rotation.y = -0.25;
    pivot.add(fore);
    pivot.rotation.y = 0.6; // open
    hinge.add(pivot);
    body.add(hinge);
    arms.push(pivot);
  }
  const plumes: THREE.Mesh[] = [];
  for (const sx of sideways ? [-1, 1] : [0]) {
    const engine = group(nozzle(0.2, 0.4));
    const plume = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 1.1, 7, 32, 24, true), plumeMaterial());
    plume.position.y = -3.7;
    plume.renderOrder = 6;
    engine.add(plume);
    plumes.push(plume);
    if (sideways) { // on the flanks, firing forward and outward past the target
      engine.rotation.set(-Math.PI / 2, 0, sx * 0.5, "ZXY");
      engine.position.set(sx * 0.95, -0.4, 0.6);
    } else {
      engine.rotation.x = Math.PI / 2;
      engine.position.set(0, 0, -1.05);
    }
    body.add(engine);
  }
  const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffe9a8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  body.add(beacon);
  return { group: body, arms, plumes, beacon };
}

const LOG_V = "#include <common>\n#include <logdepthbuf_pars_vertex>";
const LOG_F = "#include <common>\n#include <logdepthbuf_pars_fragment>";
const NOISE = /* glsl */ `
float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1,0)), f.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), f.x), f.y); }
float f2(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n2(p); p = p * 2.07 + 3.1; a *= 0.5; } return s; }`;

/** Rocket exhaust in vacuum: thin, blue, bright at the nozzle, gone a few metres out. */
function plumeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uPower: { value: 0 }, uTime: { value: 0 } },
    vertexShader: `${LOG_V}
varying vec2 vUv; varying float vEdge;
void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vEdge = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `${LOG_F}
uniform float uPower, uTime; varying vec2 vUv; varying float vEdge;${NOISE}
void main() {
#include <logdepthbuf_fragment>
  float down = 1.0 - vUv.y;
  float f = pow(1.0 - down, 2.6) * smoothstep(0.0, 0.9, vEdge) * (0.75 + 0.5 * n2(vec2(vUv.x * 14.0, down * 5.0 - uTime * 14.0)));
  vec3 c = mix(vec3(0.25, 0.45, 1.0), vec3(0.95, 0.97, 1.0), pow(1.0 - down, 5.0));
  gl_FragColor = vec4(c * f * uPower * 1.3, f * uPower);
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

/**
 * Re-entry: every glowing piece is a strip stretched back along the path (local -x) that always turns
 * its face to the camera: white-hot at the head, then yellow, orange and a dark red, ragged tail.
 */
const PIECES = 34;
function wakeMesh(): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const geo = new THREE.InstancedBufferGeometry();
  const strip = new THREE.PlaneGeometry(1, 1, 24, 1);
  geo.index = strip.index;
  geo.setAttribute("position", strip.attributes.position);
  geo.setAttribute("uv", strip.attributes.uv);
  geo.setAttribute("aAt", new THREE.InstancedBufferAttribute(new Float32Array(PIECES * 3), 3)); // head, metres
  geo.setAttribute("aSize", new THREE.InstancedBufferAttribute(new Float32Array(PIECES * 2), 2)); // length, width
  geo.setAttribute("aHeat", new THREE.InstancedBufferAttribute(new Float32Array(PIECES * 2), 2)); // brightness, seed
  geo.instanceCount = PIECES;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `${LOG_V}
attribute vec3 aAt; attribute vec2 aSize; attribute vec2 aHeat;
varying vec2 vUv; varying vec2 vHeat; varying float vRatio;
void main() {
  vUv = vec2(0.5 - position.x, position.y * 2.0); // x: 0 at the head, 1 at the end of the tail
  vHeat = aHeat; vRatio = aSize.x / max(aSize.y, 0.001);
  vec4 head = modelViewMatrix * vec4(aAt, 1.0);
  vec3 axis = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
  float m = length((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
  vec3 side = normalize(cross(axis, normalize(head.xyz)));
  vec4 mv = head;
  mv.xyz += axis * m * (0.5 * aSize.y - vUv.x * aSize.x) + side * m * position.y * aSize.y;
  gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `${LOG_F}
uniform float uTime; varying vec2 vUv; varying vec2 vHeat; varying float vRatio;${NOISE}
void main() {
#include <logdepthbuf_fragment>
  float x = vUv.x * vRatio, y = vUv.y; // x in widths from the head
  float turb = f2(vec2(x * 0.9 - uTime * 7.0, y * 1.7 + vHeat.y * 17.0)) - 0.5;
  float wide = mix(0.34, 0.62, smoothstep(0.0, 0.5, vUv.x)); // narrow behind the shock, spreading later
  float nose = x < 0.5 ? sqrt(max(0.0, 1.0 - pow(1.0 - x * 2.0, 2.0))) : 1.0;
  float d = abs(y + turb * 0.55 * smoothstep(0.2, 3.0, x)) / (wide * nose + 0.001);
  float body = exp(-d * d * 2.4), core = exp(-d * d * 16.0);
  float along = pow(1.0 - vUv.x, 1.7);
  float rag = mix(1.0, smoothstep(-0.25, 0.3, turb + 0.28 - vUv.x * 0.35), smoothstep(0.1, 0.6, vUv.x));
  float heat = along * rag;
  vec3 c = vec3(0.55, 0.08, 0.02) * body * heat;
  c += vec3(1.0, 0.36, 0.07) * body * heat * heat;
  c += vec3(1.0, 0.78, 0.42) * core * pow(along, 3.0) * 1.2;
  c += vec3(1.0, 0.96, 0.9) * exp(-(pow(x - 0.42, 2.0) * 14.0 + y * y * 16.0)) * 1.1;
  c += vec3(0.42, 0.3, 0.75) * exp(-pow((length(vec2((x - 0.5) * 1.5, y)) - 0.62) * 9.0, 2.0)) * step(x, 0.6) * 0.35; // violet bow shock
  c *= vHeat.x;
  gl_FragColor = vec4(c, clamp(max(c.r, c.b), 0.0, 1.0));
}`,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 7;
  return m;
}

// ---------- the mission ----------

export interface CleanupFrame {
  /** World position the camera should look at. */
  look: THREE.Vector3;
  /** Suggested camera distance, AU. */
  dist: number;
  phase: "approach" | "capture" | "deorbit" | "reentry" | "done";
  text: string;
  progress: number; // 0..1 over the whole mission
  /** Orientation of the orbit frame (along-track, up, cross-track): the camera turns with it. */
  frame: THREE.Quaternion;
  altKm: number;
  sepM: number;
  /** How many times faster than real life the mission clock runs. */
  rate: number;
}

const PHASES = [
  { id: "approach", dur: 10 },
  { id: "capture", dur: 6 },
  { id: "deorbit", dur: 20 },
  { id: "reentry", dur: 13 },
] as const;

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

interface Piece { t0: number; back: number; side: number; up: number; len: number; w: number; life: number }

export class CleanupMission {
  readonly group = new THREE.Group();
  readonly info: DerelictInfo;
  readonly works: boolean;
  jd: number;
  private t = 0;
  private els: SatElements;
  /** The caught pair turns as one around the target. */
  private pair = new THREE.Group();
  private target: THREE.Group;
  private cleaner: Cleaner;
  private net: THREE.Mesh | null = null;
  private tether: THREE.Line;
  private wake = wakeMesh();
  private pieces: Piece[] = [];
  private spin = new THREE.Vector3(0.21, 0.13, 0.05); // rad/s: dead satellites tumble
  private rate = 1;
  private logDist = Math.log(150);
  private altEnd = 0;
  private own: THREE.Material[] = [];

  constructor(
    omm: Omm,
    readonly method: CaptureMethod,
    jd: number,
    private earthWorld: (jd: number) => THREE.Vector3,
    private toWorldDir: (v: Vec3, out: THREE.Vector3) => THREE.Vector3,
    glow: THREE.Texture,
    env: THREE.Texture,
  ) {
    this.info = DERELICT_INFO[omm.NORAD_CAT_ID];
    this.works = METHODS[method].works;
    this.els = elementsOf(omm);
    // start over the afternoon side, heading for the evening: sunlit during the chase, and dusk below
    // when it burns
    const height = (t: number) => this.toWorldDir(satPosition(this.els, t), new THREE.Vector3()).normalize().dot(this.earthWorld(t).negate().normalize());
    let start = jd, best = -9;
    for (let m = 0; m < 110; m++) {
      const t = jd + m / 1440, h = height(t);
      const score = -Math.abs(h - 0.42) + (height(t + 1 / 1440) < h ? 0 : -0.5);
      if (score > best) { best = score; start = t; }
    }
    this.jd = start;
    this.target = this.info.model === "envisat" ? envisatModel()
      : this.info.model === "h2a" ? stageModel(11, 4, 0xd9cbb4, 0xc9762e)
      : stageModel(11.5, 3.9, 0xdfe2e4, 0x8d949c);
    const tethered = method === "net" || method === "harpoon";
    this.cleaner = cleanerModel(glow, tethered);
    // own copies of the shared materials: these reflect the scene, and later glow with heat
    const copies = new Map<THREE.Material, THREE.Material>();
    for (const root of [this.target, this.cleaner.group]) root.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
      let c = copies.get(o.material) as THREE.MeshStandardMaterial | undefined;
      if (!c) {
        c = o.material.clone();
        c.envMap = env;
        c.envMapIntensity = 0.42;
        copies.set(o.material, c);
        this.own.push(c);
      }
      o.material = c;
    });
    this.tether = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0 }));
    this.tether.frustumCulled = false;
    this.pair.add(this.target, this.cleaner.group, this.tether);
    if (method === "net") {
      this.net = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), new THREE.MeshBasicMaterial({ color: 0xe9d9a8, wireframe: true, transparent: true, opacity: 0, depthWrite: false }));
      this.pair.add(this.net);
    }
    this.group.add(this.pair, this.wake);
    const rnd = mulberry32(omm.NORAD_CAT_ID);
    for (let k = 1; k < PIECES; k++) {
      const big = rnd() ** 2;
      this.pieces.push({ t0: 0.36 + rnd() * 0.36, back: 60 + rnd() * 190, side: (rnd() - 0.5) * 52, up: (rnd() - 0.6) * 44, len: 26 + 70 * big, w: 1.6 + 5 * big, life: 0.22 + rnd() * 0.34 });
    }
    // the whole mission is drawn in metres around the target; the group carries the scale
    this.group.scale.setScalar(METRE);
  }

  get totalSeconds(): number {
    return PHASES.reduce((a, p) => a + p.dur, 0);
  }

  /** Advance by dt real seconds. */
  step(dt: number): CleanupFrame {
    this.t += dt;
    let t = this.t;
    let k = 0;
    while (k < PHASES.length && t > PHASES[k].dur) { t -= PHASES[k].dur; k++; }
    const failed = !this.works && k >= 2; // the magnet cannot hold: the mission ends after the attempt
    const phase = failed || k >= PHASES.length ? "done" : PHASES[k].id;
    const u = phase === "done" ? 1 : Math.min(1, t / PHASES[k].dur);
    const ease = smooth(u);

    // mission clock: real time for the chase and the catch, a gentle 20x on the way down; the change
    // of pace is eased, so the ground never lurches
    const want = phase === "deorbit" ? 1 + 21 * smooth((u - 0.2) / 0.3) : phase === "reentry" ? 14 : phase === "done" ? 6 : 1;
    this.rate += (want - this.rate) * (1 - Math.exp(-dt * 1.6));
    this.jd += (dt * this.rate) / 86400;

    // where the target is, and its local frame (radial, along-track, cross-track)
    const p = satPosition(this.els, this.jd);
    const p2 = satPosition(this.els, this.jd + 20 / 86400);
    const R = this.toWorldDir(p, new THREE.Vector3()).normalize();
    const V = this.toWorldDir([p2[0] - p[0], p2[1] - p[1], p2[2] - p[2]], new THREE.Vector3());
    V.addScaledVector(R, -V.dot(R)).normalize();
    const N = new THREE.Vector3().crossVectors(V, R).normalize(); // x = V, y = R, z = V × R: right-handed
    const r0Km = Math.hypot(...p) * AU_KM;

    // altitude: the real orbit until the burn, then down to the atmosphere
    let rKm = r0Km;
    if (phase === "deorbit") rKm = r0Km + (RE_KM + 122 - r0Km) * smooth((u - 0.18) / 0.82);
    if (phase === "reentry") rKm = RE_KM + 122 - 70 * u ** 1.4;
    if (phase === "done" && this.works) rKm = this.altEnd;
    else this.altEnd = rKm;
    const earth = this.earthWorld(this.jd);
    const centre = earth.clone().addScaledVector(R, rKm / AU_KM);
    this.group.position.copy(centre);
    // orient the group: local x = along-track, y = radial (up), z = cross-track
    this.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V, R, N));

    // target tumbles until it is caught; the grip stops it gradually
    const falling = phase === "deorbit" || phase === "reentry";
    const hold = !this.works ? 0 : falling || phase === "done" ? 1 : phase === "capture" ? smooth((u - 0.45) / 0.4) : 0;
    this.target.rotation.x += this.spin.x * dt * (1 - hold);
    this.target.rotation.y += this.spin.y * dt * (1 - hold);
    this.target.rotation.z += this.spin.z * dt * (1 - hold);

    // cleaner: from behind, closing in; it faces the target (+z of the cleaner toward it)
    const c = this.cleaner;
    const close = this.method === "arms" ? 6.6 : this.method === "magnet" ? 8 : 26;
    let sep = close;
    if (phase === "approach") sep = 3000 * (1 - u) ** 3 + 28;
    else if (phase === "capture") sep = 28 + (close - 28) * smooth(u / 0.6);
    c.group.position.set(-sep, -0.05 * Math.max(0, sep - 28), 0);
    c.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0));
    // with rigid arms the pair swings round, engines forward, and pushes against the motion; on a tether
    // the cleaner stays behind and pulls back
    this.pair.rotation.y = this.method === "arms" ? (falling ? (phase === "deorbit" ? Math.PI * smooth(u / 0.2) : Math.PI) : 0) : 0;
    this.pair.rotation.z = phase === "reentry" ? Math.sin(this.t * 1.3) * 0.12 * u : 0;

    // capture visuals
    const grip = this.method === "arms" && phase !== "approach" ? smooth(((phase === "capture" ? u : 1) - 0.35) / 0.5) : 0;
    for (const a of c.arms) a.rotation.y = 0.75 - 0.62 * grip;
    const tethered = (this.method === "net" || this.method === "harpoon") && ((phase === "capture" && u > 0.3) || falling);
    const reach = phase === "capture" ? smooth((u - 0.3) / 0.25) : 1;
    (this.tether.material as THREE.LineBasicMaterial).opacity = tethered && !(phase === "reentry" && u > 0.35) ? 0.9 : 0;
    const line = this.tether.geometry.attributes.position as THREE.BufferAttribute;
    const from = c.group.position.x + 1, hook = this.method === "net" ? -6 : -1.4;
    line.setXYZ(0, from, 0, 0);
    line.setXYZ(1, from + (hook - from) * reach, 0, 0);
    line.needsUpdate = true;
    if (this.net) {
      const m = this.net.material as THREE.MeshBasicMaterial;
      const size = this.info.model === "envisat" ? 11 : 7.2;
      const fly = phase === "capture" ? smooth((u - 0.1) / 0.45) : falling ? 1 : 0;
      this.net.position.set(c.group.position.x * (1 - fly), 0, 0);
      this.net.scale.set(0.6 + size * fly, 0.6 + size * fly * 0.8, 0.6 + size * fly * 0.8);
      m.opacity = fly > 0 ? (phase === "reentry" ? Math.max(0, 0.5 - u * 1.6) : 0.5) : 0;
    }

    // braking burn: starts once the pair has turned, fades out softly
    const power = phase === "deorbit" ? smooth((u - 0.2) / 0.05) * (1 - smooth((u - 0.62) / 0.08)) : 0;
    for (const pl of c.plumes) {
      const m = pl.material as THREE.ShaderMaterial;
      pl.visible = power > 0;
      m.uniforms.uPower.value = power;
      m.uniforms.uTime.value = this.t;
    }

    this.burn(phase === "reentry" ? u : phase === "done" && this.works ? 2 : 0);

    // a blinking beacon on the cleaner while it is far
    (c.beacon.material as THREE.SpriteMaterial).opacity = phase === "approach" && sep > 60 ? 0.5 + 0.5 * Math.sin(this.t * 6) : 0;
    c.beacon.scale.setScalar(Math.max(2, sep * 0.012));

    // camera distance: follows its goal smoothly, never jumps between phases
    const goal = phase === "approach" ? 62 + Math.min(sep, 400) * 0.22 : phase === "capture" ? 44 : phase === "deorbit" ? 44 + 26 * ease : phase === "reentry" ? 70 + 130 * smooth(u * 1.6) : this.works ? 2.4e6 : 60;
    this.logDist += (Math.log(goal) - this.logDist) * (1 - Math.exp(-dt * (phase === "done" ? 0.7 : 1.1)));
    const progressT = PHASES.reduce((a, ph, i) => a + (i < k ? ph.dur : i === k ? t : 0), 0);
    const altKm = rKm - RE_KM;
    return {
      look: centre, dist: Math.exp(this.logDist) * METRE, frame: this.group.quaternion.clone(),
      phase, sepM: sep, altKm, rate: this.rate,
      progress: phase === "done" ? 1 : progressT / this.totalSeconds,
      text: this.caption(phase, sep),
    };
  }

  /** Heating and break-up; u runs 0..1 through the re-entry, 0 before it and 2 after. */
  private burn(u: number): void {
    const g = this.wake.geometry;
    this.wake.visible = u > 0 && u < 1.02;
    const whole = u < 0.62 && u < 2, heat = smooth(u * 1.8);
    this.pair.visible = whole;
    if (!this.wake.visible) return;
    this.wake.material.uniforms.uTime.value = this.t;
    for (const m of this.own) (m as THREE.MeshStandardMaterial).emissive.setRGB(1.0 * heat, 0.24 * heat * heat, 0.05 * heat ** 3);
    const A = g.attributes.aAt as THREE.BufferAttribute, S = g.attributes.aSize as THREE.BufferAttribute, H = g.attributes.aHeat as THREE.BufferAttribute;
    // the main body: a sheath that grows, then burns away
    const on = smooth(u / 0.3) * (1 - smooth((u - 0.8) / 0.2));
    A.setXYZ(0, 5, 0, 0);
    S.setXY(0, 30 + 150 * smooth(u * 1.3), 9 + 9 * smooth(u * 1.5) - 9 * smooth((u - 0.6) / 0.35));
    H.setXY(0, on * (0.92 + 0.08 * Math.sin(this.t * 23)), 0.1);
    this.pieces.forEach((q, i) => {
      const a = (u - q.t0) / q.life; // each piece drops back and aside as it burns out
      const alive = a > 0 && a < 1;
      A.setXYZ(i + 1, -4 - q.back * Math.max(0, a) ** 1.5, q.up * Math.max(0, a), q.side * Math.max(0, a));
      S.setXY(i + 1, q.len * (0.35 + 0.65 * Math.min(1, Math.max(0, a) * 3)), q.w);
      H.setXY(i + 1, alive ? smooth(a * 8) * (1 - a) ** 0.8 * 0.95 : 0, (i % 13) / 13);
    });
    A.needsUpdate = S.needsUpdate = H.needsUpdate = true;
  }

  private caption(phase: CleanupFrame["phase"], sep: number): string {
    const km = (x: number) => (x >= 1000 ? `${(x / 1000).toFixed(1).replace(".", ",")} км` : `${Math.round(x)} м`);
    switch (phase) {
      case "approach":
        return `Уборщик догоняет цель по той же орбите: осталось ${km(sep)}. Оба летят со скоростью 7,5 км/с, но друг относительно друга — медленно.`;
      case "capture":
        if (!this.works) return "Магнит включён… но притянуть нечего: у старого спутника нет стыковочной пластины.";
        return this.method === "arms" ? "Захват: уборщик подстраивается под кувыркание цели и смыкает руки."
          : this.method === "net" ? "Выстрел сетью: она раскрывается и обволакивает цель, трос натягивается."
          : "Выстрел гарпуном: он пробивает обшивку, цель на тросе.";
      case "deorbit":
        return this.method === "arms" ? "Связка разворачивается двигателем вперёд и тормозит против полёта: орбита опускается." : "Уборщик тормозит и тянет цель назад на тросе: орбита опускается.";
      case "reentry":
        return "Вход в атмосферу. Воздух перед связкой сжимается и раскаляется до тысяч градусов, она разваливается и сгорает.";
      default:
        return this.works ? "Готово: объект сгорел в атмосфере." : "Захват не удался.";
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Line || o instanceof THREE.Sprite) {
        o.geometry.dispose();
        if (!(o.material instanceof THREE.MeshStandardMaterial)) (o.material as THREE.Material).dispose();
      }
    });
    for (const m of this.own) m.dispose();
  }
}
