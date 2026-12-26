// Mission "The flight of Voyager": launch in 1977 and steer from planet to planet by choosing how
// close to pass each one, so that its gravity throws the probe on. The map is drawn in AU with
// enlarged planets; each encounter is a small scene of its own, in planet radii.
import * as THREE from "three";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { loadModel } from "./modelViewer";
import { AU_KM, dateFromJd } from "./orbit";
import { PLANETS } from "./planets";
import { Game, GameHost, GameUi } from "./stage";
import { coast, Craft, Flyby, flyby, KMS, launch, LAUNCH_JD, Leg, Stop, STOPS, where } from "./tour";

const START = [0.02, 27, 9.5, 8.5]; // aims the player starts from: launch angle, then planet radii
const REACH = [0.75, 32, 13, 12]; // and how far they may go
const FINE = [0.12, 5, 1.6, 1.6]; // full stick, per second
const SHOWN = ["earth", "jupiter", "saturn", "uranus", "neptune"];

const FOUND: Record<string, { title: string; text: string; moon: string; moonName: string }> = {
  jupiter: { title: "Снимок с Юпитера", moon: "moons/io.jpg", moonName: "Ио", text: "«Вояджеры» увидели на спутнике Ио действующие вулканы: первые извержения, найденные не на Земле. А у самого Юпитера нашлись тонкие тёмные кольца." },
  saturn: { title: "Снимок с Сатурна", moon: "moons/enceladus.jpg", moonName: "Энцелад", text: "Кольца оказались не сплошными: в них тысячи узких колечек, а между ними ходят маленькие спутники-«пастухи» и не дают кольцам расползтись." },
  uranus: { title: "Снимок с Урана", moon: "moons/miranda.jpg", moonName: "Миранда", text: "«Вояджер-2» остаётся единственным аппаратом, который побывал у Урана. Он нашёл 10 новых спутников и утёсы высотой около 20 км на маленькой Миранде." },
  neptune: { title: "Снимок с Нептуна", moon: "moons/triton.jpg", moonName: "Тритон", text: "На Нептуне дуют самые быстрые ветры Солнечной системы, больше 2000 км/ч. На ледяном Тритоне, где −235 °C, бьют гейзеры азота." },
};

type Phase = "aim" | "fly" | "missed" | "meet" | "card";

