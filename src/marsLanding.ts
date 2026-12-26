// Mission "Land on Mars": the seven minutes of Perseverance (18 February 2021) in about two. The
// player steers the glowing capsule, opens the parachute, drops the heat shield, lets go of the
// backshell, flies the rocket stage to a clear spot and lowers the rover on its tethers.
// A failed step can be tried again from its own beginning.
import * as THREE from "three";
import { CHUTE, Entry, entryStart, entryStep, MARS_G, MARS_R, marsAir, NEUTRAL, predict } from "./marsEntry";
import { at, bar, box, cyl, group, M, nozzle, tube } from "./modelKit";
import { loadModel } from "./modelViewer";
import { dustMaterial, flameMaterial } from "./moonLanding";
import { mulberry32 } from "./noise";
import { daylight, Footprint, Game, GameHost, GameUi, Ground } from "./stage";

type Phase = "entry" | "chute" | "powered" | "crane" | "leave" | "failed" | "over";
const FAST = 5; // the entry runs this many times faster than life
const FAST_CHUTE = 2.5;
const FOOT = 2.1; // half the rover's length and a little more, m
const HANG = 2.35; // from the rocket stage's centre down to the rover's wheels while it is still attached
const TETHER = 7.5;

export interface MarsResult { missKm: number; speed: number }

