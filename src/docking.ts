// Mission "Docking with the space station": bring a crew ship by hand from 90 m to the port at the
// station's front end. Weightless, nothing stops by itself: every push has to be undone. The port is at
// the origin and looks along +z, the way the station flies; the ship comes in along -z.
import * as THREE from "three";
import { createEarth, type Earth } from "./earth";
import { at, bar, cyl, group, M, nozzle, tube, wing } from "./modelKit";
import { loadModel } from "./modelViewer";
import { daylight, Game, GameHost, GameUi } from "./stage";
import { tex } from "./visuals";

const EARTH_R = 637_100; // a tenth of the real size at a tenth of the distance looks the same
const START = new THREE.Vector3(7, -5, 90);
const HOLD = 20; // m, the waiting point
const GATE = 12; // no closer than this without permission
const SOFT = 0.35; // m/s, the port takes no harder touch
const CATCH = 0.3; // m off the axis that the guide petals can still correct

type Phase = "far" | "hold" | "final" | "latch" | "over";
/** Highest safe closing speed at a distance. */
const safe = (d: number) => 0.26 + Math.max(0, d) * 0.045;

export class Docking implements Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 5e6);
  private ui: GameUi;
  private p = START.clone(); // the ship's docking ring
  private v = new THREE.Vector3(0.05, 0.1, 0);
  private phase: Phase = "far";
  private t = 0;
  private flown = 0;
  private quiet = 0;
  private push = 0; // -1 brake, 1 forward
  private bumps = 0;
  private touch = { speed: 0, off: 0 };
  private ship = new THREE.Group();
  private puffs: { m: THREE.Mesh; on: () => number }[] = [];
  private lamps: THREE.MeshBasicMaterial;
  private sight = false;
  private frame = document.createElement("div");
  private light: (at: THREE.Vector3, wide?: number) => void;
  private earth: Earth;
  private eye = new THREE.Vector3();
  private shake = 0;
  private warned = 0;
  private unbind: () => void;

  constructor(private host: GameHost, private manual: boolean, private onDone: (speed: number, off: number) => void, private again: () => void) {
    this.scene.environment = host.env;
    this.scene.environmentIntensity = 0.32;
    const sun = new THREE.Vector3(0.62, 0.55, 0.56).normalize();
    this.light = daylight(this.scene, sun, 16, 3.3);
    this.scene.add(new THREE.HemisphereLight(0x0a0f18, 0x7fa6d8, 0.9)); // earthshine
    this.earth = createEarth(EARTH_R, tex);
    this.earth.body.position.set(0, -(EARTH_R + 42_000), 0);
    this.earth.body.rotation.set(0.75, 0.9, 0.2);
    this.earth.setSun(sun);
    this.scene.add(this.earth.body);
    const sky = tex("milkyway.jpg");
    sky.mapping = THREE.EquirectangularReflectionMapping;
    this.scene.background = sky;
    this.scene.backgroundIntensity = 0.12;

    this.lamps = new THREE.MeshBasicMaterial({ color: 0xffb84d });
    this.scene.add(this.buildPort());
    this.buildShip();
    this.scene.add(this.ship);
    void loadModel("iss").then((m) => this.placeStation(m.clone()));

    this.ui = new GameUi(host.root, "Стыковка с МКС", host.exit);
    this.ui.gauge("d", "До МКС", "м");
    this.ui.gauge("v", "Сближение", "м/с");
    this.ui.gauge("off", "Мимо оси", "м");
    this.ui.addStick("Вбок, вверх, вниз");
    const hold = (n: number) => () => { this.push = n; };
    this.ui.button("<b>◎</b><span>Камера</span>", () => this.flip(), "KeyC", "small");
    this.ui.button("<b>▼</b><span>Тормоз</span>", hold(-1), "KeyQ");
    this.ui.button("<b>▲</b><span>Вперёд</span>", hold(1), "Space", "main");
    const release = () => { this.push = 0; };
    for (const e of ["pointerup", "pointercancel", "keyup"]) window.addEventListener(e, release);
    this.unbind = () => { for (const e of ["pointerup", "pointercancel", "keyup"]) window.removeEventListener(e, release); };
    this.frame.className = "g-sight";
    this.frame.hidden = true;
    this.frame.innerHTML = `<svg viewBox="-100 -100 200 200"><circle r="86"/><circle r="30"/><path d="M-98 0H-14M14 0H98M0-98V-14M0 14V98"/><circle r="4" class="now"/></svg>`;
    this.ui.el.prepend(this.frame);
    this.eye.copy(this.chase());
    this.ui.say("Встань напротив стыковочного узла и подойди на 20 метров. Чем ближе, тем медленнее!", 8);
  }

  private flip(): void {
    this.sight = !this.sight;
    this.frame.hidden = !this.sight;
    this.ship.visible = !this.sight;
    if (this.sight) this.ui.say("Прицел: совмести белый крест на люке с центром.", 3.5);
  }

  /** The front adapter: a cone, the docking ring with guide petals, and a target to aim by. */
  private buildPort(): THREE.Group {
    const g = new THREE.Group();
    const along = <T extends THREE.Object3D>(o: T, z: number) => { o.rotation.x = Math.PI / 2; o.position.z = z; return o; };
    g.add(along(tube(1.02, 1.5, 2.3, M("white"), 48), -1.6), along(cyl(1.05, 0.32, M("grey"), 48), -0.32), along(tube(0.86, 0.86, 0.24, M("metal"), 48, true), -0.1));
    const hatch = new THREE.Mesh(new THREE.CircleGeometry(0.84, 48), new THREE.MeshStandardMaterial({ color: 0x1a1f29, roughness: 0.8 }));
    hatch.position.z = -0.14;
    const white = new THREE.MeshBasicMaterial({ color: 0xf4f7ff });
    const cross = (s: number, z: number) => {
      const c = group(new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.16, 0.01), white), new THREE.Mesh(new THREE.BoxGeometry(s * 0.16, s, 0.01), white));
      c.position.z = z;
      return c;
    };
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.54, 48), white);
    ring.position.z = -0.13;
    g.add(hatch, ring, cross(0.72, -0.125), bar([0, 0, -0.12], [0, 0, 0.02], 0.02), cross(0.2, 0.03));
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + Math.PI / 2, petal = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.3), M("metal"));
      petal.position.set(Math.cos(a) * 0.76, Math.sin(a) * 0.76, 0.08);
      petal.rotation.set(0.25, 0, a + Math.PI / 2, "ZYX");
      g.add(petal);
    }
    for (let k = 0; k < 8; k++) {
      const a = ((k + 0.5) / 8) * Math.PI * 2, l = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), this.lamps);
      l.position.set(Math.cos(a) * 1.08, Math.sin(a) * 1.08, -0.2);
      g.add(l);
    }
    g.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
    return g;
  }

  /** Our ship: a white cabin with a dark heat shield, a gold service module and two solar wings. */
  private buildShip(): void {
    const body = new THREE.Group(); // built standing, nose up
    const glass = new THREE.MeshStandardMaterial({ color: 0x0b1526, roughness: 0.08, metalness: 0.6 });
    body.add(
      at(tube(0.8, 0.84, 0.3, M("metal"), 48), 0, -0.15), at(tube(0.92, 1.0, 0.35, M("grey"), 48), 0, -0.45),
      at(tube(1.0, 1.95, 2.3, M("white"), 64), 0, -1.75), at(cyl(1.98, 0.22, M("black"), 64), 0, -3.0),
      at(cyl(1.8, 2.4, M("gold"), 48), 0, -4.3), at(tube(1.8, 1.3, 0.5, M("grey"), 48), 0, -5.75), at(nozzle(0.55, 1.1), 0, -6.4),
    );
    for (let k = 0; k < 4; k++) { // windows
      const a = (k / 4) * Math.PI * 2 + 0.78, w = new THREE.Mesh(new THREE.CircleGeometry(0.24, 28), glass);
      w.position.set(Math.cos(a) * 1.44, -1.6, Math.sin(a) * 1.44);
      w.lookAt(Math.cos(a) * 5, 0.0, Math.sin(a) * 5);
      body.add(w);
    }
    for (const s of [-1, 1]) {
      const p = wing(3, 1.7, 1.8, { yoke: 0.6 });
      if (s < 0) p.rotation.y = Math.PI;
      p.position.set(s * 1.8, -4.3, 0);
      body.add(p);
    }
    body.rotation.x = -Math.PI / 2; // nose towards the port
    body.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
    this.ship.add(body);

    const gas = new THREE.MeshBasicMaterial({ color: 0xcfe4ff, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
    const jet = (x: number, y: number, z: number, dir: THREE.Vector3, on: () => number) => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.5, 16, 1, true).translate(0, -0.75, 0), gas); // the tip sits at the nozzle
      m.position.set(x, y, z);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
      this.puffs.push({ m, on });
      this.ship.add(m);
    };
    const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
    for (const z of [2.6, 5.2]) {
      jet(1.95, 0.4, z, X.clone(), () => -this.thrust.x);
      jet(-1.95, 0.4, z, X.clone().negate(), () => this.thrust.x);
      jet(0, 1.95, z, Y.clone(), () => -this.thrust.y);
      jet(0, -1.95, z, Y.clone().negate(), () => this.thrust.y);
    }
    for (const s of [-1, 1]) {
      jet(s * 1.5, 0, 6, Z.clone(), () => this.thrust.z);
      jet(s * 1.75, 0.9, 2.2, Z.clone().negate(), () => -this.thrust.z);
    }
  }
  private thrust = new THREE.Vector3();

  /** Turn NASA's model so that its front end meets our adapter, the Earth-facing side down. */
  private placeStation(m: THREE.Object3D): void {
    const k = 109 / 45.544;
    m.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.computeBoundingBox();
      if (new THREE.Box3().setFromObject(o).min.y > 35) o.visible = false; // a stray disc floating off the station
      o.castShadow = o.receiveShadow = true;
    });
    const g = new THREE.Group().add(m);
    g.matrixAutoUpdate = false;
    g.matrix.makeBasis(new THREE.Vector3(0, -k, 0), new THREE.Vector3(0, 0, k), new THREE.Vector3(-k, 0, 0));
    g.updateMatrixWorld(true);
    // find the front end by looking along the station
    const ray = new THREE.Raycaster(), hits: THREE.Vector3[] = [], solid: THREE.Object3D[] = [];
    m.traverse((o) => { if (o instanceof THREE.Mesh && o.visible) solid.push(o); });
    for (let x = -3; x <= 3; x += 0.5) for (let y = -16; y <= 16; y += 0.5) {
      ray.set(new THREE.Vector3(x, y, 300), new THREE.Vector3(0, 0, -1));
      const h = ray.intersectObjects(solid, false)[0];
      if (h) hits.push(h.point);
    }
    const front = Math.max(...hits.map((h) => h.z)), tip = hits.filter((h) => h.z > front - 0.8);
    const c = tip.reduce((a, h) => a.add(h), new THREE.Vector3()).divideScalar(tip.length);
    g.matrix.setPosition(-c.x, -c.y, -front - 2.55);
    this.scene.add(g);
  }

  private chase(): THREE.Vector3 {
    const tall = this.camera.aspect < 1;
    const near = 1 - THREE.MathUtils.smoothstep(this.p.z, 4, 26); // rise over the ship to keep the port in sight
    return new THREE.Vector3(this.p.x * 1.02 + 3.4 + near * 3.6, this.p.y * 1.02 + 4 + near * 4.4, this.p.z + (tall ? 21 : 16) - near * 3);
  }

  step(dt: number): void {
    this.t += dt;
    this.ui.poll();
    this.earth.body.rotateOnWorldAxis(new THREE.Vector3(1, 0, 0), -dt * 0.0022);
    const flying = this.phase === "far" || this.phase === "hold" || this.phase === "final";
    if (flying) this.fly(dt);
    else this.thrust.set(0, 0, 0);
    if (this.phase === "latch") {
      this.p.multiplyScalar(Math.exp(-dt * 1.6));
      if (this.t > 4.5) this.finish();
    }
    this.host.rumble(Math.min(0.35, this.thrust.length() * 0.3));
    this.lamps.color.setHex(this.phase === "latch" || this.phase === "over" && this.touch.speed ? 0x59e08c : this.phase === "far" ? 0xffb84d : Math.sin(this.t * 6) > 0 ? 0x59e08c : 0x1c4a30);

    this.ship.position.copy(this.p);
    this.shake *= Math.exp(-dt * 3);
    this.ship.rotation.set(this.v.y * 0.02 + Math.sin(this.t * 21) * this.shake * 0.03, Math.sin(this.t * 17) * this.shake * 0.03, -this.v.x * 0.03);
    for (const { m, on } of this.puffs) {
      const k = Math.max(0, on());
      m.visible = k > 0.05;
      m.scale.set(1, (0.35 + 0.65 * k) * (0.85 + 0.3 * Math.random()), 1);
    }

    if (this.sight) {
      this.camera.position.copy(this.p).add(new THREE.Vector3(0, 0, 0.75));
      this.camera.rotation.set(0, 0, 0);
      this.eye.copy(this.camera.position);
    } else {
      const done = this.phase === "latch" || this.phase === "over";
      const want = done ? new THREE.Vector3(17, 8, this.camera.aspect < 1 ? 34 : 24) : this.chase();
      this.eye.lerp(want, 1 - Math.exp(-dt * (done ? 0.7 : 3)));
      this.camera.position.copy(this.eye);
      const look = done ? new THREE.Vector3(0, this.camera.aspect < 1 ? -5 : -3, 0) : new THREE.Vector3(this.p.x * 0.5, this.p.y * 0.5 - (this.camera.aspect < 1 ? 1.6 : 0), Math.min(0, this.p.z - 12));
      this.camera.lookAt(look);
    }
    this.light(new THREE.Vector3(this.p.x * 0.5, this.p.y * 0.5, this.p.z < 30 ? 1.5 : this.p.z + 3));
  }

  private fly(dt: number): void {
    const s = this.ui.stick;
    this.thrust.set(s.x, s.y, this.push);
    this.v.x += s.x * 0.32 * dt;
    this.v.y += s.y * 0.32 * dt;
    const near = this.p.z < 25 ? 0.16 : 0.55;
    this.v.z -= this.push * near * dt; // forward is -z
    if (!this.manual) { // the helper stops sideways drift once the stick is let go
      if (Math.abs(s.x) < 0.05) this.v.x *= Math.exp(-dt * 1.1);
      if (Math.abs(s.y) < 0.05) this.v.y *= Math.exp(-dt * 1.1);
    }
    this.p.addScaledVector(this.v, dt);
    this.flown += dt;

    const d = this.p.z, close = -this.v.z, off = Math.hypot(this.p.x, this.p.y);
    this.ui.set("d", d > 10 ? String(Math.round(d)) : num(Math.max(0, d), 1), "");
    this.ui.set("v", num(close, 2), close > safe(d) ? "bad" : close > safe(d) * 0.75 ? "warn" : close > 0.02 ? "good" : "");
    this.ui.set("off", num(off, off < 10 ? 2 : 0), off < CATCH ? "good" : off < 1.5 ? "warn" : "bad");
    this.warned -= dt;
    if (close > safe(d) * 1.15 && this.warned < 0) { this.warned = 4; this.ui.say("Слишком быстро! Держи «Тормоз».", 2.5, "bad"); }

    if (this.phase === "far" && d < HOLD + 6) {
      this.phase = "hold";
      this.quiet = 0;
      this.ui.say("Точка ожидания. Остановись: скорость почти ноль, отклонение меньше метра.", 7);
    } else if (this.phase === "hold") {
      this.quiet = this.v.length() < 0.12 && off < 1 ? this.quiet + dt : 0;
      if (this.quiet > 1.5) {
        this.phase = "final";
        this.host.thud(0.1);
        this.ui.say("МКС: «Стыковку разрешаем». Подходи со скоростью около 0,2 м/с, попади точно в центр.", 7, "good");
      } else if (d < GATE) {
        this.v.z = 0.7; // the station's computers send the ship back
        this.ui.say("Ближе нельзя без разрешения. Автоматика отвела корабль: остановись на 20 метрах.", 5, "bad");
      } else if (d > HOLD + 14) this.phase = "far";
    }
    if (d <= 0) this.contact(close, off);
    if (d > 160 || off > 60) this.fail("Корабль ушёл далеко от станции", "Догонять её на другой орбите пришлось бы несколько часов. Не давай кораблю разгоняться вбок и назад.");
  }

  private contact(speed: number, off: number): void {
    if (this.phase === "final" && speed <= SOFT && off <= CATCH) {
      this.phase = "latch";
      this.t = 0;
      this.touch = { speed, off };
      this.v.set(0, 0, 0);
      if (this.sight) this.flip();
      this.host.thud(0.35);
      window.setTimeout(() => this.phase === "latch" && this.host.thud(0.5), 1800);
      this.ui.say("Касание! Замки сжимают стык.", 4, "good");
      return;
    }
    this.bumps++;
    this.shake = 1;
    this.host.thud(Math.min(1, 0.3 + speed));
    if (speed > 1.1 || this.bumps > 3) return this.fail("Удар о станцию", speed > 1.1 ? `Скорость была ${num(speed, 1)} м/с, а стыковочный узел выдерживает не больше ${num(SOFT, 2)}.` : "Четыре удара подряд: дежурный на Земле отменил стыковку.");
    this.p.z = 0.02;
    this.v.set(this.v.x * 0.3 + this.p.x * 0.05, this.v.y * 0.3 + this.p.y * 0.05, Math.max(0.25, speed * 0.55));
    this.ui.say(speed > SOFT ? "Удар! Слишком быстро, корабль отскочил. Тормози раньше." : `Мимо на ${Math.round(off * 100)} см. Отойди и выровняйся по кресту на люке.`, 4.5, "bad");
  }

  private finish(): void {
    this.phase = "over";
    this.onDone(this.touch.speed, this.touch.off);
    const cm = Math.round(this.touch.off * 100), m = Math.floor(this.flown / 60), s = Math.round(this.flown % 60);
    this.ui.finish(`<h2>Есть стыковка!</h2><div class="tiles"><div class="tile"><span>Касание</span><b>${num(this.touch.speed, 2)} м/с</b></div><div class="tile"><span>Мимо центра</span><b>${cm} см</b></div><div class="tile"><span>Время</span><b>${m}:${String(s).padStart(2, "0")}</b></div></div>
      <p>${this.touch.speed < 0.15 && cm < 12 ? "Мягко и точно, как у настоящего экипажа!" : "Замки закрыты, экипаж цел."} Дальше космонавты проверяют, не выходит ли воздух, и только через час-два открывают люк.</p>
      <p class="secondary small">МКС и корабль при этом мчатся вокруг Земли со скоростью 7,7 км/с, а друг к другу подходят медленнее черепахи, около 0,1 м/с. Обычно стыкует автоматика, но экипаж учится делать это вручную.</p>`,
      [["Ещё раз", this.again], ["Выйти", this.host.exit]]);
  }

  private fail(title: string, text: string): void {
    this.phase = "over";
    this.touch.speed = 0;
    this.thrust.set(0, 0, 0);
    if (this.sight) this.flip();
    this.ui.finish(`<h2>${title}</h2><p>${text}</p><p class="secondary small">В 1997 году грузовой корабль при ручной стыковке ударил станцию «Мир» и пробил один из модулей. Экипаж успел закрыть люк и остался цел.</p>`, [["Ещё раз", this.again], ["Выйти", this.host.exit]]);
  }

  dispose(): void {
    this.phase = "over";
    this.host.rumble(0);
    this.unbind();
    this.ui.dispose();
    this.earth.body.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }
}

const num = (x: number, d: number) => (Math.abs(x) < 0.5 * 10 ** -d ? 0 : x).toFixed(d).replace(".", ",");
