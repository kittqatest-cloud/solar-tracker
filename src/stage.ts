// The place where hands-on missions happen: its own small scene in metres with its own camera, plus
// the controls drawn over it (gauges, a stick, buttons, messages). main.ts runs one Game at a time
// instead of the Solar System view.
import * as THREE from "three";
import { fbm3, mulberry32 } from "./noise";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface Game {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  step(dt: number, now: number): void;
  dispose(): void;
}

/** What a game may ask of the app around it. */
export interface GameHost {
  renderer: THREE.WebGLRenderer;
  env: THREE.Texture;
  root: HTMLElement;
  /** Engine or gas rumble, 0..1. */
  rumble(level: number): void;
  thud(strength: number): void;
  /** Leave the game. */
  exit(): void;
}

// ---------- controls ----------

export class GameUi {
  readonly el = document.createElement("div");
  /** Stick deflection, -1..1; y up is forward. Keyboard arrows and WASD work too. */
  readonly stick = { x: 0, y: 0 };
  private gauges = new Map<string, { b: HTMLElement; box: HTMLElement }>();
  private msg: HTMLElement;
  private sayUntil = 0;
  private keys = new Set<string>();
  private touch = { x: 0, y: 0 };
  private keyMap = new Map<string, () => void>();
  private off: (() => void)[] = [];