export class VoyagerTour implements Game {
  readonly camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 1e-4, 1e6);
  private map = new THREE.Scene();
  private close = new THREE.Scene();
  private ui: GameUi;
  private inset: HTMLElement;
  private tags = new Map<string, HTMLElement>();
  private planets = new Map<string, THREE.Mesh>();
  private phase: Phase = "aim";
  private step_ = 0; // 0: leaving the Earth, 1-3: at Jupiter, Saturn, Uranus
  private aim = START[0];
  private at: Craft | null = null; // arrival at the planet where we choose the aim
  private leg: Leg;
  private bend: Flyby | null = null;
  private dirty = false;
  private jd = LAUNCH_JD;
  private t = 0;
  private clock = 0;
  private ahead = line(0x7fdca4, 3);
  private trail = line(0x9fc3ff, 2.4);
  private past: number[] = [];
  private ring: THREE.Mesh;
  private probe: THREE.Sprite;
  private focus = new THREE.Vector3();
  private span = 3;
  private speed = 0;
  private gains: string[] = [];
  private shot = false;
  private planet = new THREE.Group(); // in the close scene
  private craft = new THREE.Group();
  private sun = new THREE.DirectionalLight(0xfff4e2, 3.2);
  private pass = { rp: 5, e: 2, max: 1 };
  private flash = document.createElement("div");
  private yaw = 0;

  get scene(): THREE.Scene { return this.phase === "meet" || (this.phase === "card" && this.shot) ? this.close : this.map; }

  constructor(private host: GameHost, private onResult: (planets: number, years: number) => void, private restart: () => void) {
    const load = new THREE.TextureLoader(), base = `${import.meta.env.BASE_URL}textures/`;
    const sky = load.load(`${base}milkyway.jpg`);
    sky.mapping = THREE.EquirectangularReflectionMapping;
    sky.colorSpace = THREE.SRGBColorSpace;
    for (const s of [this.map, this.close]) { s.background = sky; s.backgroundIntensity = 0.6; s.backgroundRotation.set(0.6, 0.4, 0); }

    // ---- the map
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDisc([[0, "rgba(255,250,235,1)"], [0.08, "rgba(255,240,200,1)"], [0.16, "rgba(255,190,90,0.45)"], [0.45, "rgba(255,150,50,0.1)"], [1, "rgba(255,140,40,0)"]]), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    glow.name = "sun";
    this.map.add(glow, new THREE.PointLight(0xfff2dd, 3.4, 0, 0), new THREE.AmbientLight(0x8fa8d8, 0.22));
    for (const id of SHOWN) {
      const p = PLANETS.find((x) => x.id === id)!;
      const orbit: number[] = [], year = 365.25 * p.el[0] ** 1.5;
      for (let k = 0; k <= 200; k++) { const [x, y] = where(id, LAUNCH_JD + (k / 200) * year); orbit.push(x, 0, -y); }
      const o = line(p.color, 1.3, 0.38);
      set(o, orbit);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), surface(id, load, base));
      if (id === "saturn") { const r = rings(); r.rotation.x = 0.45; ball.add(r); }
      this.planets.set(id, ball);
      this.map.add(o, ball);
      this.tag(id, p.name);
    }
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 10, 72).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7fdca4, transparent: true, opacity: 0.9, depthTest: false }));
    this.probe = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDisc([[0, "rgba(255,255,255,1)"], [0.2, "rgba(215,232,255,1)"], [0.36, "rgba(130,180,255,0.4)"], [1, "rgba(90,150,255,0)"]]), depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.map.add(this.ahead, this.trail, this.ring, this.probe);
    this.tag("probe", "Вояджер-2");
    this.tag("then", "Тут будет планета");

    // ---- the encounters
    this.close.environment = host.env;
    this.close.environmentIntensity = 0.35;
    this.close.add(this.planet, this.craft, this.sun, new THREE.AmbientLight(0x6f86b5, 0.12));
    void loadModel("voyager").then((m) => {
      const v = m.clone(), b = new THREE.Box3().setFromObject(v), k = 0.03 / b.getSize(new THREE.Vector3()).length();
      v.scale.setScalar(k);
      v.position.copy(b.getCenter(new THREE.Vector3())).multiplyScalar(-k);
      this.craft.add(v);
    });

    this.ui = new GameUi(host.root, "Полёт «Вояджера»", host.exit);
    this.ui.addStick("Наводка");
    this.inset = document.createElement("div");
    this.inset.className = "g-map";
    this.ui.el.querySelector(".g-left")!.appendChild(this.inset);
    this.flash.className = "g-flash";
    this.ui.el.prepend(this.flash);
    for (const e of this.tags.values()) this.ui.el.prepend(e);
    this.leg = coast(launch(this.aim), STOPS[0]);
    this.startAim(0);
    this.span = this.wantSpan();
    this.focus.copy(this.wantFocus());
  }

  private tag(id: string, text: string): void {
    const e = document.createElement("div");
    e.className = "g-tag";
    e.textContent = text;
    this.tags.set(id, e);
  }
  private get goal(): Stop { return STOPS[this.step_]; }

  /** Choose the aim at the place where the probe is now. */
  private startAim(k: number): void {
    this.step_ = k;
    this.phase = "aim";
    this.shot = false;
    this.flash.style.opacity = "0";
    this.t = 0;
    this.aim = START[k];
    this.jd = this.at?.jd ?? LAUNCH_JD;
    this.dirty = true;
    this.ui.reopen();
    this.ui.clear();
    this.ui.showStick(true);
    this.inset.hidden = false;
    this.ui.gauge("miss", `Мимо цели`, "млн км");
    this.ui.gauge("speed", "Скорость", "км/с");
    this.ui.gauge("when", "Прилёт", "");
    this.ui.button("<b>➤</b><span>Лететь</span>", () => this.go(), "Space", "main");
    this.inset.innerHTML = k === 0
      ? `<svg viewBox="-50 -50 100 100"><circle r="46"/><circle r="7" class="goal"/><path d="M0 0V-46"/><path class="dot arrow" d="M0-10V-42M-6-34 0-42 6-34"/></svg><span>Куда запустить</span>`
      : `<svg viewBox="-50 -50 100 100"><path d="M-48 0H48M0-46V46"/><circle class="disc" r="${this.off(1).toFixed(1)}"/><g><path d="M0-7V7M-7 0H7" class="dot"/><circle r="4.5" class="dot"/></g></svg><span>Где пройти</span>`;
    this.ui.say(k === 0 ? "20 августа 1977 года. Поверни линию полёта так, чтобы она встретила Юпитер." : `${STOPS[k - 1].name} разгонит зонд. Выбери, на каком расстоянии пройти, чтобы линия попала ${this.goal.into}.`, 9);
  }

  /** Place on the little sight for an aim; the middle is stretched so that the planet shows. */
  private off(aim: number): number { return Math.sign(aim) * Math.sqrt(Math.abs(aim) / REACH[this.step_]) * 44; }

  private predict(): void {
    this.dirty = false;
    if (this.step_ === 0) this.leg = coast(launch(this.aim), this.goal);
    else {
      this.bend = flyby(this.at!, STOPS[this.step_ - 1], this.aim);
      this.leg = coast(this.bend.out, this.goal);
    }
    const p = this.leg.path, pts: number[] = [];
    const stride = Math.max(1, Math.floor(p.length / 3 / 260)) * 3;
    for (let k = 0; k < p.length; k += stride) pts.push(p[k], 0, -p[k + 1]);
    set(this.ahead, pts);
    const good = this.leg.miss < this.goal.tolerance && !this.bend?.hit;
    (this.ahead.material as LineMaterial).color.setHex(this.bend?.hit ? 0xff7a70 : good ? 0x7fdca4 : 0xffc061);
    (this.ring.material as THREE.MeshBasicMaterial).color.setHex(good ? 0x7fdca4 : 0xffc061);
    this.inset.dataset.state = this.bend?.hit ? "bad" : good ? "good" : "warn";
    const g = this.inset.querySelector("g"), arrow = this.inset.querySelector(".arrow");
    g?.setAttribute("transform", `translate(${this.off(this.aim).toFixed(2)} 0)`);
    arrow?.setAttribute("transform", `rotate(${(-this.aim * 57.3).toFixed(1)})`);
    this.ui.set("miss", this.leg.miss < 10 ? num(this.leg.miss, 1) : String(Math.round(this.leg.miss)), good ? "good" : this.leg.miss < this.goal.tolerance * 8 ? "warn" : "bad");
    const v = Math.hypot(...(this.bend?.out.v ?? launch(this.aim).v)) * KMS;
    this.ui.set("speed", num(v, 1));
    this.ui.set("when", month(this.leg.arrival.jd));
  }

  private go(): void {
    if (this.phase !== "aim") return;
    if (this.bend?.hit) { this.ui.say("Так зонд врежется в планету! Отодвинь прицел от диска.", 3, "bad"); return; }
    this.phase = "fly";
    this.t = 0;
    this.prepare();
    if (this.bend) this.gains.push(`${STOPS[this.step_ - 1].name} +${num(this.bend.after - this.bend.before, 0)}`);
    this.host.thud(this.step_ === 0 ? 0.7 : 0.25);
    this.ui.clear();
    this.ui.showStick(false);
    this.inset.hidden = true;
    this.ui.gauge("when", "Дата", "");
    this.ui.gauge("speed", "Скорость", "км/с");
    this.ui.gauge("far", `До цели`, "млн км");
    this.ui.say(this.step_ === 0 ? "Старт! Ракета «Титан-3E» уносит «Вояджер-2» от Земли." : `${STOPS[this.step_ - 1].name} согнул путь и прибавил скорости: топливо на это не нужно.`, 5, "good");
  }

  step(dt: number): void {
    this.t += dt;
    this.clock += dt;
    this.ui.poll();
    if (this.scene === this.close) return this.meet(dt);
    if (this.phase === "aim") {
      const x = this.ui.stick.x;
      if (Math.abs(x) > 0.02) {
        const k = this.step_, sign = k === 0 ? -1 : 1;
        this.aim = THREE.MathUtils.clamp(this.aim + sign * Math.sign(x) * Math.abs(x) ** 2.2 * FINE[k] * dt, -REACH[k], REACH[k]);
        this.dirty = true;
      }
      if (this.dirty) this.predict();
    } else if (this.phase === "fly" || this.phase === "missed") this.fly();
    if (this.scene === this.close) return;
    this.draw(dt);
  }

  private pos = new THREE.Vector3();
  private seek = 0;
  private fly(): void {
    const p = this.leg.path, from = p[2], reach = this.phase === "missed" ? p[p.length - 1] : this.leg.arrival.jd;
    const dur = 6.5 + this.step_ * 1.2, u = Math.min(1, this.t / dur), hit = this.leg.miss < this.goal.tolerance;
    const jd = this.phase === "missed" ? Math.min(reach, this.leg.arrival.jd + this.t * 160) : from + (this.leg.arrival.jd - from) * (u * u * (3 - 2 * u) * 0.5 + u * 0.5);
    this.jd = jd;
    if (this.seek > p.length - 6 || p[this.seek + 2] > jd) this.seek = 0;
    while (this.seek < p.length - 6 && p[this.seek + 5] < jd) this.seek += 3;
    const k = this.seek, f = Math.min(1, Math.max(0, (jd - p[k + 2]) / (p[k + 5] - p[k + 2])));
    this.pos.set(p[k] + (p[k + 3] - p[k]) * f, 0, -(p[k + 1] + (p[k + 4] - p[k + 1]) * f));
    this.speed = (Math.hypot(p[k + 3] - p[k], p[k + 4] - p[k + 1]) / (p[k + 5] - p[k + 2])) * KMS;
    const goal = where(this.goal.id, jd), far = (Math.hypot(goal[0] - this.pos.x, goal[1] + this.pos.z) * AU_KM) / 1e6;
    this.ui.set("when", month(jd));
    this.ui.set("speed", num(this.speed, 1));
    this.ui.set("far", String(Math.round(far)));
    this.trailTo(k);
    this.host.rumble(this.step_ === 0 && this.t < 3 ? 0.8 * (1 - this.t / 3) : 0);
    if (this.phase === "fly" && u >= 1) {
      if (hit) this.arrive();
      else { this.phase = "missed"; this.t = 0; this.ui.say(`${this.goal.name} далеко: зонд пролетает мимо.`, 4, "bad"); }
    } else if (this.phase === "missed" && this.t > 4) {
      this.phase = "card";
      this.onResult(this.step_, 0);
      const last = this.step_ === 0 ? "Вернуться к запуску" : `Вернуться к планете ${STOPS[this.step_ - 1].name}`;
      this.ui.finish(`<h2>Мимо</h2><p>До планеты ${this.goal.name} осталось ${Math.round(this.leg.miss)} млн км. Повернуть назад нельзя: топлива на это нет. Добейся, чтобы линия стала зелёной.</p><p class="secondary small">Такое расположение планет, чтобы облететь все четыре гиганта за один полёт, бывает раз в 175 лет. Его успели использовать в 1977 году.</p>`,
        [[last, () => { if (this.bend) this.gains.pop(); this.past.length = this.pastAt; this.startAim(this.step_); }], ["С начала", this.restart], ["Выйти", this.host.exit]]);
    }
  }
  private pastAt = 0;
  private trailTo(k: number): void {
    const p = this.leg.path, pts = this.past.slice();
    const stride = Math.max(1, Math.floor(k / 3 / 200)) * 3;
    for (let i = 0; i < k; i += stride) pts.push(p[i], 0, -p[i + 1]);
    pts.push(this.pos.x, 0, this.pos.z);
    set(this.trail, pts);
  }

  private wantFocus(): THREE.Vector3 {
    const [x, y] = this.leg.target, a = this.phase === "aim" ? new THREE.Vector3(this.leg.path[0], 0, -this.leg.path[1]) : this.pos;
    return new THREE.Vector3((x + a.x) / 2, 0, (-y + a.z) / 2).multiplyScalar(this.step_ === 0 ? 0.6 : 0.86);
  }
  private wantSpan(): number {
    const r = Math.hypot(...this.leg.target);
    return Math.max(3.4, r * (this.step_ === 0 ? 1.75 : 1.5)) * (this.camera.aspect < 1 ? 1.45 : 1);
  }

  private draw(dt: number): void {
    const [tx, ty] = this.leg.target;
    if (this.phase === "aim") this.pos.set(this.leg.path[0], 0, -this.leg.path[1]);
    const k = 1 - Math.exp(-dt * 1.6);
    this.focus.lerp(this.wantFocus(), k);
    this.span += (this.wantSpan() - this.span) * k;
    const d = this.span * 1.05;
    this.camera.position.set(this.focus.x, d * 0.86, this.focus.z + d * 0.5);
    this.camera.lookAt(this.focus.x, 0, this.focus.z + (this.camera.aspect < 1 ? -0.04 : -0.09) * d);
    const size = d * 0.011;
    for (const [id, m] of this.planets) {
      const [x, y] = where(id, this.jd);
      m.position.set(x, 0, -y);
      m.scale.setScalar(size * (id === "earth" ? 0.75 : id === "jupiter" ? 1.7 : id === "saturn" ? 1.45 : 1.15));
      m.rotation.y = this.clock * 0.3;
    }
    this.map.getObjectByName("sun")!.scale.setScalar(d * 0.17);
    this.probe.position.copy(this.pos);
    this.probe.scale.setScalar(size * 3.6);
    const miss = this.phase !== "missed" && this.phase !== "card";
    this.ring.visible = miss;
    this.ring.position.set(tx, 0, -ty);
    this.ring.scale.setScalar(size * (2.6 + 0.25 * Math.sin(this.clock * 4)));
    this.ahead.visible = this.phase === "aim" || this.phase === "fly";
    const res = new THREE.Vector2(window.innerWidth, window.innerHeight);
    this.map.traverse((o) => { if (o instanceof Line2) (o.material as LineMaterial).resolution.copy(res); });
    this.place("probe", this.pos, 16, true);
    for (const [id, m] of this.planets) this.place(id, m.position, -30, !(this.step_ > 0 && id === "earth"));
    this.place("then", this.ring.position, 18, miss && this.phase === "aim");
  }
  private place(id: string, p: THREE.Vector3, dy: number, on: boolean): void {
    const e = this.tags.get(id)!, v = p.clone().project(this.camera);
    const show = on && Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
    e.style.opacity = show ? "1" : "0";
    if (show) e.style.transform = `translate(-50%, 0) translate(${(((v.x + 1) / 2) * window.innerWidth).toFixed(1)}px, ${(((1 - v.y) / 2) * window.innerHeight + dy).toFixed(1)}px)`;
  }

  // ---------- an encounter ----------
  private arrive(): void {
    this.at = this.leg.arrival;
    this.pastAt = 0;
    this.past = (this.trail.userData.pts as number[]).slice();
    this.pastAt = this.past.length;
    const s = this.goal;
    this.phase = "meet";
    this.shot = false;
    this.t = 0;
    this.yaw = 0;
    for (const e of this.tags.values()) e.style.opacity = "0";
    this.ui.clear();
    this.ui.gauge("alt", "До планеты", "тыс. км");
    this.ui.button("<b>◉</b><span>Снимок</span>", () => this.photo(), "Space", "main");
    this.ui.say(`${s.name}! ${month(this.at.jd)}. Сделай снимок, когда планета будет ближе всего.`, 6, "good");
  }

  /** Build the planet while the probe is still on its way, so that its map has time to load. */
  private prepare(): void {
    const s = this.goal, id = s.id, at = this.leg.arrival;
    const real: Record<string, number> = { jupiter: 6.8, saturn: 3.1, uranus: 3.4, neptune: 2.3 };
    const rp = real[id], v = Math.hypot(at.v[0], at.v[1]) * 0.8, e = 1 + (rp * s.radius * v * v) / s.mu;
    this.pass = { rp, e, max: Math.acos(-1 / e) * 0.72 };
    this.planet.clear();
    const load = new THREE.TextureLoader(), base = `${import.meta.env.BASE_URL}textures/`;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 80), surface(id, load, base, true));
    ball.scale.y = id === "saturn" ? 0.9 : id === "jupiter" ? 0.94 : 0.98;
    ball.name = "ball";
    const tilt = new THREE.Group().add(ball);
    tilt.rotation.set(id === "uranus" ? 1.45 : 0.42, 0, id === "uranus" ? 0.2 : 0.12);
    if (id === "saturn") tilt.add(rings());
    if (id === "uranus") { const r = new THREE.Mesh(new THREE.TorusGeometry(2, 0.004, 6, 160).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8b9094 })); tilt.add(r); }
    const air = new THREE.Mesh(new THREE.SphereGeometry(1.012, 96, 64), rim(id === "jupiter" ? 0xe8c9a0 : id === "saturn" ? 0xf0dcab : id === "uranus" ? 0xa8f0f2 : 0x6f9bff));
    air.scale.copy(ball.scale);
    tilt.add(air);
    const map = load.load(base + FOUND[id].moon);
    map.colorSpace = THREE.SRGBColorSpace;
    const moon = new THREE.Mesh(new THREE.SphereGeometry(id === "neptune" ? 0.13 : 0.11, 64, 40), new THREE.MeshStandardMaterial({ map, roughness: 1, envMapIntensity: 0 }));
    moon.position.set(-2.1, 0.75, 1.5).multiplyScalar(id === "jupiter" ? 1.35 : 1);
    this.planet.add(tilt, moon);
  }

  private meet(dt: number): void {
    const dur = 13, u = this.phase === "card" ? this.t : Math.min(1, this.t / dur);
    if (this.phase === "meet" || this.shotU < 1) {
      const w = this.phase === "card" ? Math.min(1, this.shotU + dt * 0.012) : u;
      this.shotU = w;
      const nu = (w * 2 - 1) * this.pass.max, r = (this.pass.rp * (1 + this.pass.e)) / (1 + this.pass.e * Math.cos(nu));
      // the probe sits at the origin; the planet goes by
      this.planet.position.set(-Math.cos(nu) * r, 0.25, -Math.sin(nu) * r);
      this.ui.el.querySelector(".g-gauge") && this.phase === "meet" && this.ui.set("alt", Math.round(((r - 1) * this.goal.radius * AU_KM) / 1000).toLocaleString("ru-RU"), Math.abs(w - 0.5) < 0.12 ? "good" : "");
      this.sun.position.copy(SUNLIGHT); // full face on the way in, a crescent on the way out
    }
    this.yaw += (this.ui.stick.x * 0.6 - this.yaw) * (1 - Math.exp(-dt * 2));
    const to = this.planet.position.clone().normalize(), side = new THREE.Vector3(0, 1, 0).cross(to).normalize();
    const back = this.camera.aspect < 1 ? 0.052 : 0.04;
    this.camera.position.copy(to).multiplyScalar(-back).addScaledVector(side, 0.014 * Math.sin(this.clock * 0.13) - 0.006).add(new THREE.Vector3(0, 0.011, 0)).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw * 0.6);
    const low = this.phase === "card" ? -0.012 : -0.002; // the card covers the lower half
    this.camera.lookAt(to.clone().multiplyScalar(0.05).add(new THREE.Vector3(0, low, 0)));
    // the dish always looks back at the Earth, that is towards the Sun
    this.craft.position.addScaledVector(side, 0);
    this.craft.position.copy(side).multiplyScalar(this.camera.aspect < 1 ? 0.004 : 0.011).add(new THREE.Vector3(0, this.phase === "card" ? 0.004 : -0.0045, 0));
    this.craft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.sun.position.clone().normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7 + this.clock * 0.02));
    const ball = this.planet.getObjectByName("ball");
    if (ball) ball.rotation.y += dt * 0.03;
    this.flash.style.opacity = String(Math.max(0, Number(this.flash.style.opacity || 0) - dt * 2.2));
    if (this.phase === "meet" && u >= 1) this.photo();
    this.host.rumble(0);
  }
  private shotU = 0;

  private photo(): void {
    if (this.phase !== "meet") return;
    const near = Math.abs(this.shotU - 0.5) < 0.15;
    this.shot = true;
    this.phase = "card";
    this.flash.style.opacity = "0.9";
    this.host.thud(0.12);
    this.ui.clear();
    const id = this.goal.id, f = FOUND[id], n = this.step_ + 1;
    const years = (this.at!.jd - LAUNCH_JD) / 365.25;
    this.onResult(n, n === 4 ? years : 0);
    window.setTimeout(() => {
      if (this.phase !== "card") return;
      if (n < 4) {
        this.ui.finish(`<h2>${f.title}</h2><p>${near ? "Отличный кадр!" : "Кадр есть, хотя планета была уже не ближе всего."} Рядом спутник ${f.moonName}. ${f.text}</p>`, [[`Дальше: ${STOPS[n].name}`, () => this.startAim(n)], ["Выйти", this.host.exit]]);
      } else {
        this.ui.finish(`<h2>Нептун! Маршрут пройден</h2><p>${f.text}</p><div class="tiles"><div class="tile"><span>В пути</span><b>${num(years, 1)} года</b></div><div class="tile"><span>У настоящего</span><b>12 лет</b></div></div><p>Планеты разгоняли зонд сами, км/с: ${this.gains.join(", ")}.</p><p class="secondary small">Без их притяжения лететь до Нептуна пришлось бы около 30 лет. В 2018 году «Вояджер-2» вышел в межзвёздное пространство. На борту золотая пластинка со звуками Земли и приветствиями на 55 языках. Маршрут в игре посчитан в одной плоскости, по настоящим положениям планет.</p>`,
          [["Ещё раз", this.restart], ["Выйти", this.host.exit]]);
      }
    }, 1100);
  }

  dispose(): void {
    this.phase = "aim";
    this.host.rumble(0);
    this.ui.dispose();
    for (const s of [this.map, this.close]) {
      s.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) { if (!this.craft.getObjectById(o.id)) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } } });
      (s.background as THREE.Texture)?.dispose();
    }
  }
}

