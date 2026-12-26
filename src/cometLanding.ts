// Mission "Landing on a comet": Rosetta drops the little lander Philae onto comet 67P. First aim ahead
// of the turning comet, then catch the ground with harpoons: gravity is so weak that a missed shot
// means a long bounce, possibly into the shadow of a cliff.
import * as THREE from "three";
import { at, bar, box, cyl, M, tube } from "./modelKit";
import { loadModel } from "./modelViewer";
import { fbm3, mulberry32 } from "./noise";
import { boulderGeometry, daylight, Footprint, Game, GameHost, GameUi, Ground } from "./stage";
import { tex } from "./visuals";

const TURN = 0.21; // rad per game second (12.4 hours a turn in reality)
const FLIGHT = 4.2; // game seconds from release to the ground (7 hours in reality)
const RING = 0.42; // km, how close to the site the drop must come
const SITE = new THREE.Vector3(1, 0.34, 0.42).normalize(); // on the smaller lobe
const PACE = 3; // game metres per second for each real one
const PULL = 0.16; // gravity near the ground, sped up the same way
const REACH = 1.5; // m above the ground where the harpoons bite

/** Distance from the neck to the surface of the two-lobed nucleus, km. */
export function nucleus(d: THREE.Vector3): number {
  const exit = (cx: number, cy: number, cz: number, a: number, b: number, c: number): number => {
    // the ray leaves the neck, which lies inside both lobes
    const A = (d.x / a) ** 2 + (d.y / b) ** 2 + (d.z / c) ** 2, B = (d.x * cx) / a ** 2 + (d.y * cy) / b ** 2 + (d.z * cz) / c ** 2;
    const C = (cx / a) ** 2 + (cy / b) ** 2 + (cz / c) ** 2 - 1;
    return (B + Math.sqrt(Math.max(0, B * B - A * C))) / A;
  };
  const body = exit(-1.05, -0.12, 0, 1.72, 1.5, 1.05), head = exit(1.0, 0.24, 0, 1.12, 1.02, 0.95);
  const s = 0.09, r = s * Math.log(Math.exp(body / s) + Math.exp(head / s));
  const n = fbm3(d.x * 2.6 + 4, d.y * 2.6, d.z * 2.6, 6, 67) - 0.5, f = fbm3(d.x * 8, d.y * 8 + 2, d.z * 8, 4, 12) - 0.5;
  const step = Math.floor(n * 9) / 9; // terraces and cliffs
  return r * (1 + 0.2 * n + 0.13 * (step - n) + 0.05 * f);
}

function cometMesh(touch: boolean): THREE.Mesh {
  const geo = new THREE.SphereGeometry(1, touch ? 220 : 320, touch ? 140 : 200), p = geo.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    v.multiplyScalar(nucleus(v));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0x6d6761, roughness: 1 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vO;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvO = position;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vO;
float ch(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float cn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(ch(i), ch(i + vec3(1,0,0)), f.x), mix(ch(i + vec3(0,1,0)), ch(i + vec3(1,1,0)), f.x), f.y), mix(mix(ch(i + vec3(0,0,1)), ch(i + vec3(1,0,1)), f.x), mix(ch(i + vec3(0,1,1)), ch(i + vec3(1,1,1)), f.x), f.y), f.z); }
float bump(vec3 p) { return cn(p * 9.) * .05 + cn(p * 23.) * .022 + cn(p * 57.) * .01; }`)
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= .72 + .5 * cn(vO * 4.) * cn(vO * 15. + 3.) + .22 * cn(vO * 40.);")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
  { float e = .006, b = bump(vO); vec3 g = (vec3(bump(vO + vec3(e,0,0)), bump(vO + vec3(0,e,0)), bump(vO + vec3(0,0,e))) - b) / e;
    normal = normalize(normal - (viewMatrix * vec4(g, 0.)).xyz * .55); }`);
  };
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Philae: a six-sided box clad in solar cells on three splayed legs. Feet at y = 0, metres. */
function philae(): THREE.Group {
  const g = new THREE.Group();
  const hull = tube(0.52, 0.52, 0.72, M("solar"), 6);
  hull.position.y = 1.02;
  const lid = tube(0.54, 0.54, 0.05, M("carbon"), 6);
  lid.position.y = 1.4;
  g.add(hull, lid, at(tube(0.5, 0.42, 0.12, M("amber"), 6), 0, 0.62, 0), at(cyl(0.1, 0.4, M("metal")), 0, 0.42, 0));
  for (let k = 0; k < 6; k++) { // frames between the solar panels
    const a = (k / 6) * Math.PI * 2;
    g.add(bar([Math.sin(a) * 0.525, 0.67, Math.cos(a) * 0.525], [Math.sin(a) * 0.525, 1.38, Math.cos(a) * 0.525], 0.016, M("white")));
  }
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5, s = Math.sin(a), c = Math.cos(a);
    g.add(bar([0, 0.36, 0], [s * 0.78, 0.5, c * 0.78], 0.03, M("metal")), bar([s * 0.78, 0.5, c * 0.78], [s * 1.28, 0.1, c * 1.28], 0.026, M("metal")));
    for (const q of [-0.13, 0.13]) g.add(at(cyl(0.085, 0.05, M("grey")), s * 1.28 + c * q, 0.04, c * 1.28 - s * q));
  }
  g.add(bar([0.3, 1.4, 0.1], [0.3, 1.95, 0.1], 0.01, M("white")), bar([-0.3, 1.4, -0.1], [-0.3, 1.85, -0.1], 0.01, M("white")), at(box(0.2, 0.1, 0.16, M("black")), 0, 1.47, 0.2));
  g.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
  return g;
}