  constructor(root: HTMLElement, title: string, onExit: () => void) {
    this.el.id = "game";
    this.el.innerHTML = `<div class="g-top"><button class="icon g-exit" title="Выйти" aria-label="Выйти из миссии"><svg viewBox="0 0 16 16" width="16" height="16"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg></button><div class="g-gauges"></div></div>
      <div class="g-msg" role="status"></div><div class="g-left"></div><div class="g-right"></div><div class="g-card" hidden></div>`;
    this.el.setAttribute("aria-label", title);
    root.appendChild(this.el);
    this.msg = this.el.querySelector(".g-msg")!;
    this.el.querySelector(".g-exit")!.addEventListener("click", onExit);
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onExit();
      this.keys.add(e.code);
      const f = this.keyMap.get(e.code);
      if (f && !e.repeat) f();
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
    };
    const up = (e: KeyboardEvent) => this.keys.delete(e.code);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    this.off.push(() => window.removeEventListener("keydown", down), () => window.removeEventListener("keyup", up));
  }

  gauge(id: string, name: string, unit = ""): void {
    const box = document.createElement("div");
    box.className = "g-gauge";
    box.innerHTML = `<span>${name}</span><b>—</b>${unit ? `<i>${unit}</i>` : ""}`;
    this.el.querySelector(".g-gauges")!.appendChild(box);
    this.gauges.set(id, { b: box.querySelector("b")!, box });
  }
  set(id: string, value: string, state: "" | "good" | "warn" | "bad" = ""): void {
    const g = this.gauges.get(id)!;
    if (g.b.textContent !== value) g.b.textContent = value;
    g.box.dataset.state = state;
  }

  addStick(label: string): void {
    const pad = document.createElement("div");
    pad.className = "g-stick";
    pad.innerHTML = `<i></i><span>${label}</span>`;
    this.el.querySelector(".g-left")!.appendChild(pad);
    const knob = pad.querySelector("i")!;
    let id = -1;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      const r = pad.getBoundingClientRect(), R = r.width / 2;
      let x = (e.clientX - r.left - R) / (R * 0.75), y = (r.top + R - e.clientY) / (R * 0.75);
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      this.touch = { x, y };
      knob.style.transform = `translate(${x * R * 0.62}px, ${-y * R * 0.62}px)`;
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      this.touch = { x: 0, y: 0 };
      knob.style.transform = "";
    };
    pad.addEventListener("pointerdown", (e) => {
      id = e.pointerId;
      pad.setPointerCapture(id);
      move(e);
    });
    pad.addEventListener("pointermove", move);
    pad.addEventListener("pointerup", end);
    pad.addEventListener("pointercancel", end);
  }

  button(html: string, onPress: () => void, key = "", cls = ""): HTMLButtonElement {
    const b = document.createElement("button");
    b.className = `g-btn ${cls}`;
    b.innerHTML = html;
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); onPress(); });
    this.el.querySelector(".g-right")!.appendChild(b);
    if (key) this.keyMap.set(key, onPress);
    return b;
  }

  /** New phase, new controls: drop the buttons and gauges. */
  clear(): void {
    this.el.querySelector(".g-right")!.replaceChildren();
    this.el.querySelector(".g-gauges")!.replaceChildren();
    this.keyMap.clear();
    this.gauges.clear();
  }
  showStick(on: boolean): void {
    this.el.querySelector<HTMLElement>(".g-left")!.style.visibility = on ? "" : "hidden";
  }

  /** Read the stick once a frame. */
  poll(): void {
    const k = (...c: string[]) => (c.some((x) => this.keys.has(x)) ? 1 : 0);
    this.stick.x = this.touch.x || k("ArrowRight", "KeyD") - k("ArrowLeft", "KeyA");
    this.stick.y = this.touch.y || k("ArrowUp", "KeyW") - k("ArrowDown", "KeyS");
    if (this.sayUntil && performance.now() > this.sayUntil) {
      this.sayUntil = 0;
      this.msg.classList.remove("on");
    }
  }

  say(text: string, seconds = 5, state: "" | "bad" | "good" = ""): void {
    this.msg.textContent = text;
    this.msg.dataset.state = state;
    this.msg.classList.add("on");
    this.sayUntil = performance.now() + seconds * 1000;
  }

  /** The closing card; `actions` are its buttons, the first one is the main choice. */
  finish(html: string, actions: [string, () => void][]): HTMLElement {
    this.msg.classList.remove("on");
    for (const c of [".g-left", ".g-right"]) this.el.querySelector<HTMLElement>(c)!.hidden = true;
    const card = this.el.querySelector<HTMLElement>(".g-card")!;
    card.hidden = false;
    card.innerHTML = `${html}<div class="actions"></div>`;
    actions.forEach(([name, fn], i) => {
      const b = document.createElement("button");
      b.textContent = name;
      if (i) b.className = "ghost";
      b.addEventListener("click", fn);
      card.querySelector(".actions")!.appendChild(b);
    });
    return card;
  }
  /** Put the card away and give the controls back. */
  reopen(): void {
    for (const c of [".g-left", ".g-right"]) this.el.querySelector<HTMLElement>(c)!.hidden = false;
    this.el.querySelector<HTMLElement>(".g-card")!.hidden = true;
  }

  dispose(): void {
    for (const f of this.off) f();
    this.el.remove();
  }
}

// ---------- ground ----------

export interface GroundSpec {
  seed: number;
  half: number; // metres from the centre to the edge of the detailed part
  relief: number; // height of the gentle hills, m
  craters: number;
  maxCrater: number; // largest random crater radius, m
  fixed?: [number, number, number, number?][]; // x, z, radius, depth factor
  boulders: number;
  boulderMax: number;
  boulderNear?: [number, number, number][]; // extra clusters: x, z, radius
  clear?: [number, number, number][]; // boulder-free patches: x, z, radius
  color: number;
  /** A second soil, lying in patches hundreds of metres across. */
  tone?: number;
  mountains?: number; // height of the hills on the horizon, m
  settle?: boolean; // the far hills level out before the edge, for views from high above
  worldRadius: number; // the horizon drops away accordingly, m
  /** Strength of the small bumps and pits. */
  rough: number;
}

