// Mission "Repair Hubble": a spacewalk on the end of the Shuttle's arm. Ride around the telescope to
// each marked place, undo the bolts with the power wrench, pull the old unit out and slide the new one
// in. The jobs are those of the five real servicing flights; every flight ends with a real picture
// taken by the telescope after it.
import * as THREE from "three";
import { createEarth, type Earth } from "./earth";
import { HUBBLE_MISSIONS } from "./missions";
import { loadModel } from "./modelViewer";
import { tex } from "./visuals";
import { daylight, Game, GameHost, GameUi } from "./stage";

const HEIGHT = 13.2; // m, tube and aft shroud
const REACH = 1.15; // from the wall to the astronaut
const EARTH_R = 637_100; // a tenth of the real size at a tenth of the distance looks the same
const CLOCK = 90; // a six-hour spacewalk in a few minutes

/** Where a job is and what it takes: angle (deg) and height (m from the middle), size of the unit. */
interface Job { a: number; y: number; w: number; h: number; bolts: number; color: number; kind: "swap" | "patch" | "fix" }
const J = (a: number, y: number, w: number, h: number, bolts: number, color: number, kind: Job["kind"] = "swap"): Job => ({ a, y, w, h, bolts, color, kind });

/** One entry per task line of HUBBLE_MISSIONS, in the same order. */
const JOBS: Record<string, Job[]> = {
  sm1: [J(62, -4.7, 0.9, 1.9, 3, 0xd9dde6), J(125, -4.0, 1.5, 0.8, 2, 0xe8e4da), J(200, -2.5, 0.7, 0.7, 3, 0xc9a552), J(290, -4.9, 0.8, 0.8, 2, 0x9fb0c8)],
  sm2: [J(60, -4.8, 0.9, 1.9, 3, 0xd6cba8), J(150, -4.8, 0.9, 1.9, 3, 0xcfd6e4), J(235, -3.9, 1.3, 0.8, 2, 0xb9c3d4), J(320, -2.4, 1.2, 0.8, 0, 0xe9c46a, "patch")],
  sm3a: [J(64, -4.9, 0.8, 0.8, 3, 0x9fb0c8), J(110, -2.4, 0.8, 0.8, 3, 0xc9d3e4), J(205, -3.9, 1.3, 0.8, 2, 0xb9c3d4), J(290, -2.4, 0.6, 0.6, 2, 0xd8b45a)],
  sm3b: [J(62, -4.8, 0.9, 1.9, 3, 0xdfe5f0), J(130, -2.5, 0.7, 0.7, 3, 0xc9a552), J(215, -4.8, 0.9, 1.6, 2, 0xcfd6e4), J(300, -2.4, 0.8, 0.8, 3, 0xb0bacb)],
  sm4: [J(60, -4.0, 1.5, 0.8, 2, 0xe8e4da), J(120, -4.8, 0.9, 1.9, 2, 0xd9dde6), J(180, -4.8, 0.9, 1.2, 4, 0xdfe5f0, "fix"), J(245, -4.8, 0.9, 1.2, 4, 0xcfd6e4, "fix"), J(320, -2.4, 0.9, 0.8, 2, 0x9fb0c8)],
};

const PHOTOS: Record<string, string> = {
  sm1: "Галактика M100: слева до ремонта, справа после. Те же звёзды, только в «очках».",
  sm2: "Новый спектрограф STIS посмотрел в ядро галактики M84. Излом цветной линии выдал газ, который мчится вокруг чёрной дыры на 400 км/с.",
  sm3a: "Туманность «Эскимос», один из первых снимков после ремонта. Её сбросила умирающая звезда, похожая на Солнце.",
  sm3b: "Галактика «Головастик», снятая новой камерой ACS. Хвост из звёзд длиной 280 тысяч световых лет вытянула пролетевшая мимо галактика.",
  sm4: "Туманность «Бабочка», снятая новой камерой WFC3. Газ в её крыльях разогрет до 20 000 градусов.",
};