type Phase = "aim" | "cruise" | "fall" | "rest" | "over";

export class CometLanding implements Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.01, 1e5);
  private ui: GameUi;
  private phase: Phase = "aim";
  private t = 0;
  private since = 0;
  // the whole comet, kilometres
  private far = new THREE.Group();
  private comet = new THREE.Group();
  private aim = new THREE.Vector2(0.5, 0.2);
  private ring: THREE.LineLoop;
  private site: THREE.Sprite;
  private ahead: THREE.Sprite;
  private speck: THREE.Sprite;
  private jets: THREE.Mesh[] = [];
  private rosetta = new THREE.Group();
  private miss = 0;
  // near the ground, metres
  private near = new THREE.Group();
  private ground: Ground;
  private print: Footprint;
  private lander = philae();
  private cliffs: THREE.Mesh[] = [];
  private sun = new THREE.Vector3(-0.74, 0.5, 0.36).normalize();
  private light: (at: THREE.Vector3, wide?: number) => void;
  private pos = new THREE.Vector3(0, 46, 8);
  private vel = new THREE.Vector3(0, -PACE, 0);
  private spin = new THREE.Vector3();
  private gas = 100;
  private shots = 2;
  private touches = 0;
  private lines: THREE.Line[] = [];
  private dust: { mesh: THREE.InstancedMesh; p: Float32Array; v: Float32Array; age: number };
  private main: HTMLButtonElement | null = null;
  private look = new THREE.Vector3();
  private cut = false;
  private rnd = mulberry32(Math.floor(performance.now()));

  constructor(private host: GameHost, private onDone: (touches: number, lit: boolean) => void, private again: () => void) {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const sky = tex("milkyway.jpg");
    sky.mapping = THREE.EquirectangularReflectionMapping;
    this.scene.background = sky;
    this.scene.backgroundIntensity = 0.3;
    this.scene.backgroundRotation.set(1.1, 0.4, 2);
    this.scene.environment = host.env;
    this.scene.environmentIntensity = 0.12;

    // ---------- far view ----------
    const lamp = new THREE.DirectionalLight(0xfff4e6, 4.6);
    lamp.position.set(-6, 4.5, 6.5);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    Object.assign(lamp.shadow.camera, { left: -3.6, right: 3.6, top: 3.6, bottom: -3.6, near: 1, far: 20 });
    lamp.shadow.normalBias = 0.02;
    this.far.add(lamp, this.comet);
    this.comet.add(cometMesh(touch));
    this.comet.rotation.y = -2.7;
    this.site = marker("#ffd166", false);
    this.site.position.copy(SITE).multiplyScalar(nucleus(SITE) + 0.05);
    this.comet.add(this.site);
    this.ahead = marker("#7fdca4", true);
    this.speck = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft(), depthTest: false, transparent: true }));
    this.speck.visible = false;
    const pts = Array.from({ length: 96 }, (_, i) => new THREE.Vector3(Math.cos((i / 96) * 6.2832), Math.sin((i / 96) * 6.2832), 0).multiplyScalar(RING));
    this.ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
    this.ring.renderOrder = 6;
    this.far.add(this.ahead, this.speck, this.ring, this.rosetta);
    // gas and dust stream from the neck on the sunny side
    for (let k = 0; k < 7; k++) {
      const j = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ map: jet(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0.1 }));
      const a = (k / 7) * 5 + 0.4;
      j.position.set(-0.05 + 0.25 * Math.sin(k * 2.1), 0.45 * Math.cos(a), 0.45 * Math.sin(a));
      j.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.25 * Math.sin(k * 3.3), Math.cos(a), Math.sin(a)).normalize());
      j.scale.set(0.9 + 0.25 * (k % 3), 3 + (k % 4) * 0.6, 1);
      this.jets.push(j);
      this.comet.add(j);
    }
    void loadModel("rosetta").then((m) => {
      const x = m.clone(), b = new THREE.Box3().setFromObject(x), size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
      const k = 1 / Math.max(size.x, size.y, size.z);
      x.scale.setScalar(k);
      x.position.copy(c).multiplyScalar(-k);
      this.rosetta.add(x);
    });

    // ---------- near view ----------
    this.ground = new Ground({ seed: 67, half: 72, relief: 3.4, craters: 10, maxCrater: 7, boulders: touch ? 1300 : 2000, boulderMax: 3, color: 0x57514b, tone: 0x6d655c, worldRadius: 900, rough: 1.7, clear: [[0, 0, 7], [15, 12, 4]] }, touch);
    this.near.add(this.ground.group, this.lander);
    this.light = daylight(this.near as unknown as THREE.Scene, this.sun, 30, 4.4);
    const rock = this.ground.material(1.1, 1.3);
    for (const [x, z, w, h, d, s] of [[-31, -21, 17, 33, 13, 3], [-13, -34, 15, 25, 12, 8], [8, -46, 19, 21, 13, 14], [-49, -4, 14, 23, 16, 21]]) {
      const c = new THREE.Mesh(boulderGeometry(s, 5), rock);
      c.scale.set(w, h, d);
      c.rotation.y = s;
      c.position.set(x, this.ground.height(x, z) + h * 0.2, z);
      c.castShadow = c.receiveShadow = true;
      this.cliffs.push(c);
      this.near.add(c);
    }
    this.print = new Footprint(this.ground, 1.7);
    this.near.add(this.print.mesh);
    const flag = new Footprint(this.ground, 5);
    flag.place(0, 0, true);
    (flag.mesh.material as THREE.LineBasicMaterial).color.set(0xffd166);
    this.near.add(flag.mesh);
    const n = 170, mesh = new THREE.InstancedMesh(boulderGeometry(5, 1), new THREE.MeshStandardMaterial({ color: 0x8a8178, roughness: 1 }), n);
    mesh.visible = mesh.frustumCulled = false;
    this.near.add(mesh);
    this.dust = { mesh, p: new Float32Array(n * 3), v: new Float32Array(n * 3), age: 0 };
    this.near.visible = false;
    this.scene.add(this.far, this.near);

    this.ui = new GameUi(host.root, "Посадка на комету", host.exit);
    this.ui.addStick("Прицел");
    this.aimControls();
    this.ui.say("Жёлтая метка — место посадки. Но падать 7 часов, и комета успеет повернуться. Целься в зелёную: там метка будет к прилёту.", 10);
  }

  // ---------- 1: the drop ----------
  private aimControls(): void {
    this.ui.clear();
    this.ui.gauge("off", "Мимо цели", "км");
    this.ui.gauge("dist", "До кометы", "км");
    this.main = this.ui.button("<b>Сброс</b><span>Отпустить зонд</span>", () => this.drop(), "Space", "main");
  }
  /** Where the site will be when the lander arrives, and whether it will face us. */
  private future(): THREE.Vector3 {
    return this.site.position.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.comet.rotation.y + TURN * FLIGHT);
  }
  private offset(): number {
    const f = this.future();
    return f.z < 0.15 ? 9 : Math.hypot(f.x - this.aim.x, f.y - this.aim.y);
  }
  private drop(): void {
    if (this.phase !== "aim") return;
    this.miss = this.offset();
    this.phase = "cruise";
    this.since = this.t;
    this.speck.visible = true;
    this.main!.disabled = true;
    this.host.thud(0.2);
    this.ui.say("Зонд пошёл! Двигателя у него нет, он просто падает со скоростью пешехода.", 4);
  }
  private farStep(dt: number): void {
    this.comet.rotation.y += TURN * dt;
    const tall = this.camera.aspect < 1, d = tall ? 10.4 : 7.4, half = Math.tan((this.camera.fov * Math.PI) / 360) * d;
    const drift = Math.sin(this.t * 0.13) * 0.06;
    this.camera.position.set(drift, tall ? -0.6 : 0, d);
    this.camera.rotation.set(0, 0, 0);
    if (this.phase === "aim") {
      this.aim.x = THREE.MathUtils.clamp(this.aim.x + this.ui.stick.x * dt * 1.5, -2.6, 2.6);
      this.aim.y = THREE.MathUtils.clamp(this.aim.y + this.ui.stick.y * dt * 1.5, -1.6, 1.6);
    }
    const f = this.future(), off = this.offset(), seen = f.z > 0.15;
    const real = this.site.getWorldPosition(new THREE.Vector3());
    this.site.material.opacity = real.z > 0.1 ? 1 : 0.18;
    this.ahead.position.copy(f).setZ(f.z + 0.1);
    this.ahead.material.opacity = seen ? 1 : 0;
    this.ahead.visible = this.phase === "aim";
    this.ring.position.set(this.aim.x, this.aim.y, 1.4);
    (this.ring.material as THREE.LineBasicMaterial).color.setHex((this.phase === "aim" ? off : this.miss) < RING ? 0x7fdca4 : 0xffffff);
    this.jets.forEach((j, k) => {
      const w = j.getWorldPosition(new THREE.Vector3()).setY(0).normalize();
      (j.material as THREE.MeshBasicMaterial).opacity = 0.5 * Math.max(0, 0.35 + w.x * -0.6 + w.z * 0.5) * (0.8 + 0.2 * Math.sin(this.t * 1.3 + k * 2));
    });
    const home = new THREE.Vector3(tall ? half * this.camera.aspect * 0.33 : half * this.camera.aspect * 0.46, half * 0.42, d - 3.4);
    this.rosetta.position.copy(home).multiplyScalar(tall ? 0.8 : 0.9);
    this.rosetta.position.z = d - 3.4;
    this.rosetta.scale.setScalar(tall ? 1.2 : 1.7);
    this.rosetta.rotation.set(0.35, 0.5 + Math.sin(this.t * 0.2) * 0.1, 0.12);
    const u = this.phase === "cruise" ? (this.t - this.since) / FLIGHT : 0;
    this.ui.set("off", this.phase === "aim" ? (seen ? off.toFixed(1).replace(".", ",") : "—") : this.miss > 5 ? "—" : this.miss.toFixed(1).replace(".", ","), off < RING ? "good" : "");
    this.ui.set("dist", Math.max(0, 20 * (1 - u)).toFixed(0));
    if (this.phase !== "cruise") return;
    const end = new THREE.Vector3(this.aim.x, this.aim.y, 1.1);
    this.speck.position.lerpVectors(this.rosetta.position, end, Math.min(1, u));
    this.speck.scale.setScalar(0.2 - 0.1 * u);
    if (u < 1) return;
    if (this.miss < RING) this.arrive();
    else {
      this.phase = "aim";
      this.speck.visible = false;
      this.main!.disabled = false;
      this.ui.say("Мимо! Хорошо, что это репетиция. Жми «Сброс», когда зелёная метка войдёт в кольцо.", 7, "bad");
    }
  }

  // ---------- 2: the ground ----------
  private arrive(): void {
    this.phase = "fall";
    this.far.visible = false;
    this.near.visible = true;
    this.cut = true;
    const a = this.rnd() * 6.283, r = 4 + 26 * (this.miss / RING);
    this.pos.set(Math.cos(a) * r, 46, Math.sin(a) * r * 0.7 + 4);
    this.vel.set(0, -PACE, 0);
    this.ui.clear();
    this.ui.gauge("alt", "До грунта", "м");
    this.ui.gauge("speed", "Скорость", "м/с");
    this.ui.gauge("gas", "Газ", "%");
    this.main = this.ui.button("", () => this.fire(), "Space", "main");
    this.label();
    this.ui.el.querySelector(".g-stick span")!.textContent = "Газом вбок";
    this.ui.say("Жёлтый круг — цель. Гарпуны бей у самого грунта, когда кнопка загорится: иначе зонд отскочит!", 9);
  }
  private label(): void {
    this.main!.innerHTML = `<b>Гарпун</b><span>${this.shots ? `Осталось: ${this.shots}` : "Больше нет"}</span>`;
  }
  private alt(): number { return this.pos.y - this.ground.height(this.pos.x, this.pos.z); }
  private rocky(): boolean { return this.ground.check(this.pos.x, this.pos.z, 1.5, 32, 0.45) === "rocks"; }

  private fire(): void {
    if (this.phase !== "fall" || !this.shots) return;
    this.shots--;
    this.host.thud(0.4);
    this.label();
    const h = this.alt();
    if (h > REACH) {
      this.ui.say(this.shots ? "Рано! Трос не достал до грунта. Остался один гарпун." : "Рано! Гарпунов больше нет, придётся прыгать, пока скорость не погаснет.", 5, "bad");
      return;
    }
    if (this.rocky()) { this.ui.say("Гарпун звякнул о камень и отлетел. Нужен ровный грунт.", 5, "bad"); return; }
    for (const s of [-0.12, 0.12]) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(s, 0.4, 0), new THREE.Vector3(s * 5, -h - 0.4, 0.2)]), new THREE.LineBasicMaterial({ color: 0xffffff }));
      this.lines.push(l);
      this.lander.add(l);
    }
    if (!this.touches) this.touches = 1;
    this.kick(1.6);
    this.rest("Гарпун в грунте! Лебёдка подтягивает зонд.");
  }

  private kick(v: number): void {
    const d = this.dust, n = d.v.length / 3, y = this.ground.height(this.pos.x, this.pos.z);
    for (let k = 0; k < n; k++) {
      const a = this.rnd() * 6.283, r = 0.4 + this.rnd() * 1.3, o = this.rnd() * v;
      d.p.set([this.pos.x + Math.cos(a) * r, y + 0.03, this.pos.z + Math.sin(a) * r], k * 3);
      d.v.set([Math.cos(a) * o, 0.2 + this.rnd() * v * 0.8, Math.sin(a) * o], k * 3);
    }
    d.age = 0;
    d.mesh.visible = true;
  }

  private rest(text: string): void {
    this.phase = "rest";
    this.since = this.t;
    this.vel.set(0, 0, 0);
    this.main!.disabled = true;
    this.ui.say(text, 4, "good");
  }

  private nearStep(dt: number): void {
    let h = this.alt();
    if (this.phase === "fall") {
      const { x, y } = this.ui.stick, push = Math.hypot(x, y);
      if (push > 0.05 && this.gas > 0) {
        this.vel.x += x * dt * 1.5;
        this.vel.z -= y * dt * 1.5;
        this.gas = Math.max(0, this.gas - push * dt * 7);
        this.host.rumble(0.12);
      } else this.host.rumble(0);
      const side = Math.hypot(this.vel.x, this.vel.z);
      if (side > 2.6) { this.vel.x *= 2.6 / side; this.vel.z *= 2.6 / side; }
      if (this.touches) this.vel.y -= PULL * dt; // before the first touch it falls evenly
      this.pos.addScaledVector(this.vel, dt);
      const lim = 50, d = Math.hypot(this.pos.x, this.pos.z);
      if (d > lim) { this.pos.x *= lim / d; this.pos.z *= lim / d; this.vel.x *= -0.4; this.vel.z *= -0.4; }
      for (const c of this.cliffs) { // slide off the cliffs
        const dx = (this.pos.x - c.position.x) / c.scale.x, dz = (this.pos.z - c.position.z) / c.scale.z, q = Math.hypot(dx, dz);
        if (q < 1.05 && this.pos.y < c.position.y + c.scale.y * 0.9) {
          const k = 1.05 / Math.max(0.05, q);
          this.pos.x = c.position.x + dx * k * c.scale.x;
          this.pos.z = c.position.z + dz * k * c.scale.z;
          this.vel.x *= -0.3; this.vel.z *= -0.3;
        }
      }
      h = this.alt();
      if (h <= 0 && this.vel.y < 0) {
        const v = -this.vel.y;
        this.touches++;
        this.pos.y -= h;
        h = 0;
        this.host.thud(Math.min(0.5, v * 0.16));
        this.kick(0.4 + v * 0.35);
        if (v < 0.42) this.rest("Скорость погасла. Зонд лежит.");
        else {
          const n = this.ground.normal(this.pos.x, this.pos.z, 1.5), a = this.rnd() * 6.283;
          this.vel.set(this.vel.x * 0.5 + n.x * v * 0.9 + Math.cos(a) * 0.35, v * 0.42, this.vel.z * 0.5 + n.z * v * 0.9 + Math.sin(a) * 0.35 - 0.3);
          this.spin.set((this.rnd() - 0.5) * 0.5, (this.rnd() - 0.5) * 0.9, (this.rnd() - 0.5) * 0.5);
          this.ui.say(this.touches === 1 ? "Отскочил! Притяжение тут слабее земного в сто тысяч раз. Веди газом к ровному месту на солнце." : "Снова прыжок, уже пониже.", 6, "bad");
        }
      }
    }
    const L = this.lander;
    if (this.phase === "fall") {
      L.rotation.x += (this.spin.x - L.rotation.x * (this.touches ? 0.5 : 0)) * dt;
      L.rotation.y += (this.spin.y + 0.1) * dt;
      L.rotation.z += (this.spin.z - L.rotation.z * (this.touches ? 0.5 : 0)) * dt;
      if (h < 3 && this.vel.y < 0) { L.rotation.x *= 1 - dt * 1.4; L.rotation.z *= 1 - dt * 1.4; }
    } else { // settle onto the slope
      const n = this.ground.normal(this.pos.x, this.pos.z, 1.3), k = 1 - Math.exp(-dt * 3);
      this.pos.y += (this.ground.height(this.pos.x, this.pos.z) - this.pos.y) * k;
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), L.rotation.y));
      if (this.t - this.since < 2.5) L.quaternion.slerp(q, k);
      this.host.rumble(0);
      if (this.phase === "rest" && this.t - this.since > 3.2) this.finish();
    }
    L.position.copy(this.pos);
    this.light(new THREE.Vector3(this.pos.x, this.pos.y - h, this.pos.z), 34);
    this.print.mesh.visible = this.phase === "fall";
    if (this.phase === "fall") this.print.place(this.pos.x, this.pos.z, !this.ground.check(this.pos.x, this.pos.z, 1.5, 32, 0.45));

    const d = this.dust;
    if (d.mesh.visible) {
      d.age += dt;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
      for (let k = 0; k < d.v.length / 3; k++) {
        for (let c = 0; c < 3; c++) d.p[k * 3 + c] += d.v[k * 3 + c] * dt;
        d.mesh.setMatrixAt(k, m.compose(p.fromArray(d.p, k * 3), q, s.setScalar(0.012 + 0.05 * ((k * 0.618) % 1) ** 3)));
      }
      d.mesh.instanceMatrix.needsUpdate = true;
      if (d.age > 16) d.mesh.visible = false;
    }

    const ready = this.phase === "fall" && h < REACH && this.shots > 0;
    this.main!.classList.toggle("hot", ready);
    this.main!.disabled = this.phase !== "fall" || !this.shots;
    this.ui.set("alt", Math.max(0, h).toFixed(h < 9.95 ? 1 : 0).replace(".", ","), ready ? "good" : "");
    this.ui.set("speed", (this.vel.length() / PACE).toFixed(2).replace(".", ","));
    this.ui.set("gas", String(Math.round(this.gas)), this.gas < 20 ? "warn" : "");

    const over = this.phase === "over", tall = Math.max(0, h) + 6, back = (over ? 7 : 5) + tall * 0.8;
    const w = over ? (this.t - this.since) * 0.05 : 0;
    const wish = new THREE.Vector3(this.pos.x + back * (0.35 + Math.sin(w) * 0.6), this.pos.y + 1.2 + tall * 0.4, this.pos.z + back * Math.cos(w));
    wish.y = Math.max(wish.y, this.ground.height(wish.x, wish.z) + 1.3);
    const aim = new THREE.Vector3(this.pos.x, this.pos.y + 0.8 - h * 0.4 - (over && this.camera.aspect < 1 ? 3.4 : over ? 1.4 : 0), this.pos.z);
    const jump = this.cut;
    this.cut = false;
    this.camera.position.lerp(wish, jump ? 1 : 1 - Math.exp(-dt * 2.6));
    this.look.lerp(aim, jump ? 1 : 1 - Math.exp(-dt * 4));
    this.camera.lookAt(this.look);
  }

  /** Is the Sun visible from here, or does a cliff block it? */
  private lit(): boolean {
    this.scene.updateMatrixWorld();
    const ray = new THREE.Raycaster(new THREE.Vector3(this.pos.x, this.pos.y + 1.2, this.pos.z), this.sun);
    return !ray.intersectObjects(this.cliffs, false).length;
  }

  private finish(): void {
    this.phase = "over";
    this.since = this.t;
    const lit = this.lit(), far = Math.round(Math.hypot(this.pos.x, this.pos.z)), held = this.lines.length > 0;
    this.onDone(this.touches, lit);
    const title = held && this.touches === 1 ? "Сел с первого раза!" : held ? "Поймал!" : "Улёгся сам";
    this.ui.finish(`<h2>${title}</h2><div class="tiles"><div class="tile"><span>Касаний</span><b>${this.touches}</b></div><div class="tile"><span>До цели</span><b>${far} м</b></div><div class="tile"><span>Солнце</span><b>${lit ? "есть" : "закрыто"}</b></div></div>
      <p>${lit ? "Солнце светит на панели, батареи заряжаются. Можно сверлить лёд и нюхать газы кометы." : "Скала закрыла Солнце, и батареи хватит всего на два-три дня. Настоящий «Филы» попал в такую же беду."}</p>
      <p class="secondary small">12 ноября 2014 года у «Филы» гарпуны не выстрелили вовсе. Он подскочил примерно на километр, летел почти два часа и сел в тени скалы. Всё равно успел 57 часов поработать и нашёл на комете органические вещества. На комете стокилограммовый зонд весит как лист бумаги.</p>`,
      [["Ещё раз", this.again], ["Выйти", this.host.exit]]);
  }

  step(dt: number): void {
    this.t += dt;
    this.ui.poll();
    if (this.phase === "aim" || this.phase === "cruise") this.farStep(dt);
    else this.nearStep(dt);
  }

  dispose(): void {
    this.host.rumble(0);
    this.ui.dispose();
    this.ground.dispose();
    this.far.traverse((o) => { if (o instanceof THREE.Mesh && !this.rosetta.getObjectById(o.id)) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    for (const c of this.cliffs) c.geometry.dispose();
  }
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function marker(color: string, cross: boolean): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvas(128, 128, (g) => {
    g.strokeStyle = g.fillStyle = color;
    g.lineWidth = 9;
    if (cross) { g.beginPath(); g.moveTo(64, 14); g.lineTo(64, 114); g.moveTo(14, 64); g.lineTo(114, 64); g.stroke(); }
    else { g.beginPath(); g.arc(64, 64, 40, 0, 7); g.stroke(); g.beginPath(); g.arc(64, 64, 12, 0, 7); g.fill(); }
  }), depthTest: false, transparent: true }));
  s.scale.setScalar(0.34);
  s.renderOrder = 5;
  return s;
}
const soft = () => canvas(64, 64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "#fff"); r.addColorStop(0.25, "rgba(255,240,210,.9)"); r.addColorStop(1, "rgba(255,230,190,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
});
const jet = () => canvas(64, 256, (g) => {
  const im = g.createImageData(64, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 64; x++) {
    const u = 1 - y / 255, w = 0.12 + 0.88 * u, q = Math.abs(x / 31.5 - 1) / w;
    im.data.set([200, 216, 255, 255 * Math.max(0, 1 - q * q) ** 2 * (1 - u) ** 1.5 * Math.min(1, u * 14)], (y * 64 + x) * 4);
  }
  g.putImageData(im, 0, 0);
});