/** An angular boulder: a ball cut by random planes, its edges a little worn. */
export function boulderGeometry(seed: number, detail = 3): THREE.BufferGeometry {
  const rnd = mulberry32(seed * 977 + 5);
  const ico = new THREE.IcosahedronGeometry(1, detail);
  ico.deleteAttribute("normal");
  ico.deleteAttribute("uv");
  const geo = mergeVertices(ico), pos = geo.attributes.position as THREE.BufferAttribute;
  const cuts = Array.from({ length: 15 }, () => {
    const u = rnd() * 2 - 1, a = rnd() * 6.283, q = Math.sqrt(1 - u * u);
    return { n: new THREE.Vector3(q * Math.cos(a), u, q * Math.sin(a)), d: 0.62 + rnd() * 0.3 };
  });
  const sx = 1 + rnd() * 0.25, sy = 0.68 + rnd() * 0.22, v = new THREE.Vector3();
  for (let k = 0; k < pos.count; k++) {
    v.fromBufferAttribute(pos, k).normalize();
    let r = 1;
    for (const c of cuts) {
      const q = v.dot(c.n);
      if (q > 0.05) r = Math.min(r, c.d / q);
    }
    r *= 1 + 0.16 * (fbm3(v.x * 2.4 + seed, v.y * 2.4, v.z * 2.4, 3, seed) - 0.5);
    pos.setXYZ(k, v.x * r * sx, v.y * r * sy, v.z * r);
  }
  geo.computeVertexNormals();
  return geo;
}

const detailGlsl = /* glsl */ `
float gh(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gh(i), gh(i + vec2(1,0)), f.x), mix(gh(i + vec2(0,1)), gh(i + vec2(1,1)), f.x), f.y); }
float pit(vec2 p, float cell, float keep) {
  vec2 i = floor(p / cell), f = p / cell - i;
  float q = gh(i + 7.7), r = 0.05 + 0.28 * q * q;
  float d = distance(f, vec2(0.36) + 0.28 * vec2(gh(i), gh(i + 3.1))) / r;
  return gh(i + 1.3) < keep ? r * cell * (0.35 + 0.65 * gh(i + 5.9)) * (d < 1.0 ? 0.3 * (d * d - 1.0) + 0.05 : 0.05 * exp(-(d - 1.0) * 4.0)) : 0.0;
}
float ground(vec2 p, float px) {
  float h = 0.0;
  h += 0.09 * gn(p * 0.55) * (1.0 - smoothstep(0.4, 1.6, px)) + 0.05 * gn(p * 2.3 + 5.0) * (1.0 - smoothstep(0.1, 0.4, px)) + 0.012 * gn(p * 9.0 + 9.0) * (1.0 - smoothstep(0.025, 0.1, px));
  h += pit(p, 17.0, 0.55) * (1.0 - smoothstep(1.5, 6.0, px)) + pit(p + 31.0, 5.3, 0.4) * (1.0 - smoothstep(0.5, 2.0, px)) + pit(p + 73.0, 1.4, 0.35) * (1.0 - smoothstep(0.15, 0.6, px));
  return h;
}`;

export class Ground {
  readonly group = new THREE.Group();
  readonly boulders: { x: number; z: number; r: number }[] = [];
  private n: number;
  private cell: number;
  private h: Float32Array;

