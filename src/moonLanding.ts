// Mission "Land on the Moon": the last 150 metres of an Apollo descent, flown by hand. Lunar gravity
// is real; the lander's computer holds the descent rate the pilot asks for, as Apollo's P66 programme
// did. Two ways to steer: "with the computer" (the stick sets where to go) and "like Armstrong"
// (the stick tilts the lander, and speed is yours to stop).
import * as THREE from "three";
import { loadModel } from "./modelViewer";
import { daylight, Footprint, Game, GameHost, GameUi, Ground, GroundSpec } from "./stage";

const G = 1.62; // m/s²
const LEG = 4.6; // radius of the four footpads, m

export interface Site { id: string; name: string; hint: string; sunAz: number; sunEl: number; earth: [number, number]; ground: Partial<GroundSpec> }

/** The six Apollo sites: terrain in the character of each, not a survey map. */
export const SITES: Site[] = [
  { id: "a11", name: "Аполлон-11 · Море Спокойствия", hint: "Компьютер ведёт в кратер с валунами! Перелети его, как Армстронг.", sunAz: 1.65, sunEl: 0.19, earth: [0.4, 1.05],
    ground: { seed: 11, relief: 3, craters: 260, maxCrater: 26, fixed: [[0, -210, 78, 0.8]], boulderNear: [[0, -210, 78]], clear: [[20, -372, 20]] } },
  { id: "a12", name: "Аполлон-12 · Океан Бурь", hint: "Сядь у края большого кратера, но не в него: в нём стоит старый зонд Surveyor 3.", sunAz: 1.5, sunEl: 0.12, earth: [0.5, 1.0],
    ground: { seed: 12, relief: 4, craters: 300, maxCrater: 30, fixed: [[60, -300, 88, 0.55], [-90, -250, 45, 0.6]], clear: [[-32, -330, 18]] } },
  { id: "a14", name: "Аполлон-14 · Фра Мауро", hint: "Холмистое место: ищи ровную площадку, кольцо под кораблём подскажет.", sunAz: 1.7, sunEl: 0.18, earth: [0.6, 1.1],
    ground: { seed: 14, relief: 11, craters: 320, maxCrater: 34, mountains: 160, clear: [[-40, -300, 18]] } },
  { id: "a15", name: "Аполлон-15 · Хэдли", hint: "Вокруг лунные Апеннины высотой 4 км. Кратеров много, спускайся осторожно.", sunAz: 1.6, sunEl: 0.21, earth: [3.4, 1.0],
    ground: { seed: 15, relief: 7, craters: 420, maxCrater: 32, mountains: 3600, clear: [[30, -330, 18]] } },
  { id: "a16", name: "Аполлон-16 · Плато Декарта", hint: "Горы и светлый грунт. Ровных мест мало.", sunAz: 1.55, sunEl: 0.21, earth: [5, 1.2],
    ground: { seed: 16, relief: 12, craters: 380, maxCrater: 38, mountains: 700, color: 0x9c978f, clear: [[-20, -340, 17]] } },
  { id: "a17", name: "Аполлон-17 · Долина Тавр-Литтров", hint: "Узкая долина между горами. Много крупных валунов.", sunAz: 1.6, sunEl: 0.23, earth: [4.1, 0.85],
    ground: { seed: 17, relief: 6, craters: 360, maxCrater: 36, mountains: 2300, boulders: 1500, clear: [[15, -320, 17]] } },
];