export class MarsLanding implements Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1e7);
  private ui: GameUi;
  private map: HTMLElement;
  private ground: Ground;
  private ring: Footprint;
  private planet: THREE.Mesh;
  private sky: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private light: (at: THREE.Vector3, wide?: number) => void;
  private stars: THREE.PointsMaterial;
  private hemi = new THREE.HemisphereLight(0xe0b48c, 0x8a5a3c, 0);
  private fog = new THREE.FogExp2(0xc79a70, 0);

  private craft = new THREE.Group(); // everything that is still together
  private shell = backshell();
  private shield = heatShield();
  private stage = rocketStage();
  private rover = new THREE.Group();
  private chute = parachute();
  private plasma = new THREE.Mesh(shockGeometry(), plasmaMaterial());
  private flames: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private tethers: THREE.Line;
  private dust = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), dustMaterial(new THREE.Color(0.5, 0.3, 0.18)));
  private loose: { o: THREE.Object3D; v: THREE.Vector3; spin: THREE.Vector3; drag: number }[] = [];

  private phase: Phase = "entry";
  private t = 0; // since the phase began
  private clock = 0;
  private entry: Entry = entryStart();
  private goal = predict(entryStart());
  private guess = this.goal;
  private guessAt = 0;
  private gust = 1;
  private bank = new THREE.Vector2(NEUTRAL, 0);
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private tilt = new THREE.Vector2();
  private open = 0; // parachute, 0..1
  private shielded = true;
  private fuel = 105;
  private thrust = 0;
  private lowered = 0; // tether paid out, m
  private roverY = 0;
  private touchAt = 0;
  private missKm = 0;
  private speed = 0;
  private look = new THREE.Vector3();
  private shake = 0;
  private told = new Set<string>();
  private again: Phase = "entry";
  private cutBtn: HTMLButtonElement | null = null;

  constructor(private host: GameHost, private onResult: (r: MarsResult) => void, private restart: () => void) {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    this.ground = new Ground({
      seed: 2021, half: 820, relief: 9, craters: 70, maxCrater: 40, boulders: touch ? 1500 : 2600, boulderMax: 1.7, boulderNear: [[0, 0, 90], [-60, -120, 70]],
      clear: [[120, -150, 13], [-150, 60, 13], [40, 170, 12], [-70, -230, 14]], color: 0x9c6547, tone: 0x6b4a3b, mountains: 900, settle: true, worldRadius: MARS_R, rough: 0.8,
    }, touch);
    this.scene.environment = host.env;
    this.scene.environmentIntensity = 0.35;
    const sun = new THREE.Vector3(0.62, 0.5, 0.42).normalize();
    this.light = daylight(this.scene, sun, 30, 3.1);
    this.stars = (this.scene.children.find((o) => o instanceof THREE.Points) as THREE.Points).material as THREE.PointsMaterial;
    this.stars.fog = false;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(5e6, 48, 32), skyMaterial(sun));
    this.sky.frustumCulled = false;
    this.scene.fog = this.fog;

    const load = new THREE.TextureLoader(), base = import.meta.env.BASE_URL;
    const map = load.load(`${base}textures/hd/mars.jpg`, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; });
    map.anisotropy = 8;
    const relief = load.load(`${base}textures/hd/mars_n2k.webp`);
    this.planet = new THREE.Mesh(new THREE.SphereGeometry(MARS_R, 384, 192), planetMaterial(map, relief));
    this.planet.position.y = -MARS_R - 260; // just under the detailed ground
    this.ring = new Footprint(this.ground, FOOT + 0.5);
    this.tethers = new THREE.Line(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(18), 3)), new THREE.LineBasicMaterial({ color: 0xe8e2d4 }));
    this.tethers.frustumCulled = false;
    this.scene.add(this.sky, this.planet, this.ground.group, this.ring.mesh, this.craft, this.tethers, this.dust, this.hemi, this.rover);
    this.dust.renderOrder = 4;

    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.55, 3.4, 20, 8, true), flameMaterial());
      f.position.set(sx * 1.72, -2.0, sz * 1.42);
      f.rotation.set(-sz * 0.16, 0, sx * 0.16);
      this.flames.push(f);
      this.stage.add(f);
    }
    this.stage.position.y = 0.95;
    this.craft.add(this.shell, this.shield, this.stage, this.chute, this.plasma);
    void loadModel("perseverance").then((m) => {
      const r = m.clone();
      r.rotation.y = Math.PI;
      this.rover.add(r);
      this.shadows(this.rover);
    });
    this.shadows(this.craft);

    this.ui = new GameUi(host.root, "Посадка на Марс", host.exit);
    this.ui.addStick("Полёт");
    this.map = document.createElement("div");
    this.map.className = "g-map";
    this.map.innerHTML = `<svg viewBox="-50 -50 100 100"><circle r="46"/><circle r="24"/><circle r="8" class="goal"/><path d="M-46 0H46M0-46V46"/><g><path d="M0-7V7M-7 0H7" class="dot"/><circle r="4.5" class="dot"/></g></svg><span>Куда прилетим</span>`;
    this.ui.el.querySelector(".g-left")!.appendChild(this.map);
    this.begin("entry");
  }

  private shadows(o: THREE.Object3D): void {
    o.traverse((x) => { if (x instanceof THREE.Mesh && !(x.material instanceof THREE.ShaderMaterial)) x.castShadow = x.receiveShadow = true; });
  }

  /** Set the stage for a phase; also used to try a failed one again. */
  private begin(p: Phase): void {
    this.phase = p;
    this.t = 0;
    this.told.clear();
    this.ui.reopen();
    this.ui.clear();
    this.ui.showStick(p === "entry" || p === "powered");
    this.map.hidden = p !== "entry";
    this.ring.mesh.visible = p === "powered";
    this.planet.visible = p !== "crane" && p !== "leave";
    this.ground.group.visible = p !== "entry";
    (this.planet.material as THREE.MeshStandardMaterial).color.setRGB(...(p === "entry" ? [1, 1, 1] : [1.75, 1.5, 1.2]) as [number, number, number]); // the same dust as the ground above it
    if (p === "entry") {
      this.again = "entry";
      this.clearLoose();
      this.rebuild();
      this.entry = entryStart();
      this.guess = this.goal;
      this.bank.set(NEUTRAL, 0);
      this.ui.gauge("alt", "Высота", "км");
      this.ui.gauge("speed", "Скорость", "км/ч");
      this.ui.gauge("g", "Перегрузка", "g");
      this.ui.gauge("miss", "Промах", "км");
      this.ui.button("<b>☂</b><span>Парашют</span>", () => this.openChute(), "Space", "main");
      this.ui.say("Капсула входит в атмосферу. Джойстиком наклоняй её и держи крестик в центре карты.", 8);
    } else if (p === "chute") {
      this.again = "chute";
      this.clearLoose();
      this.rebuild();
      this.shell.visible = this.shield.visible = this.chute.visible = true;
      this.open = 0;
      this.shielded = true;
      this.plasma.visible = false;
      // the whole way down is known in advance, so it can end above the landing field
      this.vel.set(0, -Math.sin(this.entry.dip) * CHUTE.best, -Math.cos(this.entry.dip) * CHUTE.best);
      const h = Math.max(this.entry.h, 9500), p0 = new THREE.Vector3(0, h, 0), v0 = this.vel.clone();
      while (p0.y > 2200) this.hang(p0, v0, 0.05, 1);
      this.pos.set(-p0.x, h, -p0.z + 40);
      this.ui.gauge("alt", "Высота", "км");
      this.ui.gauge("speed", "Скорость", "км/ч");
      this.ui.button("<b>◒</b><span>Сбросить щит</span>", () => this.dropShield(), "KeyF");
      this.ui.button("<b>▼</b><span>Отцепиться</span>", () => this.letGo(), "Space", "main");
      this.ui.say("Парашют раскрыт! Скорость падает.", 5, "good");
      this.look.copy(this.pos);
    } else if (p === "powered") {
      this.again = "powered";
      this.fuel = 105;
      this.tilt.set(0, 0);
      this.lowered = 0;
      this.shield.visible = this.shell.visible = this.chute.visible = this.plasma.visible = false;
      this.stage.visible = true;
      this.ui.gauge("alt", "Высота", "м");
      this.ui.gauge("down", "Снижение", "м/с");
      this.ui.gauge("side", "Вбок", "м/с");
      this.ui.gauge("fuel", "Топливо", "с");
      this.ui.button("<b>⛓</b><span>Небесный кран</span>", () => this.lower(), "Space", "main");
      this.ui.say("Восемь двигателей работают! Ищи место без камней: кольцо станет зелёным.", 7);
    } else if (p === "crane") {
      this.ui.gauge("alt", "До грунта", "м");
      this.ui.gauge("down", "Снижение", "м/с");
      this.cutBtn = this.ui.button("<b>✂</b><span>Отрезать тросы</span>", () => this.cut(), "Space", "main");
      this.cutBtn.disabled = true;
      this.ui.say("Небесный кран: марсоход спускается на трёх тросах.", 5, "good");
    }
  }

  private rebuild(): void {
    for (const o of [this.shell, this.shield, this.chute]) {
      this.craft.add(o);
      o.position.set(0, 0, 0);
      o.quaternion.identity();
    }
    this.craft.add(this.stage);
    this.stage.position.set(0, 0.95, 0);
    this.stage.quaternion.identity();
    this.chute.visible = false;
    this.shell.visible = this.shield.visible = this.stage.visible = this.plasma.visible = true;
    this.lowered = 0;
  }
  private clearLoose(): void {
    for (const l of this.loose) l.o.removeFromParent();
    this.loose = [];
  }
  /** Let a part fall away on its own. */
  private release(o: THREE.Object3D, v: THREE.Vector3, spin: THREE.Vector3, drag: number): void {
    this.scene.attach(o);
    this.loose.push({ o, v, spin, drag });
  }
  private once(id: string, text: string, state: "" | "bad" | "good" = "", s = 5): void {
    if (!this.told.has(id)) { this.told.add(id); this.ui.say(text, s, state); }
  }
  private fail(title: string, why: string, fact: string): void {
    this.phase = "failed";
    this.t = 0;
    this.host.rumble(0);
    window.setTimeout(() => {
      if (this.phase !== "failed") return;
      this.phase = "over";
      this.ui.finish(`<h2>${title}</h2><p>${why}</p><p class="secondary small">${fact}</p>`, [["Повторить этот шаг", () => this.begin(this.again)], ["С начала", this.restart], ["Выйти", this.host.exit]]);
    }, 2600);
  }

  // ---------- what the buttons do ----------
  private openChute(): void {
    if (this.phase !== "entry") return;
    const v = this.entry.v;
    if (v > 900) { this.ui.say("Ещё рано: воздух вокруг раскалён, парашют сгорит.", 3, "bad"); return; }
    this.missKm = Math.hypot(this.entry.along + (this.guess.along - this.entry.along) - this.goal.along, this.guess.side - this.goal.side) / 1000;
    if (v > CHUTE.tears) {
      this.chute.visible = true;
      this.open = 0.4;
      this.host.thud(0.9);
      this.ui.say("Парашют разорвало!", 3, "bad");
      this.fail("Слишком рано", `Скорость была ${kmh(v)} км/ч, и ткань не выдержала рывка. Открывай парашют, когда скорость станет меньше 1800 км/ч.`, "Настоящий парашют Perseverance шириной 21,5 м раскрылся за полсекунды и выдержал рывок силой 30 тонн.");
      return;
    }
    this.host.thud(0.7);
    this.shake = 1;
    this.begin("chute");
  }
  private dropShield(): void {
    if (this.phase !== "chute" || !this.shielded) return;
    if (this.vel.length() > 200) { this.ui.say("Рано: скорость ещё почти звуковая, щит прижат воздухом.", 3, "bad"); return; }
    this.shielded = false;
    this.release(this.shield, this.vel.clone().add(new THREE.Vector3(0, -6, 0)), new THREE.Vector3(0.5, 0.1, 0.3), 0.35);
    this.host.thud(0.35);
    this.ui.say("Щит сброшен. Радар видит землю!", 4, "good");
  }
  private letGo(): void {
    if (this.phase !== "chute") return;
    const alt = this.pos.y - this.ground.height(this.pos.x, this.pos.z);
    if (this.shielded) { this.ui.say("Сначала сбрось щит: он закрывает радар и двигатели.", 3, "bad"); return; }
    if (alt > 3200) { this.ui.say("Высоко: топлива не хватит. Подожди до 2–3 км.", 3, "bad"); return; }
    this.release(this.shell, this.vel.clone().add(new THREE.Vector3(3, 22, 0)), new THREE.Vector3(0.05, 0, 0.1), 0.8);
    this.release(this.chute, this.vel.clone().add(new THREE.Vector3(3, 22, 0)), new THREE.Vector3(0, 0, 0.02), 1);
    this.host.thud(0.4);
    this.start.copy(this.pos);
    this.startVel.copy(this.vel);
    this.begin("powered");
  }
  private start = new THREE.Vector3();
  private startVel = new THREE.Vector3();
  private lower(): void {
    if (this.phase !== "powered") return;
    const alt = this.wheels() - this.ground.height(this.pos.x, this.pos.z), side = Math.hypot(this.vel.x, this.vel.z);
    if (alt > 26) { this.ui.say("Высоко: кран работает с 20 метров.", 2.5, "bad"); return; }
    if (side > 1.2) { this.ui.say("Остановись над местом: отпусти джойстик.", 2.5, "bad"); return; }
    if (this.ground.check(this.pos.x, this.pos.z, FOOT, 17, 0.5)) { this.ui.say("Здесь камни или склон. Найди место, где кольцо зелёное.", 3, "bad"); return; }
    this.begin("crane");
  }
  private cut(): void {
    if (this.phase !== "crane" || !this.touchAt) return;
    this.phase = "leave";
    this.t = 0;
    this.host.thud(0.3);
    this.ui.clear();
    this.ui.say("Тросы отрезаны. Ступень улетает подальше от марсохода.", 4, "good");
  }
  private wheels(): number { return this.pos.y - HANG - this.lowered; }

  /** Under the parachute: drag along the path, gravity down. */
  private hang(p: THREE.Vector3, v: THREE.Vector3, dt: number, open: number): void {
    const fall = 78 * Math.exp((p.y - 2000) / 24_000), s = v.length();
    v.multiplyScalar(1 / (1 + (MARS_G * s * dt * open) / (fall * fall)));
    v.y -= MARS_G * dt;
    p.addScaledVector(v, dt);
  }

  step(dt: number): void {
    this.t += dt;
    this.clock += dt;
    this.ui.poll();
    if (this.phase === "entry" || (this.phase === "failed" && this.again === "entry")) this.flyEntry(dt);
    else if (this.phase === "chute" || (this.phase === "failed" && this.again === "chute")) this.flyChute(dt);
    else this.flyStage(dt);

    for (const l of this.loose) { // parts on their own: air slows the light ones
      const p = l.o.position, fall = 78 / Math.max(0.2, l.drag);
      l.v.y += (-MARS_G + MARS_G * Math.min(6, (l.v.length() / fall) ** 2) * Math.sign(-l.v.y)) * dt;
      const floor = this.ground.height(p.x, p.z);
      if (p.y > floor + 0.4) {
        p.addScaledVector(l.v, dt);
        l.o.rotateX(l.spin.x * dt).rotateZ(l.spin.z * dt);
      }
    }
    this.setAir();
  }

  private flyEntry(dt: number): void {
    const s = this.entry, stick = this.ui.stick;
    const live = this.phase === "entry";
    // where the lift points: the stick shifts it from the autopilot's neutral
    const up = THREE.MathUtils.clamp(NEUTRAL + stick.y * (stick.y > 0 ? 0.45 : 0.75), -0.3, 1), right = stick.x * 0.75;
    this.bank.lerp(new THREE.Vector2(up, right), 1 - Math.exp(-dt * 2.5));
    this.gust = 1 + 0.16 * Math.sin(this.clock * 0.37 + 1) + 0.1 * Math.sin(this.clock * 0.93);
    const wind = 0.16 * Math.sin(this.clock * 0.21 + 0.6);
    for (let k = 0; k < 4; k++) entryStep(s, (dt * FAST) / 4, this.bank.x, this.bank.y + wind, this.gust);
    if (this.clock > this.guessAt) { this.guessAt = this.clock + 0.2; this.guess = predict(s); }
    const long = (this.guess.along - this.goal.along) / 1000, side = (this.guess.side - this.goal.side) / 1000, miss = Math.hypot(long, side);
    const far = Math.min(46, 9 * Math.log2(1 + miss / 1.6)), k = miss > 0.01 ? far / miss : 0;
    this.map.querySelector("g")!.setAttribute("transform", `translate(${(side * k).toFixed(1)} ${(-long * k).toFixed(1)})`);
    this.map.dataset.state = miss < 4 ? "good" : miss < 15 ? "warn" : "bad";
    this.ui.set("alt", num(s.h / 1000, s.h < 20_000 ? 1 : 0));
    this.ui.set("speed", kmh(s.v), s.v < CHUTE.tears && s.v > CHUTE.late ? "good" : "");
    this.ui.set("g", num(s.g, 1), s.g > 8 ? "bad" : s.g > 5 ? "warn" : "");
    this.ui.set("miss", num(miss, miss < 10 ? 1 : 0), miss < 4 ? "good" : miss < 15 ? "warn" : "bad");

    const heat = Math.min(1, (Math.sqrt(marsAir(s.h)) * s.v ** 3) / 5.2e9);
    if (live) {
      if (heat > 0.25) this.once("hot", "Плазма! Щит раскалился до 1300 градусов. Связи с Землёй нет.", "", 5);
      if (s.g > 7) this.once("g", "Перегрузка почти в 9 раз сильнее земной тяжести.", "", 4);
      if (s.v < 1500) this.once("wait", "Готовь парашют: раскрой его, когда скорость станет зелёной.", "", 5);
      if (s.v < CHUTE.tears) this.once("now", "Пора! Жми «Парашют».", "good", 6);
      if (s.v < CHUTE.late || s.h < 3000) {
        this.fail("Парашют не раскрыли", "Капсула ушла слишком низко, и тормозить уже поздно. Жми «Парашют», когда скорость станет зелёной.", "Капсула Perseverance открыла парашют сама на высоте около 11 км.");
      }
    }
    const u = this.plasma.material as THREE.ShaderMaterial;
    u.uniforms.uHeat.value += (heat - u.uniforms.uHeat.value) * (1 - Math.exp(-dt * 3));
    u.uniforms.uTime.value = this.clock;
    this.plasma.visible = u.uniforms.uHeat.value > 0.01;
    this.shield.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.MeshStandardMaterial).emissive.setRGB(1.5 * heat ** 1.4, 0.4 * heat ** 2, 0.1 * heat ** 3); });
    this.host.rumble(Math.min(1, 0.12 + s.g / 11));
    this.shake = Math.max(this.shake * Math.exp(-dt * 3), s.g * 0.006);

    this.pos.set(0, s.h, 0);
    this.craft.position.copy(this.pos);
    // the planet turns beneath the capsule; Jezero comes up at the end
    const ahead = (this.goal.along - s.along) / MARS_R, q = this.planet.quaternion;
    q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -ahead).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), s.side / MARS_R)).multiply(JEZERO_UP);
    const dir = new THREE.Vector3(0, -Math.sin(s.dip), -Math.cos(s.dip));
    const roll = Math.atan2(this.bank.y, this.bank.x);
    const face = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    face.premultiply(new THREE.Quaternion().setFromAxisAngle(dir, roll));
    face.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.26));
    this.craft.quaternion.slerp(face, 1 - Math.exp(-dt * 5));
    this.plasma.quaternion.copy(this.craft.quaternion).invert().multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir));
    if (this.chute.visible) this.unfurl(dt, dir, true);
    this.rover.visible = false;
    this.tethers.visible = false;
    this.light(this.pos, 30);

    const a = 0.75 + 0.25 * Math.sin(this.clock * 0.09), tall = this.camera.aspect < 1 ? 1.25 : 1;
    const wish = this.pos.clone().add(new THREE.Vector3(Math.sin(a) * 15 * tall, 4.6 * tall, Math.cos(a) * 15 * tall));
    this.aim(wish, this.pos.clone().add(new THREE.Vector3(0, 1.6, -1)), dt, 4, true);
  }

  private flyChute(dt: number): void {
    const d = dt * FAST_CHUTE, live = this.phase === "chute";
    this.open = Math.min(1, this.open + dt * 1.6);
    for (let k = 0; k < 4; k++) this.hang(this.pos, this.vel, d / 4, this.open);
    const v = this.vel.length(), alt = this.pos.y - this.ground.height(this.pos.x, this.pos.z);
    this.ui.set("alt", num(alt / 1000, 1), !this.shielded && alt < 3200 ? "good" : "");
    this.ui.set("speed", kmh(v), v < 200 ? "good" : "");
    if (live) {
      if (v < 195 && this.shielded) this.once("shield", "Скорость упала: сбрось тепловой щит, чтобы радар увидел землю.", "", 6);
      if (alt < 3200 && !this.shielded) this.once("go", "Пора! Жми «Отцепиться»: дальше на двигателях.", "good", 6);
      if (alt < 3200 && this.shielded) this.once("sh2", "Щит! Сбрось щит скорее!", "bad", 5);
      if (alt < 700) this.fail("Поздно отцепились", "Под парашютом капсула падает со скоростью 280 км/ч: воздух на Марсе в сто раз реже земного. Отцепляйся на высоте 2–3 км.", "Perseverance отцепился от парашюта на высоте около 2 км и дальше тормозил двигателями.");
    }
    if (this.phase === "failed" && alt < 6) { this.vel.set(0, 0, 0); this.pos.y = this.ground.height(this.pos.x, this.pos.z) + 5; }
    const dir = this.vel.lengthSq() > 1 ? this.vel.clone().normalize() : new THREE.Vector3(0, -1, 0);
    const sway = new THREE.Euler(Math.sin(this.clock * 1.7) * 0.06, 0, Math.cos(this.clock * 1.3) * 0.07);
    this.craft.position.copy(this.pos);
    this.craft.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir).premultiply(new THREE.Quaternion().setFromEuler(sway));
    this.unfurl(dt, dir, false);
    this.placeRover(!this.shielded);
    this.host.rumble(0.16 + 0.5 * Math.max(0, (v - 100) / 320));
    this.shake *= Math.exp(-dt * 2.2);
    this.light(this.pos, 34);
    // first the whole canopy, then the underside, where the shield falls away
    const tall = this.camera.aspect < 1, side = new THREE.Vector3(1, 0, 0.35).normalize();
    const back = this.shielded ? (tall ? 150 : 104) : 34, mid = this.shielded ? 33 : 1;
    const wish = this.pos.clone().addScaledVector(dir, -mid).addScaledVector(side, back).add(new THREE.Vector3(0, this.shielded ? 6 : 13, 0));
    this.aim(wish, this.pos.clone().addScaledVector(dir, -mid), dt, this.t < dt * 2 ? 1e3 : 2.6, true);
  }

  private flyStage(dt: number): void {
    const groundY = this.ground.height(this.pos.x, this.pos.z), alt = this.wheels() - groundY;
    if (this.phase === "powered") {
      if (this.t < dt * 1.5) { // also after "try again"
        this.pos.copy(this.start);
        this.vel.copy(this.startVel);
        this.craft.quaternion.identity();
      }
      const { x: sx, y: sy } = this.ui.stick;
      const top = THREE.MathUtils.clamp(4 + alt * 0.05, 4, 34), max = 0.42;
      const fwd = THREE.MathUtils.clamp((sy * top + this.vel.z) * 0.1, -max, max), right = THREE.MathUtils.clamp((sx * top - this.vel.x) * 0.1, -max, max);
      const k = 1 - Math.exp(-dt * 2.8);
      this.tilt.x += (fwd - this.tilt.x) * k;
      this.tilt.y += (right - this.tilt.y) * k;
      // the computer brakes steadily and then hovers twenty metres up, waiting for the crane
      const want = alt > 20 ? Math.max(0.6, Math.sqrt(2 * 2.4 * (alt - 20))) : 0;
      const upY = Math.cos(this.tilt.x) * Math.cos(this.tilt.y);
      const need = this.t < 0.7 ? 0 : THREE.MathUtils.clamp((MARS_G + (-Math.min(want, 95) - this.vel.y) * 1.1) / upY, 0.6, 11);
      this.thrust += ((this.fuel > 0 ? need : 0) - this.thrust) * (1 - Math.exp(-dt * 6));
      this.fuel = Math.max(0, this.fuel - (dt * this.thrust) / (MARS_G * 1.25));
      const a = this.thrust;
      this.vel.x += (Math.sin(this.tilt.y) * a + 0.05 * Math.sin(this.clock * 0.7)) * dt;
      this.vel.z -= Math.sin(this.tilt.x) * a * dt;
      this.vel.y += (a * upY - MARS_G) * dt;
      this.pos.addScaledVector(this.vel, dt);
      const lim = this.ground.spec.half * 0.75;
      if (Math.abs(this.pos.x) > lim || Math.abs(this.pos.z) > lim) {
        this.pos.x = THREE.MathUtils.clamp(this.pos.x, -lim, lim);
        this.pos.z = THREE.MathUtils.clamp(this.pos.z, -lim, lim);
        this.vel.x *= 0.5;
        this.vel.z *= 0.5;
        this.once("edge", "Дальше не лети: там холмы.");
      }
      if (alt < 60) this.once("low", "Почти на месте. Встань над ровным местом и жми «Небесный кран».", "", 6);
      if (this.fuel < 25) this.once("25", "Осталось 25 секунд топлива!", "bad");
      if (this.fuel <= 0) this.once("0", "Топливо кончилось!", "bad");
      if (alt <= 0) {
        this.vel.set(0, 0, 0);
        this.host.thud(0.9);
        this.fail("Марсоход упал", this.fuel <= 0 ? "Топливо кончилось раньше, чем нашлось место. Решай быстрее: сверху зелёных площадок видно больше." : "Ступень коснулась грунта вместе с марсоходом.", "У настоящей ступени было 400 кг топлива, почти всё ушло за минуту.");
      }
      this.craft.quaternion.setFromEuler(new THREE.Euler(-this.tilt.x, 0, -this.tilt.y));
      this.ring.place(this.pos.x, this.pos.z, !this.ground.check(this.pos.x, this.pos.z, FOOT, 17, 0.5));
      const side = Math.hypot(this.vel.x, this.vel.z), down = -this.vel.y;
      this.ui.set("alt", String(Math.max(0, Math.round(alt))));
      this.ui.set("down", num(Math.abs(down) < 0.05 ? 0 : down, 1));
      this.ui.set("side", num(side, 1), alt < 40 ? (side < 1.2 ? "good" : "warn") : "");
      this.ui.set("fuel", String(Math.ceil(this.fuel)), this.fuel < 25 ? "bad" : this.fuel < 45 ? "warn" : "");
    } else if (this.phase === "crane") {
      if (!this.touchAt) {
        this.lowered = Math.min(TETHER, this.lowered + dt * 1.5);
        const go = -0.75 * Math.min(1, this.t / 2);
        this.vel.lerp(new THREE.Vector3(0, go, 0), 1 - Math.exp(-dt * 2));
        this.pos.addScaledVector(this.vel, dt);
        if (alt <= 0.02) {
          this.touchAt = this.clock;
          this.speed = -this.vel.y;
          this.roverY = groundY;
          this.host.thud(0.35);
          this.cutBtn!.disabled = false;
          this.ui.say("Касание! Колёса на Марсе. Отрезай тросы!", 6, "good");
        }
      } else {
        this.vel.set(0, -0.12, 0);
        this.pos.addScaledVector(this.vel, dt);
        if (this.clock - this.touchAt > 7) { this.once("self", "Компьютер отрезал тросы сам.", "", 3); this.cut(); }
      }
      this.thrust += (MARS_G * 0.95 - this.thrust) * (1 - Math.exp(-dt * 4));
      this.tilt.multiplyScalar(Math.exp(-dt * 2));
      this.craft.quaternion.setFromEuler(new THREE.Euler(-this.tilt.x, 0, -this.tilt.y));
      this.ui.set("alt", num(Math.max(0, alt), 1));
      this.ui.set("down", num(this.touchAt ? 0 : -this.vel.y, 2), "good");
    } else if (this.phase === "leave") {
      // straight up, then away at 45 degrees
      const lean = THREE.MathUtils.smoothstep(this.t, 0.8, 2.2) * 0.75;
      this.thrust += (10 - this.thrust) * (1 - Math.exp(-dt * 3));
      this.craft.quaternion.setFromEuler(new THREE.Euler(-lean, 0, 0.2 * lean));
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.craft.quaternion);
      this.vel.addScaledVector(up, this.thrust * dt);
      this.vel.y -= MARS_G * dt;
      this.pos.addScaledVector(this.vel, dt);
      if (this.t > 6.5) this.finish();
    } else {
      this.thrust *= Math.exp(-dt * 4);
      this.craft.visible = this.phase !== "over" || this.again === "powered";
    }
    this.craft.position.copy(this.pos);
    if (this.phase === "crane" || this.phase === "leave" || this.phase === "over") {
      this.rover.visible = true;
      this.rover.position.set(this.pos.x, this.pos.y - HANG - this.lowered, this.pos.z);
      if (this.touchAt) {
        if (this.phase === "crane") this.spot.set(this.pos.x, this.roverY, this.pos.z);
        this.rover.position.copy(this.spot);
        const n = this.ground.normal(this.spot.x, this.spot.z, 1.4);
        this.rover.quaternion.slerp(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n), 1 - Math.exp(-dt * 6));
      }
    } else this.placeRover(true);
    this.drawTethers();

    const power = Math.min(1, this.thrust / 9);
    for (const f of this.flames) { f.visible = power > 0.02; f.material.uniforms.uPower.value = power * 1.2; f.material.uniforms.uTime.value = this.clock; }
    const h = this.pos.y - 3.5 - groundY, blow = THREE.MathUtils.clamp(1 - h / 34, 0, 1) * Math.min(1, power * 2.4);
    this.dust.visible = blow > 0.01;
    this.dust.position.set(this.pos.x, groundY + 0.6, this.pos.z);
    this.dust.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.ground.normal(this.pos.x, this.pos.z, 4));
    this.dust.scale.setScalar(20 + 34 * blow);
    this.dust.material.uniforms.uPower.value = blow;
    this.dust.material.uniforms.uTime.value = this.clock;
    this.host.rumble(this.phase === "over" ? 0 : power > 0.03 ? 0.2 + power * 0.7 : 0);
    this.shake *= Math.exp(-dt * 3);

    if (this.phase === "powered" || this.phase === "failed") {
      this.light(new THREE.Vector3(this.pos.x, groundY, this.pos.z), 40 + Math.min(260, alt * 0.8));
      const back = 13 + Math.min(40, alt * 0.12), high = 7 + Math.min(34, alt * 0.13);
      const wish = new THREE.Vector3(this.pos.x, this.pos.y + high, this.pos.z + back);
      this.aim(wish, new THREE.Vector3(this.pos.x, this.pos.y - Math.min(30, 2 + alt * 0.2), this.pos.z - Math.min(16, alt * 0.12)), dt, 5, true);
    } else {
      const c = this.touchAt ? this.spot : this.rover.position, a = 0.7 + this.t * 0.05 + (this.phase === "over" ? 0.4 : 0), upright = this.camera.aspect < 1 ? 1.3 : 1, near = (this.phase === "crane" ? 20 : this.phase === "leave" ? 26 : 11) * upright;
      this.light(new THREE.Vector3(c.x, groundY, c.z), 26);
      const wish = new THREE.Vector3(c.x + Math.sin(a) * near, 0, c.z + Math.cos(a) * near);
      wish.y = Math.max(this.ground.height(wish.x, wish.z) + 1.8, c.y + (this.phase === "crane" ? 2.4 : 2.6));
      const to = new THREE.Vector3(c.x, c.y + (this.phase === "crane" ? 5.4 : this.phase === "leave" ? 7.5 : -1.6 * upright), c.z); // the closing card covers the lower half
      this.aim(wish, to, dt, 1.8);
    }
  }
  private spot = new THREE.Vector3();

  /** The rover tucked under the rocket stage. */
  private placeRover(show: boolean): void {
    this.rover.visible = show;
    this.rover.quaternion.copy(this.craft.quaternion);
    const off = this.phase === "chute" || this.again === "chute" ? 0.95 - HANG : -HANG;
    this.rover.position.copy(this.craft.position).add(new THREE.Vector3(0, off, 0).applyQuaternion(this.craft.quaternion));
    this.stage.position.y = this.phase === "chute" || this.again === "chute" || this.again === "entry" ? 0.95 : 0;
    this.tethers.visible = false;
  }
  private drawTethers(): void {
    this.tethers.visible = this.phase === "crane" && this.lowered > 0.1;
    if (!this.tethers.visible) return;
    const p = this.tethers.geometry.attributes.position as THREE.BufferAttribute, a = this.craft.position, b = this.rover.position;
    [[0.7, 0.8], [-0.7, 0.8], [0, -0.8]].forEach(([x, z], i) => { // out and back, so one line draws all three
      const top = [a.x + x * 0.4, a.y - 0.3, a.z + z * 0.4], low = [b.x + x, b.y + 1.05, b.z + z];
      p.setXYZ(i * 2, ...((i % 2 ? low : top) as [number, number, number]));
      p.setXYZ(i * 2 + 1, ...((i % 2 ? top : low) as [number, number, number]));
    });
    p.needsUpdate = true;
  }

  private unfurl(dt: number, dir: THREE.Vector3, torn: boolean): void {
    const c = this.chute, k = this.open * this.open * (3 - 2 * this.open);
    c.visible = this.open > 0;
    const breathe = 1 + 0.025 * Math.sin(this.clock * 7);
    c.scale.set((0.12 + 0.88 * k) * breathe, 0.6 + 0.4 * k, (0.12 + 0.88 * k) / breathe);
    // it trails straight behind the way the capsule flies
    c.quaternion.copy(this.craft.quaternion).invert().multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir));
    if (torn) { c.scale.x *= 0.5 + 0.2 * Math.sin(this.clock * 31); c.scale.z *= 0.5 + 0.2 * Math.cos(this.clock * 27); }
    void dt;
  }

  private aim(wish: THREE.Vector3, to: THREE.Vector3, dt: number, soft: number, ride = false): void {
    if (this.clock < dt * 1.5) { this.camera.position.copy(wish); this.look.copy(to); }
    if (ride) { // move along with the craft, smooth only the change of view
      const move = this.pos.clone().sub(this.last);
      if (move.length() < 1500) { this.camera.position.add(move); this.look.add(move); }
    }
    this.last.copy(this.pos);
    if (this.camera.position.distanceTo(wish) > 2500) { this.camera.position.copy(wish); this.look.copy(to); }
    const k = 1 - Math.exp(-dt * soft);
    this.camera.position.lerp(wish, k);
    this.look.lerp(to, 1 - Math.exp(-dt * Math.max(soft, 5)));
    this.camera.lookAt(this.look);
    if (this.shake > 0.002) {
      const s = this.shake * 0.05;
      this.camera.rotateX(Math.sin(this.clock * 71) * s).rotateY(Math.sin(this.clock * 83 + 2) * s);
    }
  }
  private last = new THREE.Vector3(0, 125_000, 0);

  /** Sky, haze and scattered light for the current height. */
  private setAir(): void {
    const h = Math.max(0, this.pos.y), thick = Math.exp(-h / 11_100);
    this.sky.position.copy(this.camera.position);
    this.sky.material.uniforms.uHeight.value = Math.max(1, this.camera.position.y);
    this.stars.opacity = 0.55 * (1 - Math.min(1, thick * 1.5));
    this.hemi.intensity = 0.12 + 0.75 * thick;
    this.fog.density = Math.exp(THREE.MathUtils.lerp(Math.log(1 / 14_000), Math.log(1 / 900_000), Math.min(1, h / 60_000) ** 0.7));
  }

  private finish(): void {
    this.phase = "over";
    this.onResult({ missKm: this.missKm, speed: this.speed });
    const good = this.missKm < 4 ? "Точно в цель: внутри древнего озера в кратере Езеро." : this.missKm < 15 ? "Марсоход цел, до цели можно доехать." : "Марсоход цел, но до цели ехать придётся долго.";
    this.ui.finish(`<h2>Марсоход на Марсе!</h2><p>${good}</p><div class="tiles"><div class="tile"><span>Промах</span><b>${num(this.missKm, 1)} км</b></div><div class="tile"><span>Касание</span><b>${num(this.speed, 2)} м/с</b></div><div class="tile"><span>Топливо</span><b>${Math.ceil(this.fuel)} с</b></div></div><p class="secondary small">18 февраля 2021 года всё это делал компьютер: радиосигнал с Марса шёл до Земли 11 минут, и к моменту, когда люди узнали о начале посадки, Perseverance уже стоял на Марсе. Для игры полёт ускорен.</p>`,
      [["Ещё раз", this.restart], ["Выйти", this.host.exit]]);
  }

  dispose(): void {
    this.phase = "over";
    this.host.rumble(0);
    this.ui.dispose();
    this.ground.dispose();
  }
}

