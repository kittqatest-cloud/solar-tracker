// Mission "Asteroid sample": touch-and-go the way OSIRIS-REx did it. Hover over a rubble-pile
// asteroid, find a patch without boulders, touch it with the arm, fire a bottle of nitrogen and back
// off; three bottles in all. Then release the capsule at the right angle to the Earth's atmosphere.
import * as THREE from "three";
import { loadModel } from "./modelViewer";
import { mulberry32 } from "./noise";
import { boulderGeometry, daylight, Footprint, Game, GameHost, GameUi, Ground, GroundSpec } from "./stage";

const FAST = 10; // the clock runs ten times faster than in reality
const ARM = 3.35; // m below the body
const HEAD = 1.1; // clear radius the arm's head needs, m

export interface Rock { id: string; name: string; about: string; real: string; radius: number; ground: Partial<GroundSpec> }

export const ROCKS: Rock[] = [
  { id: "bennu", name: "Бенну", about: "Груда камней шириной 490 метров, чёрная как уголь. Летает рядом с Землёй.", real: "OSIRIS-REx привёз отсюда 121,6 г в 2023 году.", radius: 245,
    ground: { seed: 71, color: 0x3c3d42, boulders: 2600, clear: [[-14, -9, 2.6], [19, -27, 3], [-33, 24, 2.4]] } },
  { id: "ryugu", name: "Рюгу", about: "Почти километр в поперечнике, похож на волчок. Валуны на каждом шагу.", real: "Hayabusa2 привёз отсюда 5,4 г в 2020 году.", radius: 450,
    ground: { seed: 72, color: 0x45413f, boulders: 3200, clear: [[12, 13, 2.3], [-24, -18, 2.4], [31, -6, 2.2]] } },
  { id: "itokawa", name: "Итокава", about: "Каменный «арахис» длиной 535 метров. Есть ровное место из мелкого щебня.", real: "Первая Hayabusa привезла отсюда лишь пылинки в 2010 году.", radius: 170,
    ground: { seed: 73, color: 0x7d7060, boulders: 1700, clear: [[-6, -22, 7], [25, 14, 2.6]] } },
];

type Phase = "fly" | "touch" | "leave" | "decide" | "home";