export class MoonLanding implements Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1e6);
  private ui: GameUi;
  private ground: Ground;
  private ring: Footprint;
  private ship = new THREE.Group();
  private flame: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private dust: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private light: (at: THREE.Vector3, wide?: number) => void;
  private pos = new THREE.Vector3(0, 0, 0); // of the footpads' plane
  private vel = new THREE.Vector3(0, -4, -15);
  private tilt = new THREE.Vector2(); // forward, right (radians)
  private rate = 4; // commanded descent, m/s
  private fuel = 105; // seconds of hovering left
  private thrust = 0;
  private phase: "fly" | "down" | "over" = "fly";
  private t = 0;
  private downAt = 0;
  private told = new Set<string>();
  private look = new THREE.Vector3();
  private yaw = 0;
  private extra = new THREE.Group();

  constructor(private host: GameHost, site: Site, private manual: boolean, private onResult: (speed: number) => void, private again: () => void) {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    this.ground = new Ground({
      seed: 1, half: 460, relief: 4, craters: 300, maxCrater: 30, boulders: 900, boulderMax: 2.6, color: 0x837f79, mountains: 60, worldRadius: 1_737_400, rough: 1, ...site.ground,
    }, touch);
    this.scene.add(this.ground.group, this.ship, this.extra);
    this.scene.environment = host.env;
    this.scene.environmentIntensity = 0.12;
    const s = new THREE.Vector3(Math.cos(site.sunEl) * Math.sin(site.sunAz), Math.sin(site.sunEl), Math.cos(site.sunEl) * Math.cos(site.sunAz));
    this.light = daylight(this.scene, s, touch ? 45 : 60);
    // the Earth, four times the size of our Moon in the sky, where it stood over this site
    const earth = new THREE.Mesh(new THREE.SphereGeometry(6500, 48, 32), new THREE.MeshStandardMaterial({ map: new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/earth_day.jpg`, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; }), roughness: 0.8, envMapIntensity: 0 }));
    const [az, el] = site.earth;
    earth.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(390_000);
    this.scene.add(earth);

    this.pos.set(0, this.ground.height(0, 0) + 150, 0);
    this.ring = new Footprint(this.ground, LEG + 0.6);
    this.scene.add(this.ring.mesh);
    this.flame = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 2.4, 9, 32, 16, true), flameMaterial());
    this.flame.position.y = -4.1;
    this.ship.add(this.flame);
    this.dust = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), dustMaterial());
    this.dust.renderOrder = 4;
    this.scene.add(this.dust);
    void loadModel("lm").then((m) => {
      const lm = m.clone();
      lm.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
      const b = new THREE.Box3().setFromObject(lm), k = 7 / (b.max.y - b.min.y);
      lm.scale.setScalar(k);
      lm.position.y = -b.min.y * k;
      this.ship.add(lm);
    });

    this.ui = new GameUi(host.root, "Высадка на Луну", host.exit);
    this.ui.gauge("alt", "Высота", "м");
    this.ui.gauge("down", "Снижение", "м/с");
    this.ui.gauge("side", "Вбок", "м/с");
    this.ui.gauge("fuel", "Топливо", "с");
    this.ui.addStick(manual ? "Наклон" : "Полёт");
    this.ui.button("<b>▲</b><span>Медленнее</span>", () => this.setRate(-0.5), "KeyR");
    this.ui.button("<b>▼</b><span>Быстрее вниз</span>", () => this.setRate(0.5), "KeyF");
    this.ui.say(site.hint, 7);
    this.look.copy(this.pos);
  }

  private setRate(d: number): void {
    if (this.phase !== "fly") return;
    this.rate = THREE.MathUtils.clamp(Math.round((this.rate + d) * 2) / 2, -3, 8);
    const v = Math.abs(this.rate).toFixed(1).replace(".", ",").replace(",0", "");
    this.ui.say(this.rate > 0 ? `Компьютер держит снижение ${v} м/с` : this.rate < 0 ? `Набираем высоту, ${v} м/с` : "Висим на месте", 1.6);
  }
  private once(id: string, text: string, state: "" | "bad" | "good" = ""): void {
    if (!this.told.has(id)) { this.told.add(id); this.ui.say(text, 4, state); }
  }

  step(dt: number): void {
    this.t += dt;
    this.ui.poll();
    const { x: sx, y: sy } = this.ui.stick;
    const groundY = this.ground.height(this.pos.x, this.pos.z), alt = this.pos.y - groundY;
    const n = this.ground.normal(this.pos.x, this.pos.z, LEG);

    if (this.phase === "fly") {
      // forward is -z, turned with the camera; the computer turns wishes into gentle tilts
      const max = 0.35;
      let fwd = sy * max, right = sx * max;
      if (!this.manual) {
        const top = THREE.MathUtils.clamp(3 + alt * 0.12, 3, 16);
        fwd = THREE.MathUtils.clamp((sy * top + this.vel.z) * 0.16, -max, max);
        right = THREE.MathUtils.clamp((sx * top - this.vel.x) * 0.16, -max, max);
      }
      const k = 1 - Math.exp(-dt * 2.6);
      this.tilt.x += (fwd - this.tilt.x) * k;
      this.tilt.y += (right - this.tilt.y) * k;
      const upY = Math.cos(this.tilt.x) * Math.cos(this.tilt.y);
      const want = THREE.MathUtils.clamp((G + (-this.rate - this.vel.y) * 0.9) / upY, 0.35, 3.3);
      const a = this.fuel > 0 ? want : 0;
      this.thrust += (a - this.thrust) * (1 - Math.exp(-dt * 6));
      this.fuel = Math.max(0, this.fuel - (dt * this.thrust) / G);
      this.vel.x += Math.sin(this.tilt.y) * this.thrust * dt;
      this.vel.z -= Math.sin(this.tilt.x) * this.thrust * dt;
      this.vel.y += (this.thrust * upY - G) * dt;
      this.pos.addScaledVector(this.vel, dt);
      const lim = this.ground.spec.half * 0.8;
      if (Math.abs(this.pos.x) > lim || Math.abs(this.pos.z) > lim) {
        this.pos.x = THREE.MathUtils.clamp(this.pos.x, -lim, lim);
        this.pos.z = THREE.MathUtils.clamp(this.pos.z, -lim, lim);
        this.vel.x = this.vel.z = 0;
        this.once("edge", "Дальше лететь нельзя: разворачивайся.");
      }
      if (this.fuel < 60) this.once("60", "Хьюстон: 60 секунд топлива.");
      if (this.fuel < 30) this.once("30", "Хьюстон: 30 секунд!", "bad");
      if (this.fuel <= 0) this.once("0", "Топливо кончилось!", "bad");
      if (alt < 40 && this.rate > 2) this.once("slow", "Уже низко: сбавь скорость снижения.");
      if (alt < 14) this.once("dust", "Двигатель поднимает пыль. Держи ровно.");
      // touch: the lowest pad reaches the ground
      const sink = LEG * Math.sin(Math.acos(n.y)) * 0.5;
      if (this.pos.y <= this.ground.height(this.pos.x, this.pos.z) + sink) this.touchdown(n);
    } else {
      this.thrust *= Math.exp(-dt * 5);
      const up = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      this.ship.quaternion.slerp(up, 1 - Math.exp(-dt * 5));
      this.pos.y += (groundY - 0.12 - this.pos.y) * (1 - Math.exp(-dt * 5));
      this.vel.set(0, 0, 0);
      if (this.phase === "down" && this.t - this.downAt > 3.2) { this.phase = "over"; this.showResult(); }
    }

    if (this.phase === "fly") this.ship.quaternion.setFromEuler(new THREE.Euler(-this.tilt.x, 0, -this.tilt.y));
    this.ship.position.copy(this.pos);
    this.light(new THREE.Vector3(this.pos.x, groundY, this.pos.z - alt * 0.6), 60 + alt * 1.7);

    // engine, dust, sound
    const power = this.thrust / 3.3;
    this.flame.visible = power > 0.02;
    this.flame.material.uniforms.uPower.value = power;
    this.flame.material.uniforms.uTime.value = this.t;
    const blow = THREE.MathUtils.clamp(1 - alt / 26, 0, 1) * Math.min(1, power * 2.2);
    this.dust.visible = blow > 0.01;
    this.dust.position.set(this.pos.x, groundY + 0.5, this.pos.z);
    this.dust.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    this.dust.scale.setScalar(26 + 40 * blow);
    this.dust.material.uniforms.uPower.value = blow;
    this.dust.material.uniforms.uTime.value = this.t;
    this.host.rumble(this.phase === "fly" || power > 0.03 ? 0.25 + power * 0.75 : 0);

    // gauges
    const side = Math.hypot(this.vel.x, this.vel.z), down = -this.vel.y;
    const f = (x: number) => x.toFixed(1).replace(".", ",").replace("-0,0", "0,0");
    this.ui.set("alt", String(Math.max(0, Math.round(alt))));
    this.ui.set("down", f(down), alt < 60 && down > 3 ? "bad" : down <= 1.5 ? "good" : "");
    this.ui.set("side", side >= 9.95 ? String(Math.round(side)) : f(side), alt < 40 ? (side < 1.2 ? "good" : side > 3 ? "bad" : "warn") : "");
    this.ui.set("fuel", String(Math.ceil(this.fuel)), this.fuel < 30 ? "bad" : this.fuel < 60 ? "warn" : "");
    this.ring.mesh.visible = this.phase === "fly";
    if (this.phase === "fly") this.ring.place(this.pos.x, this.pos.z, !this.ground.check(this.pos.x, this.pos.z, LEG, 11, 0.7));

    // camera: behind and above, looking further ahead while high
    const calm = this.phase !== "fly";
    if (calm) this.yaw += dt * 0.12;
    const back = calm ? 21 : 20 + Math.min(34, alt * 0.22), high = calm ? 6.5 : 8 + Math.min(16, alt * 0.12);
    const wish = new THREE.Vector3(this.pos.x + Math.sin(this.yaw) * back, this.pos.y + high, this.pos.z + Math.cos(this.yaw) * back);
    wish.y = Math.max(wish.y, this.ground.height(wish.x, wish.z) + 2);
    if (this.t < dt * 1.5) this.camera.position.copy(wish);
    this.camera.position.lerp(wish, 1 - Math.exp(-dt * (calm ? 1.5 : 5)));
    const aim = new THREE.Vector3(this.pos.x, this.pos.y + 2 - (calm ? 0 : Math.min(16, alt * 0.12)), this.pos.z - (calm ? 0 : Math.min(26, alt * 0.3)));
    this.look.lerp(aim, 1 - Math.exp(-dt * 6));
    this.camera.lookAt(this.look);
  }

  private result = { speed: 0, side: 0, why: "" as "" | "hard" | "side" | "slope" | "rocks", fuel: 0 };
  private touchdown(n: THREE.Vector3): void {
    const speed = -this.vel.y, side = Math.hypot(this.vel.x, this.vel.z);
    const bad = this.ground.check(this.pos.x, this.pos.z, LEG, 13, 0.75);
    this.result = { speed, side, fuel: this.fuel, why: speed > 3.05 ? "hard" : side > 2 ? "side" : bad };
    this.phase = "down";
    this.downAt = this.t;
    this.host.thud(Math.min(0.8, 0.15 + speed * 0.12));
    if (this.result.why) this.ui.say("Опоры не выдержали.", 3, "bad");
    else {
      this.ui.say("Контакт! Двигатель стоп. Есть посадка!", 3, "good");
      this.onResult(speed);
    }
    if (this.result.why === "rocks" || this.result.why === "slope") this.ship.rotation.z += 0.25;
    void n;
  }

  private showResult(): void {
    const r = this.result, f = (x: number) => x.toFixed(1).replace(".", ",");
    const again: [string, () => void] = ["Ещё раз", this.again];
    if (r.why) {
      const why = { hard: `Удар ${f(r.speed)} м/с, а опоры рассчитаны на 3. Ближе к земле снижайся на 1 м/с.`, side: `Корабль нёсся вбок ${f(r.side)} м/с и опрокинулся. Перед касанием останови его.`, slope: "Склон слишком крутой, корабль наклонился. Садись, когда кольцо зелёное.", rocks: "Опора попала на валун. Садись, когда кольцо зелёное." }[r.why];
      this.ui.finish(`<h2>Посадка не удалась</h2><p>${why}</p><p class="secondary small">Армстронг учился садиться на летающем стенде. Однажды стенд вышел из-под контроля, и он едва успел катапультироваться.</p>`, [again, ["Другое место", this.host.exit]]);
      return;
    }
    // the crew comes out
    void loadModel("astronaut").then((m) => {
      for (const [x, z, a] of [[4.6, 7.5, 0.4], [-5.5, 8.5, -0.5]]) {
        const p = m.clone();
        const b = new THREE.Box3().setFromObject(p), k = 1.95 / (b.max.y - b.min.y);
        p.scale.setScalar(k);
        const h = new THREE.Group().add(p);
        p.position.y = -b.min.y * k;
        p.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
        const wx = this.pos.x + x, wz = this.pos.z + z;
        h.position.set(wx, this.ground.height(wx, wz), wz);
        h.rotation.y = a;
        this.extra.add(h);
      }
    });
    const how = r.speed < 0.8 ? "Мягче, чем у многих «Аполлонов»!" : r.speed < 1.6 ? "Отличная посадка." : "Жёстко, но корабль цел.";
    this.ui.finish(`<h2>Есть посадка!</h2><p>${how}</p><div class="tiles"><div class="tile"><span>Касание</span><b>${f(r.speed)} м/с</b></div><div class="tile"><span>Вбок</span><b>${f(r.side)} м/с</b></div><div class="tile"><span>Топливо</span><b>${Math.ceil(r.fuel)} с</b></div></div><p class="secondary small">«Орёл» Армстронга и Олдрина коснулся Луны на скорости около 0,5\u00a0м/с. Самой жёсткой была посадка «Аполлона-15»: около 2\u00a0м/с.</p>`, [again, ["Другое место", this.host.exit]]);
  }

  dispose(): void {
    this.host.rumble(0);
    this.ui.dispose();
    this.ground.dispose();
  }
}

const HEAD_V = "#include <common>\n#include <logdepthbuf_pars_vertex>";
const HEAD_F = "#include <common>\n#include <logdepthbuf_pars_fragment>";
const N2 = /* glsl */ `
float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1,0)), f.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), f.x), f.y); }`;

/** Hypergolic exhaust in vacuum: nearly invisible, a faint warm haze below the bell. */
export function flameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uPower: { value: 0 }, uTime: { value: 0 } },
    vertexShader: `${HEAD_V}