const num = (x: number, d: number) => x.toFixed(d).replace(".", ",");
const kmh = (v: number) => (Math.round((v * 3.6) / 50) * 50).toLocaleString("ru-RU");

/** Turns the map so that Jezero (18.4° N, 77.5° E) is on top with north along +x. */
const JEZERO_UP = (() => {
  const lat = THREE.MathUtils.degToRad(18.4), lon = THREE.MathUtils.degToRad(77.5);
  const p = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
  const north = new THREE.Vector3(0, 1, 0).addScaledVector(p, -p.y).normalize();
  const m = new THREE.Matrix4().makeBasis(north.clone().negate(), p, new THREE.Vector3().crossVectors(north.clone().negate(), p));
  return new THREE.Quaternion().setFromRotationMatrix(m).invert();
})();

// ---------- the spacecraft, metres; the widest part of the capsule is at y = 0 ----------

function lathe(pts: [number, number][], m: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 72), m);
}

/** 70-degree sphere-cone of cork-coloured tiles. */
function heatShield(): THREE.Group {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!, rnd = mulberry32(3);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 24; i++) {
    const v = 150 + rnd() * 26, o = (j % 2) * 10;
    g.fillStyle = `rgb(${v},${v * 0.72},${v * 0.46})`;
    g.fillRect(i * 21.4 + o, j * 64, 21.4, 64);
    g.strokeStyle = "rgba(60,38,22,0.55)";
    g.strokeRect(i * 21.4 + o, j * 64, 21.4, 64);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const tiles = new THREE.MeshStandardMaterial({ map, roughness: 0.85, side: THREE.DoubleSide });
  const pts: [number, number][] = [];
  for (let k = 0; k <= 10; k++) { const a = (k / 10) * (Math.PI / 2) * 0.222; pts.push([1.13 * 1.9 * Math.sin(a), -0.86 + 1.13 * 1.9 * (1 - Math.cos(a))]); }
  pts.push([1.5, -0.42], [2.17, -0.17], [2.25, -0.08], [2.25, 0]);
  return group(lathe(pts, tiles), lathe([[2.24, 0], [2.1, -0.05], [0, -0.5]], new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 0.8, side: THREE.DoubleSide })));
}