export class AsteroidSample implements Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 1e6);
  private ui: GameUi;
  private ground: Ground;
  private ring: Footprint;
  private probe = new THREE.Group();
  private head: THREE.Mesh;
  private light: (at: THREE.Vector3, wide?: number) => void;
  private pos = new THREE.Vector3(0, 0, 0); // of the arm's head
  private vel = new THREE.Vector3();
  private want = 0; // commanded vertical speed, m per game second
  private phase: Phase = "fly";
  private t = 0;
  private since = 0;
  private gas = 3;
  private grams = 0;
  private last = 0;
  private fired = false;
  private main: HTMLButtonElement;
  private look = new THREE.Vector3();
  private debris: { mesh: THREE.InstancedMesh; p: Float32Array; v: Float32Array; s: Float32Array; age: number; n: number };
  private puff: THREE.Sprite;
  private stopNeedle = () => {};

  constructor(private host: GameHost, private rock: Rock, private onResult: (grams: number) => void, private again: () => void) {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const spec: GroundSpec = { seed: 1, half: 62, relief: 2.4, craters: 26, maxCrater: 9, boulders: 2600, boulderMax: 3.4, color: 0x555555, worldRadius: rock.radius, rough: 1.5, ...rock.ground };
    if (touch) spec.boulders = Math.round(spec.boulders * 0.7);
    this.ground = new Ground(spec, touch);
    this.scene.add(this.ground.group, this.probe);
    this.scene.environment = host.env;
    this.scene.environmentIntensity = 0.18;
    this.light = daylight(this.scene, new THREE.Vector3(0.72, 0.62, 0.32).normalize(), 24, 5);

    // the arm with the sampler head hangs under the body
    const metal = new THREE.MeshStandardMaterial({ color: 0xb9bec8, metalness: 0.7, roughness: 0.4 });
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, ARM, 12), metal);
    arm.position.y = ARM / 2 + 0.1;
    this.head = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.1, 28), new THREE.MeshStandardMaterial({ color: 0xd8dce4, metalness: 0.6, roughness: 0.35 }));
    this.head.position.y = 0.05;
    this.probe.add(arm, this.head);
    void loadModel("osirisrex").then((m) => {
      const x = m.clone();
      const b = new THREE.Box3().setFromObject(x), size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
      const k = 6.2 / Math.max(size.x, size.y, size.z);
      x.scale.setScalar(k);
      x.position.copy(c).multiplyScalar(-k);
      const g = new THREE.Group().add(x);
      if (size.z > size.x) g.rotation.y = Math.PI / 2; // solar panels to the sides
      g.position.y = ARM + (size.y * k) / 2;
      this.probe.add(g);
      this.probe.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
    });

    const n = 260;
    const mesh = new THREE.InstancedMesh(boulderGeometry(5, 1), new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.color).multiplyScalar(1.3), roughness: 1 }), n);
    mesh.visible = false;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.debris = { mesh, p: new Float32Array(n * 3), v: new Float32Array(n * 3), s: new Float32Array(n), age: 0, n };
    const cv = document.createElement("canvas"), cx = cv.getContext("2d")!;
    cv.width = cv.height = 128;
    const gr = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(214,224,240,1)");
    gr.addColorStop(0.35, "rgba(200,212,232,.45)");
    gr.addColorStop(1, "rgba(190,204,228,0)");
    cx.fillStyle = gr;
    cx.fillRect(0, 0, 128, 128);
    this.puff = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, opacity: 0, depthWrite: false }));
    this.scene.add(this.puff);

    this.pos.set(0, this.ground.height(0, 4) + 20, 4);
    this.ring = new Footprint(this.ground, HEAD);
    this.scene.add(this.ring.mesh);

    this.ui = new GameUi(host.root, "Грунт с астероида", host.exit);
    this.ui.gauge("alt", "До грунта", "м");
    this.ui.gauge("speed", "Сближение", "см/с");
    this.ui.gauge("gas", "Баллоны");
    this.ui.gauge("grams", "Собрано", "г");
    this.ui.addStick("Полёт");
    this.ui.button("<b>▲</b><span>Вверх</span>", () => this.up(), "KeyR");
    this.main = this.ui.button("", () => this.press(), "Space", "main");
    this.ui.say(`${rock.name}: ищи место, где кольцо зелёное. Время ускорено в ${FAST} раз.`, 7);
    this.look.copy(this.pos);
    this.label();
  }

  private label(): void {
    const [a, b] = this.phase === "touch" ? ["Газ!", "Азот поднимет грунт"] : this.want < 0 ? ["Стой", "Висеть на месте"] : ["Вниз", "10 см/с"];
    this.main.innerHTML = `<b>${a}</b><span>${b}</span>`;
    this.main.disabled = this.phase !== "fly" && (this.phase !== "touch" || this.fired);
  }
  private up(): void {
    if (this.phase === "fly") { this.want = this.want > 0 ? 0 : 1.6; this.label(); }
  }
  private press(): void {
    if (this.phase === "fly") { this.want = this.want < 0 ? 0 : -1; this.label(); }
    else if (this.phase === "touch" && !this.fired) this.fire();
  }

  private fire(): void {
    this.fired = true;
    this.gas--;
    const { x, z } = this.pos;
    const clear = !this.ground.check(x, z, HEAD, 24, 0.34);
    const late = this.t - this.since; // seconds after contact
    const share = clear ? THREE.MathUtils.clamp(1.1 - late * 0.22, 0.45, 1) : 0.05;
    this.last = Math.round((62 + 78 * share * (0.85 + 0.15 * Math.sin(x * 9 + z * 5))) * share);
    this.grams += this.last;
    this.host.thud(0.35);
    // pebbles leave in straight lines: there is next to no gravity to bring them back
    const d = this.debris, rnd = mulberry32(Math.floor(this.t * 1000));
    for (let k = 0; k < d.n; k++) {
      const a = rnd() * 6.283, out = 0.5 + rnd() * 3.2, r = 0.15 + rnd() * 0.45;
      d.p.set([x + Math.cos(a) * r, this.pos.y + 0.05, z + Math.sin(a) * r], k * 3);
      d.v.set([Math.cos(a) * out, 0.35 + rnd() * rnd() * 3.4, Math.sin(a) * out], k * 3);
      d.s[k] = 0.012 + 0.07 * rnd() ** 3;
    }
    d.age = 0;
    d.mesh.visible = true;
    this.puff.position.copy(this.pos);
    this.puff.scale.setScalar(0.2);
    this.puff.material.opacity = 0.5;
    this.label();
  }

  step(dt: number): void {
    this.t += dt;
    this.ui.poll();
    const floor = this.ground.height(this.pos.x, this.pos.z), alt = this.pos.y - floor;
    if (this.phase === "fly" || this.phase === "leave") {
      const { x: sx, y: sy } = this.ui.stick;
      const top = this.phase === "fly" ? THREE.MathUtils.clamp(0.5 + alt * 0.28, 0.5, 5) : 0;
      const k = 1 - Math.exp(-dt * 1.7);
      this.vel.x += (sx * top - this.vel.x) * k;
      this.vel.z += (-sy * top - this.vel.z) * k;
      let vy = this.phase === "leave" ? 3.4 : this.want;
      if (vy > 0 && this.phase === "fly" && alt > 26) vy = 0;
      this.vel.y += (vy - this.vel.y) * (1 - Math.exp(-dt * 2.6));
      this.pos.addScaledVector(this.vel, dt);
      const lim = this.ground.spec.half * 0.72, d = Math.hypot(this.pos.x, this.pos.z);
      if (d > lim) { this.pos.x *= lim / d; this.pos.z *= lim / d; }
      this.host.rumble(this.phase === "leave" ? 0.35 : 0);
    }
    if (this.phase === "fly") {
      // the flight computer waves off when the body comes too close to a big boulder
      const hit = this.want <= 0 && this.ground.boulders.find((b) => b.r > 1.1 && Math.hypot(b.x - this.pos.x, b.z - this.pos.z) < b.r + 1.6 && this.pos.y + ARM < this.ground.height(b.x, b.z) + b.r * 1.1 + 1.4);
      if (hit) {
        this.want = 1.6;
        this.ui.say("Рядом большой валун! Автомат уводит вверх. Поищи место свободнее.", 5, "bad");
        this.label();
      } else if (alt < 0.02) {
        this.phase = "touch";
        this.since = this.t;
        this.fired = false;
        this.vel.set(0, 0, 0);
        this.host.thud(0.15);
        this.ui.say("Касание! Пускай газ!", 3, "good");
        this.label();
      }
    }
    if (this.phase === "touch") {
      // loose rubble gives way like a ball pit
      this.pos.y = floor - 0.32 * (1 - Math.exp(-(this.t - this.since) * 0.9));
      if (this.fired ? this.t - this.since > 1.4 && this.debris.age > 0.9 : this.t - this.since > 4) {
        if (!this.fired) this.ui.say("Газ не пущен: грунта нет, баллон цел. Заходи ещё раз.", 5);
        this.phase = "leave";
        this.want = 0;
        this.label();
      }
    }
    if (this.phase === "leave" && alt > 11) {
      if (this.fired) { this.phase = "decide"; this.decide(); }
      else { this.phase = "fly"; this.want = 0; this.label(); }
      this.host.rumble(0);
    }
    if (this.phase === "decide" || this.phase === "home") this.vel.multiplyScalar(Math.exp(-dt));

    // flying pebbles and gas
    const d = this.debris;
    if (d.mesh.visible) {
      d.age += dt;
      const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      for (let k = 0; k < d.n; k++) {
        for (let c = 0; c < 3; c++) d.p[k * 3 + c] += d.v[k * 3 + c] * dt;
        M.compose(new THREE.Vector3(d.p[k * 3], d.p[k * 3 + 1], d.p[k * 3 + 2]), q.setFromEuler(e.set(d.age * (1 + (k % 5)), k, d.age * (k % 3))), new THREE.Vector3().setScalar(d.s[k]));
        d.mesh.setMatrixAt(k, M);
      }
      d.mesh.instanceMatrix.needsUpdate = true;
      this.puff.scale.setScalar(0.6 + 9 * (1 - Math.exp(-d.age * 2.4)));
      this.puff.material.opacity = 0.42 * Math.exp(-d.age * 2.6);
      if (d.age > 14) d.mesh.visible = false;
    }

    this.probe.position.copy(this.pos);
    this.probe.rotation.set(this.vel.z * 0.03, 0, -this.vel.x * 0.03);
    this.light(new THREE.Vector3(this.pos.x, floor, this.pos.z), 24);
    const ok = !this.ground.check(this.pos.x, this.pos.z, HEAD, 24, 0.34);
    this.ring.mesh.visible = this.phase === "fly";
    if (this.phase === "fly") this.ring.place(this.pos.x, this.pos.z, ok);

    this.ui.set("alt", Math.max(0, alt).toFixed(alt < 9.95 ? 1 : 0).replace(".", ","));
    this.ui.set("speed", String(Math.max(0, Math.round((-this.vel.y / FAST) * 100))));
    this.ui.set("gas", String(this.gas), this.gas === 1 ? "warn" : this.gas ? "" : "bad");
    this.ui.set("grams", String(this.grams), this.grams >= 60 ? "good" : "");

    // camera: over the shoulder, closer at the touch
    // the probe and the ring under it both stay in the frame
    const tall = Math.max(0, alt) + 8, back = 5 + tall * 0.95;
    const wish = new THREE.Vector3(this.pos.x + back * 0.18, this.pos.y + 1.5 + tall * 0.34, this.pos.z + back);
    wish.y = Math.max(wish.y, this.ground.height(wish.x, wish.z) + 1.6);
    if (this.t < dt * 1.5) this.camera.position.copy(wish);
    this.camera.position.lerp(wish, 1 - Math.exp(-dt * 3));
    this.look.lerp(new THREE.Vector3(this.pos.x, this.pos.y + 3.4 - alt * 0.4, this.pos.z), this.t < dt * 1.5 ? 1 : 1 - Math.exp(-dt * 4));
    this.camera.lookAt(this.look);
  }

  private decide(): void {
    const poor = this.last < 20;
    const html = `<h2>${poor ? "Попался камень" : `Есть ${this.last} г!`}</h2><p>${poor ? `Голова упёрлась в булыжник, внутрь попало всего ${this.last} г. Нужна россыпь мелких камешков: там кольцо зелёное.` : "Камешки и пыль захвачены. OSIRIS-REx набрал столько, что крышку заклинило и грунт высыпался в космос."}</p>`;
    const home: [string, () => void] = ["Везти домой", () => this.home()];
    const more: [string, () => void] = [`Взять ещё (баллонов: ${this.gas})`, () => this.resume()];
    this.ui.finish(html, this.gas ? (poor ? [more, home] : [home, more]) : [home]);
  }
  private resume(): void {
    this.ui.reopen();
    this.phase = "fly";
    this.want = 0;
    this.label();
  }

  /** The last step: a needle swings over the entry angle; let the capsule go inside the green part. */
  private home(): void {
    this.phase = "home";
    const card = this.ui.finish(`<h2>Капсула домой</h2><p>Два года пути позади. Капсула войдёт в атмосферу на 12 км/с. Слишком полого — отскочит в космос, слишком круто — сгорит. Отпусти её, когда стрелка в зелёной зоне.</p>
      <div class="corridor"><i class="ok"></i><b></b></div><div class="corridor-names"><span>отскочит</span><span>долетит</span><span>сгорит</span></div>`,
      [["Отделить капсулу", () => this.release(at())]]);
    const needle = card.querySelector<HTMLElement>(".corridor b")!;
    const t0 = performance.now();
    const at = () => 0.5 + 0.48 * Math.sin((performance.now() - t0) / 620);
    let on = true;
    const tick = () => {
      if (!on) return;
      needle.style.left = `${at() * 100}%`;
      requestAnimationFrame(tick);
    };
    tick();
    this.stopNeedle = () => { on = false; };
  }

  private release(x: number): void {
    this.stopNeedle();
    const retry: [string, () => void] = ["Ещё попытка", () => this.home()];
    if (Math.abs(x - 0.5) > 0.12) {
      this.host.thud(0.3);
      this.ui.finish(`<h2>${x < 0.5 ? "Отскочила" : "Сгорела"}</h2><p>${x < 0.5 ? "Капсула чиркнула по атмосфере, как камешек по воде, и улетела обратно в космос." : "Угол слишком крутой: капсула нагрелась сильнее, чем выдержал её щит."} Хорошо, что это была репетиция на тренажёре.</p>`, [retry, ["Выйти", this.host.exit]]);
      return;
    }
    this.onResult(this.grams);
    this.ui.finish(`<h2>Образец дома!</h2><p>Парашют раскрылся, капсула села в пустыне. Ты привёз ${this.grams} г с астероида ${this.rock.name}.</p>
      <div class="bars">${[["Ты", this.grams], ["OSIRIS-REx", 121.6], ["Hayabusa2", 5.4]].map(([n, g]) => `<div><span>${n}</span><i style="width:${Math.max(1, (Number(g) / Math.max(121.6, this.grams)) * 62)}%"></i><b>${String(g).replace(".", ",")} г</b></div>`).join("")}</div>
      <p class="secondary small">${this.rock.real} В грунте Бенну и Рюгу нашли минералы с водой и органические молекулы, из которых могла начаться жизнь.</p>`,
      [["Другой астероид", this.host.exit], ["Ещё раз", this.again]]);
  }

  dispose(): void {
    this.stopNeedle();
    this.host.rumble(0);
    this.ui.dispose();
    this.ground.dispose();
  }
}