varying vec2 vUv; varying float vE;
void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vE = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `${HEAD_F}
uniform float uPower, uTime; varying vec2 vUv; varying float vE;${N2}
void main() {
#include <logdepthbuf_fragment>
  float down = 1.0 - vUv.y, f = pow(1.0 - down, 2.2) * smoothstep(0.0, 0.9, vE) * (0.7 + 0.6 * n2(vec2(vUv.x * 16.0, down * 6.0 - uTime * 18.0)));
  gl_FragColor = vec4(mix(vec3(1.0, 0.55, 0.25), vec3(1.0, 0.93, 0.85), pow(1.0 - down, 4.0)) * f * uPower * 1.1, f * uPower);
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

/** Dust racing outwards along the ground in straight streaks: no air, so it never billows. */
export function dustMaterial(color = new THREE.Color(0.6, 0.575, 0.54)): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uPower: { value: 0 }, uTime: { value: 0 }, uColor: { value: color } },
    vertexShader: `${HEAD_V}
varying vec2 vP;
void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `${HEAD_F}
uniform float uPower, uTime; uniform vec3 uColor; varying vec2 vP;${N2}
void main() {
#include <logdepthbuf_fragment>
  float r = length(vP), a = atan(vP.y, vP.x);
  float s = n2(vec2(a * 26.0, r * 5.0 - uTime * 5.5)) * 0.6 + n2(vec2(a * 70.0 + 9.0, r * 9.0 - uTime * 9.0)) * 0.4;
  float f = smoothstep(0.03, 0.16, r) * pow(1.0 - r, 1.5) * smoothstep(0.3, 0.8, s) * uPower;
  gl_FragColor = vec4(uColor, f * 0.75);
  #include <colorspace_fragment>
}`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}
