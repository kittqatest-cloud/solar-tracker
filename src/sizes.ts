// "Who is bigger": the Moon, the planets and the Sun side by side at one scale. Each step brings in
// the next larger world; under those wider than the Earth lies a row of Earths to count.
import * as THREE from "three";
import { createEarth, type Earth } from "./earth";
import { createGlobe, globeCount, trimGlobes, updateGlobes } from "./globe";
import { DEG } from "./orbit";
import { Game, GameHost, GameUi } from "./stage";
import { createSunVisual, type SunVisual } from "./sun";
import { globeOptions, tex } from "./visuals";

export interface World { id: string; name: string; r: number; tilt: number; text: string } // r in thousands of km
export const WORLDS: World[] = [
  { id: "moon", name: "Луна", r: 1.7374, tilt: 6, text: "Поперёк неё 3475 км. Это чуть дальше, чем от Киева до Лиссабона." },
  { id: "mercury", name: "Меркурий", r: 2.4397, tilt: 0, text: "Самая маленькая планета: всего в 1,4 раза шире Луны." },
  { id: "mars", name: "Марс", r: 3.3895, tilt: 25, text: "Почти вдвое уже Земли. Зато суши на нём почти столько же, ведь океанов нет." },
  { id: "venus", name: "Венера", r: 6.0518, tilt: 3, text: "Почти близнец Земли: уже её всего на 640 км." },
  { id: "earth", name: "Земля", r: 6.371, tilt: 23, text: "Наш дом: 12 742 км в поперечнике. Самая большая из каменистых планет." },
  { id: "neptune", name: "Нептун", r: 24.622, tilt: 28, text: "Дальше идут великаны. Поперёк Нептуна встают почти четыре Земли." },
  { id: "uranus", name: "Уран", r: 25.362, tilt: 98, text: "Четыре Земли в ряд. Чуть шире Нептуна, но легче его." },
  { id: "saturn", name: "Сатурн", r: 58.232, tilt: 27, text: "Девять Земель в ряд. А вместе с кольцами больше двадцати!" },
  { id: "jupiter", name: "Юпитер", r: 69.911, tilt: 3, text: "Царь планет: одиннадцать Земель в ряд. Внутрь поместилось бы около 1300." },
  { id: "sun", name: "Солнце", r: 695.7, tilt: 7, text: "109 Земель в ряд, а внутрь вошло бы больше миллиона. Все планеты рядом с ним просто крошки." },
];
const EARTH_R = 6.371;
/** Where each stands: the Sun at zero, the smaller ones to its left. */
export function places(list = WORLDS): number[] {
  const x: number[] = [];
  let edge = 0;
  for (let k = list.length - 1; k >= 0; k--) {
    const w = list[k], half = w.id === "saturn" ? w.r * 2.42 : w.r;
    x[k] = k === list.length - 1 ? 0 : edge - half - 0.35 * w.r;
    edge = x[k] - half - 0.1 * w.r;
  }
  return x;
}