function backshell(): THREE.Group {
  const skin = new THREE.MeshStandardMaterial({ color: 0xcfc4b0, roughness: 0.75, side: THREE.DoubleSide });
  const g = group(lathe([[2.25, 0], [2.24, 0.12], [1.62, 1.35], [1.2, 1.95], [0.85, 2.15]], skin), at(cyl(0.86, 0.32, M("white"), 48), 0, 2.28, 0), at(tube(0.6, 0.72, 0.3, M("grey"), 40), 0, 2.56, 0));
  for (let k = 0; k < 4; k++) { // the four pairs of small thrusters that turn the capsule
    const a = (k * Math.PI) / 2 + 0.5, n = nozzle(0.07, 0.14);
    n.position.set(Math.cos(a) * 1.72, 1.2, Math.sin(a) * 1.72);
    n.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(Math.cos(a), 0.45, Math.sin(a)).normalize());
    g.add(n);
  }
  const seam = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.035, 8, 96), M("metal"));
  seam.rotation.x = Math.PI / 2;
  return g.add(seam);
}

/** The descent stage: a frame with tanks and four pairs of engines on outriggers. */
function rocketStage(): THREE.Group {
  const g = group(box(2.1, 0.22, 1.5, M("white")), at(box(1.5, 0.3, 1.0, M("silver")), 0, 0.24, 0), at(cyl(0.34, 0.16, M("grey")), 0, -0.2, 0));
  for (const [x, z, r, m] of [[0, 0, 0.42, "metal"], [0.72, 0.1, 0.4, "amber"], [-0.72, 0.1, 0.4, "amber"], [0.36, -0.6, 0.23, "grey"], [-0.36, -0.6, 0.23, "grey"]] as const) g.add(at(new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), M(m)), x, 0.42, z));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    g.add(bar([sx * 0.9, 0.05, sz * 0.6], [sx * 1.72, 0.12, sz * 1.42], 0.06), bar([sx * 0.9, 0.4, sz * 0.4], [sx * 1.72, 0.2, sz * 1.42], 0.035));
    for (const o of [-0.17, 0.17]) {
      const n = nozzle(0.13, 0.32);
      n.position.set(sx * 1.72 + o * sz, -0.1, sz * 1.42 - o * sx);
      n.rotation.set(-sz * 0.16, 0, sx * 0.16);
      g.add(n);
    }
    g.add(at(box(0.5, 0.14, 0.3, M("grey")), sx * 1.72, 0.16, sz * 1.42));
  }
  for (const x of [-0.5, 0, 0.5]) g.add(at(cyl(0.17, 0.06, M("white"), 24), 1.25, -0.16 - Math.abs(x) * 0.1, x)); // landing radar
  g.add(bar([0, 0.3, -0.75], [0, 1.0, -0.9], 0.02));
  return g;
}