type Phase = "move" | "bolts" | "pull" | "push" | "over";

export class HubbleRepair implements Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 5e6);
  private ui: GameUi;
  private mission: (typeof HUBBLE_MISSIONS)[number];
  private jobs: Job[];
  private units: { group: THREE.Group; old: THREE.Object3D; fresh: THREE.Object3D; mark: THREE.Mesh; wall: number }[] = [];
  private at = 0;
  private phase: Phase = "move";
  private bolts = 0;
  private slide = 0;
  private holding = false;
  private t = 0;
  private clock = 0;
  private angle = 0; // of the astronaut around the telescope, radians
  private y = -4;
  private va = 0;
  private vy = 0;
  private r = 3.6;
  private camAngle = 0;
  private suit = new THREE.Group();
  private links: THREE.Mesh[] = [];
  private walls: ((a: number, y: number) => number) | null = null;
  private panels = 0; // angle of the solar arrays, radians
  private light: (at: THREE.Vector3, wide?: number) => void;
  private earth: Earth;
  private main: HTMLButtonElement;
  private wrench = document.createElement("div");
  private needleAt = 0;
  private slip = 0;

  constructor(private host: GameHost, id: string, private onDone: () => void, private again: () => void) {
    this.mission = HUBBLE_MISSIONS.find((m) => m.id === id)!;
    this.jobs = JOBS[id];
    this.scene.environment = host.env;
    this.scene.environmentIntensity = 0.3;
    const sun = new THREE.Vector3(0.75, 0.5, 0.55).normalize();
    this.light = daylight(this.scene, sun, 13, 3.2);
    this.scene.add(new THREE.HemisphereLight(0x0a0f18, 0x7fa6d8, 0.9)); // earthshine from below

    this.earth = createEarth(EARTH_R, tex);
    this.earth.body.position.set(0, -(EARTH_R + 54_000), 0);
    this.earth.body.rotation.set(0.9, 0.4, 0);
    this.earth.setSun(sun);
    this.scene.add(this.earth.body);
    this.buildBay();

    const steel = new THREE.MeshStandardMaterial({ color: 0xe6e8ee, roughness: 0.55, metalness: 0.1 });
    for (let k = 0; k < 2; k++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1, 16), steel);
      m.castShadow = true;
      this.links.push(m);
      this.scene.add(m);
    }
    this.scene.add(this.suit);
    void loadModel("astronaut").then((m) => {
      const a = m.clone(), b = new THREE.Box3().setFromObject(a), k = 1.95 / (b.max.y - b.min.y);
      a.scale.setScalar(k);
      a.position.y = -((b.min.y + b.max.y) / 2) * k;
      a.rotation.y = Math.PI; // facing the telescope
      a.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
      this.suit.add(a);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.07, 0.6), steel);
      plate.position.y = -1.02;
      this.suit.add(plate);
    });
    void loadModel("hubble").then((m) => this.placeHubble(m.clone()));

    this.ui = new GameUi(host.root, "Ремонт Хаббла", host.exit);
    this.ui.gauge("job", "Задача");
    this.ui.gauge("bolts", "Болты");
    this.ui.gauge("clock", "В космосе", "ч");
    this.ui.addStick("Манипулятор");
    this.main = this.ui.button("", () => this.press(), "Space", "main");
    const release = () => { this.holding = false; };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("keyup", release);
    this.unbind = () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("keyup", release);
    };
    this.wrench.className = "wrench";
    this.wrench.hidden = true;
    this.wrench.innerHTML = `<svg viewBox="-60 -60 120 120"><circle r="50"/><path class="ok" d="M-17.1 -47A50 50 0 0 1 17.1 -47"/><line y1="-34" y2="-57"/></svg><b></b>`;
    this.ui.el.appendChild(this.wrench);
    this.angle = THREE.MathUtils.degToRad(this.jobs[0].a) - 1.1;
    this.camAngle = this.angle;
    this.next();
  }
  private unbind = () => {};

  /** The Shuttle's payload bay below the telescope, with the ring it is locked to. */
  private buildBay(): void {
    const liner = new THREE.MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.8, side: THREE.DoubleSide });
    const dark = new THREE.MeshStandardMaterial({ color: 0x3a4150, roughness: 0.6, metalness: 0.3 });
    const g = new THREE.Group();
    const trough = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 18, 48, 12, true, 0, Math.PI), liner);
    trough.rotation.z = -Math.PI / 2; // the open side looks up
    trough.rotation.y = 0;
    trough.position.y = -7.4;
    g.add(trough);
    for (let k = -4; k <= 4; k++) { // frames across the bay
      const rib = new THREE.Mesh(new THREE.TorusGeometry(2.96, 0.07, 8, 40, Math.PI), dark);
      rib.rotation.set(Math.PI, Math.PI / 2, 0, "YXZ");
      rib.position.set(k * 2.1, -7.4, 0);
      g.add(rib);
    }
    for (const side of [-1, 1]) { // the opened doors with their radiators
      const door = new THREE.Mesh(new THREE.BoxGeometry(18, 0.12, 3.4), new THREE.MeshStandardMaterial({ color: 0xeef1f6, roughness: 0.25, metalness: 0.4 }));
      door.position.set(0, -7.9, side * 4.5);
      door.rotation.x = side * 0.42;
      g.add(door);
    }
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.5, 0.5, 48), dark);
    ring.position.y = -HEIGHT / 2 - 0.3;
    g.add(ring);
    g.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
    this.scene.add(g);
  }

  private placeHubble(m: THREE.Object3D): void {
    const b = new THREE.Box3().setFromObject(m), k = HEIGHT / (b.max.y - b.min.y), c = b.getCenter(new THREE.Vector3());
    m.scale.multiplyScalar(k);
    m.position.sub(c).multiplyScalar(k);
    const holder = new THREE.Group().add(m);
    this.scene.add(holder);
    holder.updateMatrixWorld(true);
    // where the arrays stick out, and how far the wall is in every direction
    const v = new THREE.Vector3();
    let far = 0;
    const meshes: THREE.Mesh[] = [];
    m.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = o.receiveShadow = true;
      meshes.push(o);
      const p = o.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i += 3) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        const d = Math.hypot(v.x, v.z);
        if (d > far) { far = d; this.panels = Math.atan2(v.x, v.z); }
      }
    });
    const ray = new THREE.Raycaster(), cache = new Map<string, number>();
    this.walls = (a, y) => {
      const key = `${Math.round(a * 14)}:${Math.round(y * 3)}`;
      let r = cache.get(key);
      if (r === undefined) {
        const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
        ray.set(dir.clone().multiplyScalar(2.7).setY(y), dir.clone().negate());
        r = ray.intersectObjects(meshes, false)[0]?.point.setY(0).length() ?? 2.1;
        cache.set(key, r);
      }
      return r;
    };
    this.jobs.forEach((j) => this.addUnit(j));
  }

  private addUnit(j: Job): void {
    const a = THREE.MathUtils.degToRad(j.a), wall = this.walls!(a, j.y);
    const group = new THREE.Group();
    group.position.set(Math.sin(a) * wall, j.y, Math.cos(a) * wall);
    group.rotation.y = a;
    const box = (color: number, worn: boolean) => {
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color, roughness: worn ? 0.8 : 0.45, metalness: 0.15 });
      const deep = j.kind === "swap" ? 1.1 : 0.06;
      const body = new THREE.Mesh(new THREE.BoxGeometry(j.w, j.h, deep), mat);
      body.position.z = 0.09 - deep / 2;
      g.add(body);
      if (j.kind !== "patch") {
        const grip = new THREE.MeshStandardMaterial({ color: 0xf2b632, roughness: 0.5 });
        for (const s of [-1, 1]) {
          const h = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.018, 8, 20, Math.PI), grip);
          h.rotation.z = s * Math.PI / 2;
          h.rotation.y = Math.PI / 2;
          h.position.set(s * j.w * 0.34, 0, 0.09);
          g.add(h);
        }
        for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const n = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 6).rotateX(Math.PI / 2), grip);
          n.position.set(x * (j.w / 2 - 0.08), y * (j.h / 2 - 0.08), 0.11);
          g.add(n);
        }
      }
      g.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
      return g;
    };
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(j.w, j.h), new THREE.MeshBasicMaterial({ color: 0x05070c }));
    hole.position.z = 0.045;
    const old = box(new THREE.Color(j.color).multiplyScalar(0.55).getHex(), true), fresh = box(j.color, false);
    fresh.visible = false;
    if (j.kind === "patch") old.visible = false;
    if (j.kind !== "patch") group.add(hole);
    const mark = new THREE.Mesh(new THREE.RingGeometry(Math.max(j.w, j.h) * 0.62, Math.max(j.w, j.h) * 0.62 + 0.07, 56), new THREE.MeshBasicMaterial({ color: 0xffb84d, transparent: true, depthTest: false }));
    mark.position.z = 0.25;
    mark.renderOrder = 5;
    group.add(old, fresh, mark);
    this.scene.add(group);
    this.units.push({ group, old, fresh, mark, wall });
  }

  private next(): void {
    this.phase = "move";
    this.bolts = 0;
    this.slide = 0;
    this.ui.say(`${this.mission.tasks[this.at]}. Подлети к жёлтому кольцу.`, 6);
    this.label();
  }

  private label(): void {
    const j = this.jobs[this.at];
    const text: Record<Phase, [string, string]> = {
      move: ["Ключ", "Сначала подлети"],
      bolts: ["Ключ", "Жми в зелёной зоне"],
      pull: [j.kind === "fix" ? "Чинить" : "Тянуть", "Держи кнопку"],
      push: [j.kind === "patch" ? "Крепить" : "Вставить", "Держи кнопку"],
      over: ["Готово", ""],
    };
    const [a, b] = text[this.phase];
    this.main.innerHTML = `<b>${a}</b><span>${b}</span>`;
    this.main.disabled = this.phase === "move" || this.phase === "over";
    this.wrench.hidden = this.phase !== "bolts";
  }

  private press(): void {
    if (this.phase === "pull" || this.phase === "push") { this.holding = true; return; }
    if (this.phase !== "bolts" || this.slip > 0) return;
    const j = this.jobs[this.at];
    if (Math.abs(this.needleAt) < 0.38) {
      this.bolts++;
      this.host.thud(0.12);
      if (this.bolts >= j.bolts) {
        this.phase = "pull";
        this.ui.say(j.kind === "fix" ? "Крышка открыта. Меняй сгоревшую плату: держи кнопку." : "Болты откручены. Тяни старый блок: держи кнопку.", 4, "good");
        this.label();
      }
    } else {
      this.slip = 0.7;
      this.ui.say("Ключ соскользнул. Лови зелёную зону.", 1.6, "bad");
    }
  }

  step(dt: number, now: number): void {
    this.t += dt;
    this.ui.poll();
    if (this.phase !== "over") this.clock += dt * CLOCK;
    const j = this.jobs[this.at], unit = this.units[this.at];
    const goal = THREE.MathUtils.degToRad(j.a);
    const turn = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));

    // riding the arm; close to the place it eases itself in
    if (this.phase === "move" && this.walls) {
      const { x, y } = this.ui.stick, k = 1 - Math.exp(-dt * 2.4);
      const da = turn(goal - this.angle), dy = j.y + 0.1 - this.y, near = Math.hypot(da * 3, dy);
      let wa = x * 0.75, wy = y * 1.5;
      if (near < 1.1) { wa += da * 1.6; wy += dy * 1.6; }
      this.va += (wa - this.va) * k;
      this.vy += (wy - this.vy) * k;
      this.angle += this.va * dt;
      this.y = THREE.MathUtils.clamp(this.y + this.vy * dt, -5.6, 3.6);
      // keep clear of the solar arrays
      for (const p of [this.panels, this.panels + Math.PI]) if (Math.abs(turn(this.angle - p)) < 0.42 && this.y > -2.1) this.y += (-2.1 - this.y) * (1 - Math.exp(-dt * 5));
      if (near < 0.16 && Math.abs(this.va) < 0.2) {
        this.va = this.vy = 0;
        this.phase = j.bolts ? "bolts" : "push";
        this.ui.say(j.bolts ? "На месте. Болты держат крепко: жми, когда стрелка в зелёной зоне." : "Теплоизоляция потрескалась. Наложи заплатку: держи кнопку.", 5);
        this.label();
      }
    }
    if (this.phase === "bolts") {
      this.slip = Math.max(0, this.slip - dt);
      this.needleAt = this.slip ? this.needleAt : Math.sin(this.t * (2.1 + 0.35 * this.bolts)) * 1.75;
      this.wrench.querySelector("line")!.setAttribute("transform", `rotate(${THREE.MathUtils.radToDeg(this.needleAt)})`);
      this.wrench.querySelector("b")!.textContent = `${this.bolts + 1}/${j.bolts}`;
      this.wrench.dataset.slip = this.slip ? "1" : "";
    }
    if ((this.phase === "pull" || this.phase === "push") && this.holding && unit) {
      this.slide = Math.min(1, this.slide + dt / 1.7);
      if (this.phase === "pull") {
        const s = this.slide;
        if (j.kind === "fix") unit.old.rotation.y = -1.9 * s; // the cover swings open
        else unit.old.position.set(Math.max(0, s - 0.75) * 9, 0, Math.min(1, s / 0.75) * 1.25);
        if (s >= 1) {
          unit.old.visible = false;
          unit.fresh.visible = true;
          this.phase = "push";
          this.slide = 0;
          this.holding = false;
          this.ui.say(j.kind === "fix" ? "Плата заменена. Закрывай крышку." : "Старый блок убран. Теперь вставь новый.", 4, "good");
          this.label();
        }
      } else if (this.slide >= 1) {
        this.host.thud(0.2);
        this.holding = false;
        unit.mark.visible = false;
        if (this.at + 1 < this.jobs.length) { this.at++; this.next(); } else this.finish();
      }
    }
    if (this.phase === "push" && unit) {
      unit.fresh.visible = true;
      if (j.kind === "fix") unit.fresh.rotation.y = -1.9 * (1 - this.slide);
      else unit.fresh.position.z = 1.25 * (1 - this.slide);
    }
    this.units.forEach((u, i) => {
      u.mark.visible = i === this.at && this.phase === "move";
      (u.mark.material as THREE.MeshBasicMaterial).opacity = 0.65 + 0.35 * Math.sin(this.t * 4);
    });

    // astronaut, arm
    const wall = this.walls?.(this.angle, this.y) ?? 2.1;
    const unitOut = !unit || j.kind === "fix" ? 0 : this.phase === "pull" ? unit.old.position.z : this.phase === "push" ? unit.fresh.position.z : 0;
    this.r += (Math.max(wall, 1.9) + REACH + unitOut - this.r) * (1 - Math.exp(-dt * (unitOut ? 14 : 3))); // the arm backs away with the unit in hand
    const dir = new THREE.Vector3(Math.sin(this.angle), 0, Math.cos(this.angle));
    const side = new THREE.Vector3(dir.z, 0, -dir.x);
    this.suit.position.copy(dir).multiplyScalar(this.r).setY(this.y);
    this.suit.rotation.set(this.vy * 0.05, this.angle, -this.va * 0.25);
    const foot = this.suit.position.clone().add(new THREE.Vector3(0, -1.05, 0));
    const base = dir.clone().multiplyScalar(7.5).addScaledVector(side, 4).setY(-8.6);
    const L = 5.6, gap = foot.distanceTo(base);
    const elbow = foot.clone().add(base).multiplyScalar(0.5).addScaledVector(dir, 0.5 * Math.sqrt(Math.max(0, L * L - (gap * gap) / 4))).add(new THREE.Vector3(0, 0.6, 0));
    ([[base, elbow], [elbow, foot]] as const).forEach(([p, q], i) => {
      const m = this.links[i];
      m.position.copy(p).add(q).multiplyScalar(0.5);
      m.scale.y = p.distanceTo(q);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize());
    });

    // camera over the shoulder; at the end it circles the whole telescope
    const over = this.phase === "over";
    this.camAngle += over ? dt * 0.1 : turn(this.angle + 0.5 - this.camAngle) * (1 - Math.exp(-dt * 2.2));
    const tall = this.camera.aspect < 1 ? 1.2 : 1;
    const far = (over ? 21 : this.phase === "move" ? 8.4 : 6.3) * tall;
    const wish = new THREE.Vector3(Math.sin(this.camAngle) * far, (over ? 3 : this.y + 1.5), Math.cos(this.camAngle) * far);
    if (this.t < dt * 1.5) this.camera.position.copy(wish);
    // move around, never through, the telescope
    const cyl = (v: THREE.Vector3) => ({ a: Math.atan2(v.x, v.z), r: Math.hypot(v.x, v.z) });
    const c = cyl(this.camera.position), w = cyl(wish), q = 1 - Math.exp(-dt * 2.5);
    const ca = c.a + turn(w.a - c.a) * q, cr = c.r + (w.r - c.r) * q;
    this.camera.position.set(Math.sin(ca) * cr, this.camera.position.y + (wish.y - this.camera.position.y) * q, Math.cos(ca) * cr);
    const aim = over ? new THREE.Vector3(0, -2.5, 0) : dir.clone().multiplyScalar(this.r - 1).setY(this.y - 0.35);
    this.look.lerp(aim, this.t < dt * 1.5 ? 1 : 1 - Math.exp(-dt * 3));
    this.camera.lookAt(this.look);
    this.camera.updateMatrixWorld();

    this.earth.body.rotation.x += dt * 0.0011; // orbital motion
    this.earth.update(this.camera, window.innerHeight, now);
    this.light(new THREE.Vector3(0, -2, 0));
    this.host.rumble(this.holding ? 0.12 : 0);

    this.ui.set("job", `${Math.min(this.at + 1, this.jobs.length)}/${this.jobs.length}`);
    this.ui.set("bolts", j.bolts ? `${this.bolts}/${j.bolts}` : "нет");
    this.ui.set("clock", `${Math.floor(this.clock / 3600)}:${String(Math.floor((this.clock % 3600) / 60)).padStart(2, "0")}`);
  }
  private look = new THREE.Vector3(0, -4, 0);

  private finish(): void {
    this.phase = "over";
    this.label();
    this.onDone();
    const id = this.mission.id, i = HUBBLE_MISSIONS.indexOf(this.mission);
    this.ui.finish(`<h2>Хаббл снова видит!</h2><img class="g-photo" src="${import.meta.env.BASE_URL}images/hubble/${id}.jpg" alt=""><p>${PHOTOS[id]}</p>
      <p class="secondary small">${this.mission.flight}, ${this.mission.dates}. Снимок: NASA, ESA. ${i === 4 ? "Это был последний полёт людей к Хабблу." : "Больше ни один телескоп не чинили в космосе."}</p>`,
      [["Другой полёт", this.host.exit], ["Ещё раз", this.again]]);
  }

  dispose(): void {
    this.unbind();
    this.host.rumble(0);
    this.ui.dispose();
  }
}