export class Sizes implements Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 1e5);
  private ui: GameUi;
  private box = document.createElement("div");
  private at = places();
  private step_ = 0;
  private bodies: THREE.Object3D[] = [];
  private earth!: Earth;
  private sun!: SunVisual;
  private row: THREE.InstancedMesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private first = globeCount();
  private eye = { x: 0, y: 0, d: 10 };
  private zoom = 1;
  private t = 0;
  private off: (() => void)[] = [];

  constructor(private host: GameHost, private seen: () => void) {
    const sky = tex("milkyway.jpg"), light = new THREE.Vector3(-0.55, 0.38, 0.8).normalize();
    sky.mapping = THREE.EquirectangularReflectionMapping;
    this.scene.background = sky;
    this.scene.backgroundIntensity = 0.1;
    WORLDS.forEach((w, k) => {
      const holder = new THREE.Group(), spin = new THREE.Group();
      holder.position.x = this.at[k];
      holder.rotation.set(w.id === "saturn" ? 0.32 : 0.12, 0, -w.tilt * DEG);
      holder.add(spin);
      this.scene.add(holder);
      this.bodies.push(spin);
      if (w.id === "sun") {
        this.sun = createSunVisual(w.r);
        this.scene.add(this.sun.mesh, this.sun.halo);
      } else if (w.id === "earth") {
        this.earth = createEarth(w.r, tex);
        this.earth.setSun(light);
        spin.add(this.earth.body);
      } else createGlobe(spin, w.r, { ...(w.id === "moon" ? { map: tex("moon.jpg") } : globeOptions(w.id)), lit: light });
    });
    this.row = new THREE.InstancedMesh(new THREE.SphereGeometry(EARTH_R, 24, 16), new THREE.MeshStandardMaterial({ map: tex("earth_day.jpg"), roughness: 0.9 }), 109);
    this.row.frustumCulled = false;
    const lamp = new THREE.DirectionalLight(0xffffff, 3.2);
    lamp.position.copy(light);
    this.scene.add(this.row, lamp, lamp.target, new THREE.AmbientLight(0xffffff, 1.1));

    this.ui = new GameUi(host.root, "Сравнение размеров", host.exit);
    this.box.className = "g-hunt g-sizes";
    this.box.innerHTML = `<div class="sz-list">${WORLDS.map((w, k) => `<button data-k="${k}" aria-label="${w.name}" title="${w.name}"><img src="${import.meta.env.BASE_URL}textures/orbs/${w.id}.webp" alt="" /></button>`).join("")}</div>
      <h2></h2><p></p><div class="actions"><button class="ghost" data-go="-1">Назад</button><button data-go="1">Дальше</button></div>`;
    this.ui.el.appendChild(this.box);
    this.box.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("button");
      if (b?.dataset.k) this.go(Number(b.dataset.k));
      else if (b?.dataset.go) { if (this.step_ + Number(b.dataset.go) >= WORLDS.length) host.exit(); else this.go(this.step_ + Number(b.dataset.go)); }
    });
    this.bindZoom();
    this.go(0);
    this.eye = this.goal();
  }

  private go(k: number): void {
    this.step_ = THREE.MathUtils.clamp(k, 0, WORLDS.length - 1);
    this.zoom = 1;
    const w = WORLDS[this.step_], n = Math.round(w.r / EARTH_R), last = this.step_ === WORLDS.length - 1;
    this.box.querySelector("h2")!.textContent = w.name;
    this.box.querySelector("p")!.textContent = w.text;
    this.box.querySelectorAll<HTMLElement>("[data-k]").forEach((b) => b.classList.toggle("on", Number(b.dataset.k) === this.step_));
    this.box.querySelector<HTMLButtonElement>("[data-go='-1']")!.disabled = !this.step_;
    this.box.querySelector("[data-go='1']")!.textContent = last ? "Готово" : "Дальше";
    this.row.count = n > 1 ? n : 0;
    const m = new THREE.Matrix4().makeRotationZ(-0.4);
    for (let i = 0; i < this.row.count; i++) this.row.setMatrixAt(i, m.setPosition(this.at[this.step_] + (i - (n - 1) / 2) * 2 * EARTH_R, this.rowY(w), 0));
    this.row.instanceMatrix.needsUpdate = true;
    if (last) this.seen();
  }
  private rowY(w: World): number { return -w.r * 1.06 - EARTH_R * 1.5; }

  /** A view that holds this world, its row of Earths and the smaller neighbour. */
  private goal(): { x: number; y: number; d: number } {
    const k = this.step_, w = WORLDS[k], free = THREE.MathUtils.clamp(this.box.getBoundingClientRect().top / window.innerHeight, 0.35, 1);
    const wide = w.id === "saturn" ? w.r * 2.42 : w.r, right = this.at[k] + wide, left = k ? this.at[k - 1] - WORLDS[k - 1].r * (WORLDS[k - 1].id === "saturn" ? 2.42 : 1) : this.at[k] - w.r;
    const top = w.r, low = this.row.count ? this.rowY(w) - EARTH_R : -w.r, tan = Math.tan((this.camera.fov * DEG) / 2);
    const d = Math.max((right - left) / 2 / (tan * this.camera.aspect * 0.92), (top - low) / 2 / (tan * free * 0.8)) * this.zoom + w.r * 0.35;
    return { x: (left + right) / 2, y: (top + low) / 2 - (1 - free) * tan * d, d };
  }

  private bindZoom(): void {
    const el = this.host.root, ids = new Map<number, { x: number; y: number }>();
    const z = (k: number) => { this.zoom = THREE.MathUtils.clamp(this.zoom * k, 0.45, 6); };
    const own = (e: globalThis.Event) => !!(e.target as HTMLElement).closest?.(".g-hunt, button");
    const down = (e: PointerEvent) => { if (!own(e)) ids.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
    const move = (e: PointerEvent) => {
      const p = ids.get(e.pointerId), o = [...ids.entries()].find(([i]) => i !== e.pointerId)?.[1];
      if (!p) return;
      if (o) z(Math.hypot(p.x - o.x, p.y - o.y) / Math.max(20, Math.hypot(e.clientX - o.x, e.clientY - o.y)));
      ids.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent) => { ids.delete(e.pointerId); };
    const wheel = (e: WheelEvent) => { if (!own(e)) z(Math.exp(e.deltaY * 0.001)); };
    const key = (e: KeyboardEvent) => { if (e.code === "ArrowRight") this.go(this.step_ + 1); if (e.code === "ArrowLeft") this.go(this.step_ - 1); };
    el.addEventListener("pointerdown", down);
    el.addEventListener("wheel", wheel, { passive: true });
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("keydown", key);
    this.off.push(() => { el.removeEventListener("pointerdown", down); el.removeEventListener("wheel", wheel); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); window.removeEventListener("keydown", key); });
  }

  step(dt: number, now: number): void {
    this.ui.poll();
    this.t += dt;
    const g = this.goal(), k = 1 - Math.exp(-dt * 2.6), e = this.eye;
    e.x += (g.x - e.x) * k;
    e.y += (g.y - e.y) * k;
    e.d *= (g.d / e.d) ** k;
    this.camera.position.set(e.x, e.y, e.d);
    this.camera.rotation.set(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.bodies.forEach((b, i) => { b.rotation.y = this.t * 0.12 + i; });
    const view = window.innerHeight * (this.host.renderer?.getPixelRatio?.() ?? 1);
    updateGlobes(this.camera, view, this.t, this.first);
    this.earth.update(this.camera, view, now);
    this.sun.update(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, this.t * 0.03, -0.12)), this.camera, this.t);
    // the Sun stays out of the picture until its turn, or its glow would flood the planets
    this.sun.mesh.visible = e.d > 460;
    if (!this.sun.mesh.visible) this.sun.halo.visible = false;
  }

  dispose(): void {
    for (const f of this.off) f();
    trimGlobes(this.first);
    this.ui.dispose();
  }
}