/** Disk-gap-band canopy 21.5 m wide on 65 m of lines, above the capsule. */
function parachute(): THREE.Group {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const x = c.getContext("2d")!, rnd = mulberry32(217), n = 80;
  for (let j = 0; j < 4; j++) for (let i = 0; i < n; i++) {
    x.fillStyle = rnd() < 0.45 ? "#d8492a" : "#f1ece2";
    x.fillRect((i * 1024) / n, j * 64, 1024 / n + 1, 65);
  }
  x.fillStyle = "rgba(0,0,0,0.12)";
  for (let i = 0; i < n; i++) x.fillRect((i * 1024) / n, 0, 1.4, 256);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const cloth = new THREE.MeshStandardMaterial({ map, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12 });
  const R = 8.4, top = 65, disk: [number, number][] = [];
  for (let k = 0; k <= 14; k++) { const a = (k / 14) * 1.25; disk.push([Math.max(0.75, R * Math.sin(a) * 1.05), top + R * 0.75 * Math.cos(a)]); }
  const g = group(lathe(disk, cloth), lathe([[R * 1.02, top + 1.35], [R * 1.03, top - 1.6]], cloth));
  const pts: number[] = [];
  for (let k = 0; k < 48; k++) {
    const a = (k / 48) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a);
    pts.push(cx * R * 1.03, top + 2.4, cz * R * 1.03, cx * R * 1.03, top - 1.6, cz * R * 1.03, cx * R * 1.03, top - 1.6, cz * R * 1.03, 0, 14, 0);
  }
  for (const [a, b] of [[0.5, 0], [-0.25, 0.43], [-0.25, -0.43]]) pts.push(0, 14, 0, a, 2.7, b);
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)), new THREE.LineBasicMaterial({ color: 0xd9d2c4, transparent: true, opacity: 0.55 })));
  return g;
}