const SUNLIGHT = new THREE.Vector3(0.62, 0.26, -0.74);
const num = (x: number, d: number) => x.toFixed(d).replace(".", ",");
const MONTHS = ["янв.", "фев.", "март", "апр.", "май", "июнь", "июль", "авг.", "сен.", "окт.", "ноя.", "дек."];
const month = (jd: number) => { const d = dateFromJd(jd); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };

function line(color: number, width: number, opacity = 1): Line2 {
  const l = new Line2(new LineGeometry(), new LineMaterial({ color, linewidth: width, transparent: true, opacity, depthTest: false, depthWrite: false }));
  l.frustumCulled = false;
  set(l, [0, 0, 0, 0, 0, 0]);
  return l;
}
function set(l: Line2, pts: number[]): void {
  if (pts.length < 6) return;
  l.geometry.dispose();
  l.geometry = new LineGeometry().setPositions(pts);
  l.userData.pts = pts;
}

function softDisc(stops: [number, string][]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!, r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [k, s] of stops) r.addColorStop(k, s);
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function surface(id: string, load: THREE.TextureLoader, base: string, sharp = false): THREE.MeshStandardMaterial {
  if (id === "uranus") return new THREE.MeshStandardMaterial({ map: hazyGlobe(), roughness: 0.9, envMapIntensity: 0 });
  const map = load.load(`${base}${id === "earth" ? "earth_day" : sharp ? `hd/${id}` : id}.jpg`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.95, envMapIntensity: 0 });
}
/** Uranus as Voyager saw it: pale cyan, barely brighter towards the pole. */
function hazyGlobe(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 8;
  c.height = 256;
  const g = c.getContext("2d")!, r = g.createLinearGradient(0, 0, 0, 256);
  for (const [k, s] of [[0, "#d3f3f0"], [0.25, "#b5e6e8"], [0.5, "#a2dce2"], [0.75, "#9ad6de"], [1, "#a9dfe4"]] as const) r.addColorStop(k, s);
  g.fillStyle = r;
  g.fillRect(0, 0, 8, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function rim(color: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uSun: { value: SUNLIGHT.clone().normalize() } },
    vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN, vV, vW;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vW = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor, uSun; varying vec3 vN, vV, vW;
void main() {
#include <logdepthbuf_fragment>
  float e = pow(1.0 - max(0.0, dot(normalize(vN), normalize(vV))), 3.0), lit = smoothstep(-0.25, 0.5, dot(normalize(vW), uSun));
  gl_FragColor = vec4(uColor * e * lit * 0.55, 1.0);
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

/** Saturn's rings in planet radii: C, B, the Cassini gap, A with its narrow gap. */
function rings(): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 1;
  const g = c.getContext("2d")!, img = g.createImageData(1024, 1);
  for (let k = 0; k < 1024; k++) {
    const r = 1.23 + (k / 1023) * (2.27 - 1.23);
    const fine = 0.5 + 0.5 * Math.sin(k * 0.61 + 3 * Math.sin(k * 0.083)) * Math.cos(k * 0.217);
    const [a, b] = r < 1.52 ? [0.16 + 0.12 * fine, 0.55] : r < 1.95 ? [0.82 + 0.16 * fine, 0.86 + 0.12 * fine] : r < 2.03 ? [0.06, 0.4] : r > 2.212 && r < 2.222 ? [0.03, 0.4] : [0.62 + 0.1 * fine, 0.74 + 0.06 * fine];
    img.data.set([236 * b, 214 * b, 178 * b, 255 * a], k * 4);
  }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.RingGeometry(1.23, 2.27, 200, 1), p = geo.attributes.position, uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let k = 0; k < p.count; k++) uv.setXY(k, (Math.hypot(p.getX(k), p.getY(k)) - 1.23) / 1.04, 0.5);
  return new THREE.Mesh(geo.rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
}