  constructor(readonly spec: GroundSpec, touch: boolean) {
    const N = (this.n = touch ? 320 : 512);
    const half = spec.half;
    const cell = (this.cell = (2 * half) / (N - 1));
    const h = (this.h = new Float32Array(N * N));
    const rnd = mulberry32(spec.seed);
    // gentle hills: noise on a coarse grid, stretched over the fine one
    const C = 65, coarse = new Float32Array(C * C);
    for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) coarse[j * C + i] = (fbm3((i / C) * 7, spec.seed, (j / C) * 7, 4, spec.seed) - 0.5) * 2 * spec.relief;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = (i / (N - 1)) * (C - 1.001), v = (j / (N - 1)) * (C - 1.001), a = Math.floor(u), b = Math.floor(v), fu = u - a, fv = v - b;
      const s = (x: number) => x * x * (3 - 2 * x), k = b * C + a, su = s(fu), sv = s(fv);
      h[j * N + i] = (coarse[k] * (1 - su) + coarse[k + 1] * su) * (1 - sv) + (coarse[k + C] * (1 - su) + coarse[k + C + 1] * su) * sv;
    }
    const dig = (cx: number, cz: number, r: number, deep = 1) => {
      const depth = r * 0.36 * deep, rim = r * 0.085 * deep, reach = r * 2.4;
      const i0 = Math.max(0, Math.floor((cx - reach + half) / cell)), i1 = Math.min(N - 1, Math.ceil((cx + reach + half) / cell));
      const j0 = Math.max(0, Math.floor((cz - reach + half) / cell)), j1 = Math.min(N - 1, Math.ceil((cz + reach + half) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(i * cell - half - cx, j * cell - half - cz) / r;
        if (d < 1) h[j * N + i] += -depth + (depth + rim) * d ** 2.4;
        else if (d < 2.4) h[j * N + i] += rim * (1 / d ** 3) * (1 - (d - 1) / 1.4);
      }
    };
    for (const [x, z, r, deep] of spec.fixed ?? []) dig(x, z, r, deep);
    for (let k = 0; k < spec.craters; k++) {
      const r = Math.min(spec.maxCrater, 3.2 / Math.sqrt(rnd() + 1e-4)), x = (rnd() * 2 - 1) * half, z = (rnd() * 2 - 1) * half;
      if (!(spec.clear ?? []).some(([a, b, q]) => Math.hypot(a - x, b - z) < q + r)) dig(x, z, r, 0.45 + rnd() * 0.55);
    }
    // the small world curves away; the edge settles to the level of the far terrain
    const drop = (d: number) => (d * d) / (2 * spec.worldRadius);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i * cell - half, z = j * cell - half, e = Math.max(Math.abs(x), Math.abs(z)) / half;
      const k = 1 - THREE.MathUtils.smoothstep(e, 0.82, 1);
      h[j * N + i] = h[j * N + i] * k - (1 - THREE.MathUtils.smoothstep(1 - e, 0, 0.05)) * half * 0.004 - drop(Math.hypot(x, z));
    }

    const mat = this.material();
    const geo = new THREE.PlaneGeometry(2 * half, 2 * half, N - 1, N - 1).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) pos.setY(k, h[k]);
    geo.computeVertexNormals();
    const near = new THREE.Mesh(geo, mat);
    near.receiveShadow = near.castShadow = true;
    this.group.add(near);

    // far terrain out to the horizon, with hills
    const reach = Math.min(half * 26, spec.worldRadius * 0.8), F = 121;
    const far = new THREE.PlaneGeometry(2, 2, F - 1, F - 1).rotateX(-Math.PI / 2);
    const fp = far.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < fp.count; k++) { // vertices crowd toward the middle
      const s = (t: number) => Math.sign(t) * (Math.abs(t) * 0.12 + Math.abs(t) ** 3 * 0.88) * reach;
      const x = s(fp.getX(k)), z = s(fp.getZ(k)), d = Math.hypot(x, z);
      const e = Math.max(Math.abs(x), Math.abs(z)) / half; // under the detailed part it dives out of sight
      const m = (spec.mountains ?? 0) * THREE.MathUtils.smoothstep(d, half * 1.6, reach * 0.55) * Math.max(0, fbm3((x / reach) * 6 + 3, 1, (z / reach) * 6, 5, spec.seed + 9) - 0.42) * 2.6 * (spec.settle ? 1 - THREE.MathUtils.smoothstep(d, reach * 0.55, reach * 0.95) : 1);
      fp.setXYZ(k, x, (e < 0.7 ? -half * 0.12 : e < 1 ? -half * 0.003 : 0) + m - drop(d), z);
    }
    far.computeVertexNormals();
    const farMesh = new THREE.Mesh(far, mat);
    farMesh.receiveShadow = false;
    this.group.add(farMesh);

    // boulders
    const M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const kinds = [11, 27, 43, 58, 64].map((s) => boulderGeometry(s, touch ? 2 : 3));
    const rockMat = this.material(1.12, 0.55);
    const lists: THREE.Matrix4[][] = kinds.map(() => []);
    const put = (x: number, z: number, r: number) => {
      if ((spec.clear ?? []).some(([a, b, c]) => Math.hypot(a - x, b - z) < c + r)) return;
      if (r > 0.35) this.boulders.push({ x, z, r });
      e.set((rnd() - 0.5) * 0.7, rnd() * 6.283, (rnd() - 0.5) * 0.7);
      const sq = 0.6 + rnd() * 0.4;
      lists[Math.floor(rnd() * kinds.length)].push(M4.compose(new THREE.Vector3(x, this.height(x, z) + r * sq * 0.35, z), q.setFromEuler(e), new THREE.Vector3(r, r * sq, r * (0.7 + rnd() * 0.5))).clone());
    };
    const size = () => Math.min(spec.boulderMax, 0.16 / (rnd() + 0.012) ** 0.75);
    for (let k = 0; k < spec.boulders; k++) put((rnd() * 2 - 1) * half * 0.9, (rnd() * 2 - 1) * half * 0.9, size());
    for (const [x, z, r] of spec.boulderNear ?? []) for (let k = 0; k < 420; k++) {
      const a = rnd() * 6.283, d = r * (0.5 + 1.3 * Math.sqrt(rnd()));
      put(x + Math.cos(a) * d, z + Math.sin(a) * d, size() * 1.5);
    }
    // past the detailed part they are only seen from afar
    if (!spec.mountains) for (let k = 0; k < spec.boulders * 0.4; k++) {
      const a = rnd() * 6.283, d = half * (1.35 + 0.9 * rnd()), r = size() * 1.6;
      lists[k % kinds.length].push(M4.compose(new THREE.Vector3(Math.cos(a) * d, r * 0.3 - drop(d), Math.sin(a) * d), q.setFromEuler(e.set(0, rnd() * 6, 0)), new THREE.Vector3(r, r * 0.8, r)).clone());
    }
    kinds.forEach((g, i) => {
      const im = new THREE.InstancedMesh(g, rockMat, lists[i].length);
      lists[i].forEach((m, k) => im.setMatrixAt(k, m));
      im.castShadow = im.receiveShadow = true;
      this.group.add(im);
    });
  }

  /** The same soil for anything else that stands on it. */
  material(tint = 1, rough = 1): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(this.spec.color).multiplyScalar(tint), roughness: 1, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uRough = { value: this.spec.rough * rough };
      sh.uniforms.uTone = { value: new THREE.Color(this.spec.tone ?? this.spec.color).multiplyScalar(tint) };
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW;").replace("#include <project_vertex>", "#include <project_vertex>\nvec4 wp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nwp = instanceMatrix * wp;\n#endif\nvW = (modelMatrix * wp).xyz;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vW; uniform float uRough; uniform vec3 uTone;${detailGlsl}`)
        .replace("#include <color_fragment>", `#include <color_fragment>
  diffuseColor.rgb = mix(diffuseColor.rgb, uTone, smoothstep(0.38, 0.62, gn(vW.xz * 0.0011 + 3.0) * 0.55 + gn(vW.xz * 0.0047) * 0.3 + gn(vW.xz * 0.021) * 0.15));
  { float t = gn(vW.xz * 0.012) * 0.5 + gn(vW.xz * 0.05 + 7.0) * 0.3 + gn(vW.xz * 1.7) * 0.2; diffuseColor.rgb *= 0.78 + 0.44 * t; }`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
  { float px = max(length(dFdx(vW)), length(dFdy(vW))), e = clamp(px * 0.7, 0.02, 1.5);
    vec2 g = vW.xz + vW.y * vec2(0.83, 0.61); float a = ground(g, px), bx = ground(g + vec2(e, 0.0), px), bz = ground(g + vec2(0.0, e), px);
    normal = normalize(normal - mat3(viewMatrix) * vec3(bx - a, 0.0, bz - a) / e * uRough); }`);
    };
    return m;
  }

  height(x: number, z: number): number {
    const N = this.n, half = this.spec.half;
    const u = Math.min(N - 1.001, Math.max(0, (x + half) / this.cell)), v = Math.min(N - 1.001, Math.max(0, (z + half) / this.cell));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * N + i;
    return (this.h[k] * (1 - a) + this.h[k + 1] * a) * (1 - b) + (this.h[k + N] * (1 - a) + this.h[k + N + 1] * a) * b;
  }
  /** Surface normal averaged over a footprint of radius r. */
  normal(x: number, z: number, r: number): THREE.Vector3 {
    return new THREE.Vector3(this.height(x - r, z) - this.height(x + r, z), 2 * r, this.height(x, z - r) - this.height(x, z + r)).normalize();
  }
  /** Can something with legs of radius r stand here? Reason if not. */
  check(x: number, z: number, r: number, maxSlope: number, maxRock: number): "" | "slope" | "rocks" {
    if (this.boulders.some((b) => b.r > maxRock && Math.hypot(b.x - x, b.z - z) < r + b.r)) return "rocks";
    return THREE.MathUtils.radToDeg(Math.acos(this.normal(x, z, r).y)) > maxSlope ? "slope" : "";
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    });
  }
}

/** Ring on the ground under the craft: green where it can touch down, red where it cannot. */
export class Footprint {
  readonly mesh: THREE.Line;
  private n = 64;
  constructor(private ground: Ground, private r: number) {
    this.mesh = new THREE.Line(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array((this.n + 1) * 3), 3)),
      new THREE.LineBasicMaterial({ color: 0x7fdca4, depthTest: false, transparent: true, opacity: 0.95 }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
  place(x: number, z: number, ok: boolean): void {
    const p = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k <= this.n; k++) {
      const a = (k / this.n) * Math.PI * 2, px = x + Math.cos(a) * this.r, pz = z + Math.sin(a) * this.r;
      p.setXYZ(k, px, this.ground.height(px, pz) + 0.15, pz);
    }
    p.needsUpdate = true;
    (this.mesh.material as THREE.LineBasicMaterial).color.setHex(ok ? 0x7fdca4 : 0xff7a70);
  }
}

/** Black sky with stars; a low Sun with shadows that follow the craft. */
export function daylight(scene: THREE.Scene, dir: THREE.Vector3, span: number, strength = 3.4): (at: THREE.Vector3, wide?: number) => void {
  scene.background = new THREE.Color(0x000000);
  const rnd = mulberry32(8), pos: number[] = [];
  for (let k = 0; k < 1500; k++) {
    const u = rnd() * 2 - 1, a = rnd() * 6.283, s = Math.sqrt(1 - u * u);
    pos.push(s * Math.cos(a) * 5e5, u * 5e5, s * Math.sin(a) * 5e5);
  }
  const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)),
    new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.55 }));
  scene.add(stars);
  const sun = new THREE.DirectionalLight(0xfff3e0, strength);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.002 * span;
  const c = sun.shadow.camera;
  c.left = c.bottom = -span;
  c.right = c.top = span;
  c.near = 1;
  c.far = span * 14;
  scene.add(sun, sun.target, new THREE.AmbientLight(0x8fa3c4, 0.1));
  let size = span;
  return (at, wide = span) => {
    if (Math.abs(wide / size - 1) > 0.12) { // in steps, so the shadow edges do not swim
      size = wide;
      c.left = c.bottom = -size;
      c.right = c.top = size;
      c.far = size * 14;
      c.updateProjectionMatrix();
      sun.shadow.normalBias = 0.002 * size;
    }
    sun.position.copy(at).addScaledVector(dir, size * 7);
    sun.target.position.copy(at);
    stars.position.copy(at);
  };
}