// ---------- light and air ----------

/** Shock layer wrapped around the heat shield, trailing off behind the capsule (+y). */
function shockGeometry(): THREE.BufferGeometry {
  const p: [number, number][] = [[0.01, -1.3], [0.9, -1.2], [1.7, -0.9], [2.35, -0.4], [2.75, 0.3], [2.95, 1.4], [2.9, 3.4], [2.6, 6.5], [2.1, 11], [1.4, 17], [0.6, 25], [0.05, 34]];
  const curve = new THREE.SplineCurve(p.map(([r, y]) => new THREE.Vector2(r, y)));
  return new THREE.LatheGeometry(curve.getPoints(70), 64);
}

const HEAD_V = "#include <common>\n#include <logdepthbuf_pars_vertex>";
const HEAD_F = "#include <common>\n#include <logdepthbuf_pars_fragment>";
const NOISE = /* glsl */ `
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

function plasmaMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uHeat: { value: 0 }, uTime: { value: 0 } },
    vertexShader: `${HEAD_V}
varying vec3 vP; varying float vE;
void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vE = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `${HEAD_F}
uniform float uHeat, uTime; varying vec3 vP; varying float vE;${NOISE}
void main() {
#include <logdepthbuf_fragment>
  float back = max(0.0, vP.y), a = atan(vP.z, vP.x);
  vec3 q = vec3(cos(a) * 2.6, sin(a) * 2.6, back * 0.42 - uTime * 9.0);
  float streak = n3(q) * 0.6 + n3(q * vec3(3.1, 3.1, 1.3) + 5.0) * 0.4;
  float front = smoothstep(0.9, -1.1, vP.y);
  float rim = pow(1.0 - vE, 1.6);
  float glow = front * (0.35 + 0.9 * rim) + (1.0 - front) * exp(-back * 0.115) * (0.12 + 1.15 * smoothstep(0.35, 0.85, streak)) * (0.25 + 0.75 * vE);
  vec3 c = mix(vec3(1.0, 0.32, 0.1), vec3(1.0, 0.72, 0.52), smoothstep(0.3, 1.0, front + 0.35 * streak));
  c = mix(c, vec3(0.75, 0.45, 1.0), 0.28 * smoothstep(3.0, 14.0, back));
  gl_FragColor = vec4(c * glow * uHeat * 1.25, 1.0);
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

/** Butterscotch daylight sky near the ground, thinning to black with a dusty line on the horizon. */
function skyMaterial(sun: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uHeight: { value: 1 }, uSun: { value: sun } },
    vertexShader: `${HEAD_V}
varying vec3 vD;
void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `${HEAD_F}
uniform float uHeight; uniform vec3 uSun; varying vec3 vD;
void main() {
#include <logdepthbuf_fragment>
  vec3 d = normalize(vD);
  float dens = exp(-uHeight / 11100.0), dip = acos(${MARS_R.toFixed(1)} / (${MARS_R.toFixed(1)} + uHeight));
  float el = asin(clamp(d.y, -1.0, 1.0)) + dip; // above the true horizon
  float haze = exp(-max(0.0, el) / (0.012 + 0.32 * dens));
  float s = max(0.0, dot(d, uSun));
  vec3 zenith = vec3(0.34, 0.22, 0.14) * dens, low = mix(vec3(0.55, 0.36, 0.24), vec3(0.62, 0.41, 0.25), dens);
  vec3 c = mix(zenith, low, haze) + (vec3(0.35, 0.42, 0.55) * pow(s, 90.0) + vec3(0.25, 0.2, 0.15) * pow(s, 8.0)) * dens;
  c += vec3(1.0, 0.97, 0.92) * smoothstep(0.99995, 0.99998, s) * 6.0;
  gl_FragColor = vec4(c, clamp(max(haze, dens * 1.3) + smoothstep(0.99995, 0.99998, s), 0.0, 1.0));
  #include <colorspace_fragment>
}`,
    transparent: true, depthWrite: false, side: THREE.BackSide,
  });
}

/** The globe seen from the edge of space: the real map with invented detail between its pixels. */
function planetMaterial(map: THREE.Texture, normalMap: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(1.6, 1.6), roughness: 1, envMapIntensity: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vG;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvG = position / 1000.0;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vG;${NOISE}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
  { float d = n3(vG * 0.09) * 0.4 + n3(vG * 0.31) * 0.27 + n3(vG * 1.1) * 0.2 + n3(vG * 3.7) * 0.13; diffuseColor.rgb *= vec3(0.62) + 0.8 * vec3(d, d * 1.01, d * 1.02); }`);
  };
  return m;
}
