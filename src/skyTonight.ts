// "The sky tonight": the real sky over your city. Drag to look around, move the time through the
// night, tap a planet in the list and the view turns to it.
import * as THREE from "three";
import { FIGURES, NAMED } from "./figures";
import { mulberry32 } from "./noise";
import { DEG, type Vec3 } from "./orbit";
import type { Omm } from "./satellites";
import { CITIES, height, local, lookAt, moonPhase, type Night, night, type Pass, passes, type Place, type Sight, sights, type SkyId, type Spot, wind } from "./skyMath";
import { Game, GameHost, GameUi } from "./stage";
import { tex } from "./visuals";

const R = 100;
export const SKY_NAMES: Record<string, string> = { sun: "Солнце", moon: "Луна", mercury: "Меркурий", venus: "Венера", mars: "Марс", jupiter: "Юпитер", saturn: "Сатурн", uranus: "Уран", neptune: "Нептун" };
const TINT: Record<string, string> = { mercury: "#d8cfc4", venus: "#fff8e6", mars: "#ff9a62", jupiter: "#ffeccb", saturn: "#ffe0a0", uranus: "#b5eef0", neptune: "#8fb4ff" };
const TELL: Record<string, string> = {
  moon: "", venus: "Самая яркая точка на небе. Не мерцает, светит ровно и бело.", jupiter: "Очень яркий, светит ровно. В бинокль рядом видны до четырёх его лун.", saturn: "Ровная желтоватая «звезда». Кольца видно в небольшой телескоп.", mars: "Ровная рыжеватая точка.", mercury: "Виден недолго и низко, в сумерках.", uranus: "Нужен бинокль: слабая зеленоватая точка.", neptune: "Без телескопа не увидеть.",
};

/** The chosen place stays on this device only. */
export function savedPlace(guess: () => Place): Place {
  try {
    const p = JSON.parse(localStorage.getItem("skyPlace") ?? "null") as Place | null;
    if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) return p;
  } catch { /* a broken record: guess again */ }
  return guess();
}
const date = (jd: number) => new Date((jd - 2_440_587.5) * 86_400_000);
export const clock = (jd: number, place: Place) => new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: place.tz }).format(date(jd));
export const day = (jd: number, place: Place) => new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: place.tz }).format(date(jd));

const toScene = (s: Spot, r = R) => new THREE.Vector3(Math.sin(s.az * DEG) * Math.cos(s.alt * DEG), Math.sin(s.alt * DEG), -Math.cos(s.az * DEG) * Math.cos(s.alt * DEG)).multiplyScalar(r);
const equator = (ra: number, dec: number): Vec3 => [Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG)];

export class SkyTonight implements Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 1000);
  private ui: GameUi;
  private place: Place;
  private n: Night | null = null;
  private jd = 0;
  private list: Sight[] = [];
  private flights: Pass[] = [];
  private picked = "";
  private yaw = 180;
  private pitch = 25;
  private goal: Spot | null = null;
  private stars = new THREE.Group(); // equatorial frame, turned to the place and time
  private dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private dust: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private planets = new Map<string, { dot: THREE.Sprite; tag: THREE.Sprite }>();
  private moonAt = -1;
  private track: THREE.Line | null = null;
  private iss: { dot: THREE.Sprite; tag: THREE.Sprite };
  private box = document.createElement("div");
  private slider = document.createElement("input");
  private off: (() => void)[] = [];

  constructor(private host: GameHost, starList: number[][], private station: Omm | null, place: Place, private fly: (id: string) => void) {
    this.place = place;
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(R * 4, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { uSun: { value: new THREE.Vector3() }, uAlt: { value: -20 } },
      vertexShader: "#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);\n#include <logdepthbuf_vertex>\n}",
      fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vD; uniform vec3 uSun; uniform float uAlt;
void main() {
#include <logdepthbuf_fragment>
  vec3 d = normalize(vD); float h = max(0., d.y), near = max(0., dot(normalize(d.xz + 1e-4), normalize(uSun.xz + 1e-4)));
  float dusk = smoothstep(-17., -1., uAlt), day = smoothstep(-7., 1., uAlt);
  vec3 c = mix(vec3(.010, .017, .038), vec3(.003, .006, .018), smoothstep(0., .6, h));
  c += dusk * exp(-h * 5.5) * (.18 + .82 * near * near) * mix(vec3(.30, .14, .09), vec3(.95, .42, .16), day) * .8;
  c += dusk * exp(-h * 1.6) * vec3(.05, .10, .20) * (.6 + .4 * near);
  c += day * mix(vec3(.16, .24, .36), vec3(.05, .11, .25), smoothstep(0., .8, h));
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }));
    this.dome.renderOrder = -10;
    const glow = tex("milkyway.jpg");
    this.dust = new THREE.Mesh(new THREE.SphereGeometry(R * 3.6, 48, 32), new THREE.MeshBasicMaterial({ map: glow, side: THREE.BackSide, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
    this.dust.renderOrder = -9;
    this.points = starPoints(starList.filter((s) => s[2] > 0.004));
    this.stars.matrixAutoUpdate = false;
    this.stars.add(this.dust, this.points);
    this.drawFigures();
    this.scene.add(this.dome, this.stars, land());

    for (let k = 0; k < 8; k++) {
      const t = text(["С", "СВ", "В", "ЮВ", "Ю", "ЮЗ", "З", "СЗ"][k], k % 2 ? "#8fa3c4" : "#ffffff", k % 2 ? 3.4 : 5);
      t.position.copy(toScene({ az: k * 45, alt: -3.6 }));
      this.scene.add(t);
    }
    for (const id of Object.keys(SKY_NAMES)) {
      const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: id === "moon" || id === "sun" ? blob("#fff6dd") : blob(TINT[id]), transparent: true, depthWrite: false, depthTest: false }));
      const tag = text(SKY_NAMES[id], "#ffd9a0", 3.6);
      this.planets.set(id, { dot, tag });
      this.scene.add(dot, tag);
    }
    this.iss = { dot: new THREE.Sprite(new THREE.SpriteMaterial({ map: blob("#ffffff"), transparent: true, depthTest: false })), tag: text("МКС", "#9fe0ff", 3.6) };
    this.iss.dot.scale.setScalar(5);
    this.scene.add(this.iss.dot, this.iss.tag);

    this.ui = new GameUi(host.root, "Небо сегодня", host.exit);
    this.box.className = "g-hunt g-sky";
    this.ui.el.appendChild(this.box);
    this.bindLook();
    this.settle();
  }

  // ---------- place and night ----------
  private settle(): void {
    const now = Date.now() / 86_400_000 + 2_440_587.5;
    this.n = night(this.place, now);
    if (this.n) {
      this.list = sights(this.place, this.n);
      this.jd = now > this.n.set && now < this.n.rise ? now : Math.min(this.n.from + 0.5 / 24, (this.n.from + this.n.to) / 2);
      this.flights = this.station ? passes(this.station, this.place, Math.max(now, this.n.set - 0.02), 7, 4) : [];
    } else {
      this.list = [];
      this.flights = [];
      this.jd = now;
    }
    this.panel();
    const first = this.list.find((x) => x.when === "вечером") ?? this.list[0];
    if (first) this.pick(first.id, false);
    else this.dropTrack();
    this.turn();
  }

  private panel(): void {
    const known = CITIES.some((c) => c.name === this.place.name);
    this.box.innerHTML = `<div class="sky-top"><select aria-label="Город">${known ? "" : `<option>${this.place.name}</option>`}${CITIES.map((c) => `<option${c.name === this.place.name ? " selected" : ""}>${c.name}</option>`).join("")}</select>
      <button class="ghost sky-here" title="Определить место по телефону" aria-label="Определить место"><svg viewBox="0 0 16 16" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="4.3"/><circle cx="8" cy="8" r="1" fill="currentColor"/><path d="M8 .8v3M8 12.200v3M.8 8h3M12.200 8h3"/></svg></button><output></output></div>
      <div class="chips"></div><p></p>`;
    const sel = this.box.querySelector("select")!;
    sel.addEventListener("change", () => { const c = CITIES.find((x) => x.name === sel.value); if (c) this.move(c); });
    this.box.querySelector(".sky-here")!.addEventListener("click", () => this.locate());
    if (this.n) {
      Object.assign(this.slider, { type: "range", min: String(this.n.set), max: String(this.n.rise), step: "0.0007" });
      this.slider.value = String(this.jd);
      this.slider.setAttribute("aria-label", "Время ночи");
      this.slider.oninput = () => { this.jd = Number(this.slider.value); this.turn(); };
      this.box.querySelector(".sky-top")!.after(this.slider);
    }
    const chips = this.box.querySelector(".chips")!;
    for (const s of this.list) if (s.mag < 5) chips.appendChild(this.chip(s.id, SKY_NAMES[s.id]));
    if (this.flights.length) chips.appendChild(this.chip("iss", "МКС"));
    if (!this.n) this.box.querySelector("p")!.textContent = "Сейчас здесь нет настоящей ночи или Солнце совсем не восходит. Выбери другой город.";
  }
  private chip(id: string, name: string): HTMLButtonElement {
    const b = document.createElement("button");
    b.dataset.id = id;
    b.textContent = name;
    b.addEventListener("click", () => this.pick(id, true));
    return b;
  }
  private move(p: Place): void {
    this.place = p;
    localStorage.setItem("skyPlace", JSON.stringify(p));
    this.settle();
  }
  private locate(): void {
    if (!navigator.geolocation) { this.ui.say("Телефон не умеет определять место. Выбери город из списка.", 4, "bad"); return; }
    this.ui.say("Определяю место. Оно останется только на этом устройстве.", 5);
    navigator.geolocation.getCurrentPosition(
      (g) => { this.ui.say("Готово: небо точно над тобой.", 3, "good"); this.move({ name: "Моё место", lat: g.coords.latitude, lon: g.coords.longitude }); },
      () => this.ui.say("Место определить не вышло. Выбери город из списка.", 4, "bad"),
      { maximumAge: 3_600_000, timeout: 12_000 },
    );
  }

  /** Turn to an object and say where to look for it. */
  private pick(id: string, byHand: boolean): void {
    this.picked = id;
    for (const b of this.box.querySelectorAll<HTMLElement>("[data-id]")) b.classList.toggle("on", b.dataset.id === id);
    const p = this.box.querySelector("p")!, t = (jd: number) => clock(jd, this.place);
    this.dropTrack();
    if (id === "iss") {
      const f = this.flights[0], a = f.path[0].at, b = f.path[f.path.length - 1].at, top = f.path.find((x) => x.t === f.top)!.at;
      const today = this.n && f.from < this.n.rise;
      p.innerHTML = `<b>МКС пролетит ${day(f.from, this.place)} в ${t(f.from)}</b>${a.alt > 13 ? "Выйдет из тени Земли" : "Появится"} на ${wind(a.az)}, поднимется ${height(top.alt)} (${Math.round(top.alt)}°) и через ${Math.max(1, Math.round((f.to - f.from) * 1440))} мин ${f.fades ? "погаснет в тени Земли" : "уйдёт"} на ${wind(b.az)}. Яркая точка, летит ровно и не мигает. Время с точностью около минуты.${this.flights.length > 1 ? ` Потом: ${this.flights.slice(1).map((x) => `${day(x.from, this.place)} в ${t(x.from)}`).join(", ")}.` : ""}`;
      this.track = new THREE.Line(new THREE.BufferGeometry().setFromPoints(f.path.map((x) => toScene(x.at, R * 0.97))), new THREE.LineBasicMaterial({ color: 0x9fe0ff, transparent: true, opacity: 0.8, depthTest: false }));
      this.scene.add(this.track);
      if (today) { this.jd = f.top; this.slider.value = String(this.jd); }
      this.goal = top;
    } else {
      const s = this.list.find((x) => x.id === id)!;
      if (byHand || lookAt(s.id, this.place, this.jd).alt < 5) { this.jd = s.best; this.slider.value = String(this.jd); }
      const now = lookAt(s.id, this.place, this.jd), phase = id === "moon" ? moonPhase(this.jd) : null;
      p.innerHTML = `<b>${SKY_NAMES[id]}: ищи на ${wind(now.az)}, ${height(now.alt)}</b>${phase ? `Сейчас ${phase.name}, освещено ${Math.round(phase.lit * 100)}%.` : TELL[id]} Видно с ${t(s.from)} до ${t(s.to)}. <button class="link">Слетать туда</button>`;
      p.querySelector("button")!.addEventListener("click", () => this.fly(id));
      this.goal = now;
    }
    this.turn();
  }
  private dropTrack(): void {
    if (!this.track) return;
    this.scene.remove(this.track);
    this.track.geometry.dispose();
    (this.track.material as THREE.Material).dispose();
    this.track = null;
  }

  // ---------- the sky at the chosen moment ----------
  private turn(): void {
    const jd = this.jd, place = this.place, unit = (v: Vec3) => { const e = local(v, place, jd); return new THREE.Vector3(e[0], e[2], -e[1]); };
    this.stars.matrix.makeBasis(unit([1, 0, 0]), unit([0, 1, 0]), unit([0, 0, 1]));
    this.stars.matrixWorldNeedsUpdate = true;
    const sun = lookAt("sun", place, jd), dark = 1 - THREE.MathUtils.smoothstep(sun.alt, -14, -3);
    this.dome.material.uniforms.uSun.value.copy(toScene(sun, 1));
    this.dome.material.uniforms.uAlt.value = sun.alt;
    this.dust.material.color.setScalar(0.9 * dark);
    this.points.material.uniforms.uDark.value = 0.12 + 0.88 * dark;
    for (const [id, { dot, tag }] of this.planets) {
      const s = lookAt(id as SkyId, place, jd), seen = s.alt > -1 && (id === "sun" || id === "moon" || this.list.some((x) => x.id === id && x.mag < 6.5) || sun.alt < -3);
      dot.visible = tag.visible = seen && id !== "neptune";
      if (!dot.visible) continue;
      dot.position.copy(toScene(s));
      const mag = this.list.find((x) => x.id === id)?.mag ?? 2;
      dot.scale.setScalar(id === "moon" ? 7 : id === "sun" ? 22 : THREE.MathUtils.clamp(5.2 - mag * 0.9, 2, 9));
      tag.position.copy(toScene({ az: s.az, alt: s.alt - (id === "moon" ? 5 : 3.2) }));
    }
    if (Math.abs(this.moonAt - jd) > 0.2) { // redraw the phase
      this.moonAt = jd;
      const m = this.planets.get("moon")!.dot, old = m.material.map;
      m.material.map = moonDisc(moonPhase(jd).lit);
      old?.dispose();
    }
    // the bright limb points at the Sun
    const m = this.planets.get("moon")!.dot, a = toScene(lookAt("moon", place, jd), 1), b = toScene(sun, 1);
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(a, -a.y).normalize(), right = new THREE.Vector3().crossVectors(a, up);
    m.material.rotation = Math.atan2(b.dot(up), b.dot(right));
    const f = this.flights[0], on = this.picked === "iss" && !!f;
    this.iss.dot.visible = this.iss.tag.visible = on;
    if (on) {
      const k = f.path.reduce((q, x) => (Math.abs(x.t - jd) < Math.abs(q.t - jd) ? x : q));
      this.iss.dot.position.copy(toScene(k.at));
      this.iss.tag.position.copy(toScene({ az: k.at.az, alt: k.at.alt - 3.4 }));
    }
    const o = this.box.querySelector("output");
    if (o) o.innerHTML = this.picked === "iss" && this.n && f.from > this.n.rise ? "" : `<b>${clock(jd, place)}</b>`;
  }

  private drawFigures(): void {
    const seg: number[] = [], v = (s: [number, number], r = R * 0.99) => equator(s[0], s[1]).map((x) => x * r) as Vec3;
    for (const f of FIGURES) {
      for (const l of f.lines) for (let k = 1; k < l.length; k++) seg.push(...v(f.stars[l[k - 1]]), ...v(f.stars[l[k]]));
      const mid = f.stars.reduce((a, s) => { const p = equator(...s); return [a[0] + p[0], a[1] + p[1], a[2] + p[2]] as Vec3; }, [0, 0, 0] as Vec3);
      const t = text(f.name, "#7fa0d8", 3.3);
      t.position.set(...mid).normalize().multiplyScalar(R);
      t.material.opacity = 0.8;
      this.stars.add(t);
    }
    const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(seg, 3));
    this.stars.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x5f86cc, transparent: true, opacity: 0.55, depthWrite: false })));
    const spark = blob("#eaf1ff");
    const seen = new Set<string>();
    for (const [ra, dec] of [...FIGURES.flatMap((f) => f.stars), ...NAMED.map(([, a, b]) => [a, b] as [number, number])]) {
      if (seen.has(`${ra}`)) continue;
      seen.add(`${ra}`);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: spark, transparent: true, depthWrite: false }));
      s.position.set(...v([ra, dec]));
      s.scale.setScalar(NAMED.some((n) => n[1] === ra) ? 2.5 : 1.7);
      this.stars.add(s);
    }
    for (const [name, ra, dec] of NAMED) {
      const t = text(name, "#c9d6ee", 2.7);
      t.position.set(...v([ra, dec - 2.2], R));
      this.stars.add(t);
    }
  }

  // ---------- looking around ----------
  private bindLook(): void {
    const el = this.host.root, ids = new Map<number, { x: number; y: number }>();
    const down = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest?.("button, select, input, .g-hunt, .g-card")) ids.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
    const move = (e: PointerEvent) => {
      const p = ids.get(e.pointerId);
      if (!p) return;
      const k = this.camera.fov / window.innerHeight;
      if (ids.size === 1) {
        this.goal = null;
        this.yaw -= ((e.clientX - p.x) * k) / Math.max(0.35, Math.cos(this.pitch * DEG));
        this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - p.y) * k, -8, 88);
      } else {
        const o = [...ids.entries()].find(([i]) => i !== e.pointerId)![1];
        this.zoom(Math.hypot(p.x - o.x, p.y - o.y) / Math.max(20, Math.hypot(e.clientX - o.x, e.clientY - o.y)));
      }
      ids.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent) => ids.delete(e.pointerId);
    const wheel = (e: WheelEvent) => { if (!(e.target as HTMLElement).closest?.(".g-hunt")) this.zoom(Math.exp(e.deltaY * 0.001)); };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: true });
    this.off.push(() => { el.removeEventListener("pointerdown", down); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); el.removeEventListener("wheel", wheel); });
  }
  private zoom(k: number): void {
    this.camera.fov = THREE.MathUtils.clamp(this.camera.fov * k, 18, 85);
    this.camera.updateProjectionMatrix();
  }

  step(dt: number): void {
    this.ui.poll();
    this.yaw += this.ui.stick.x * dt * 50;
    this.pitch = THREE.MathUtils.clamp(this.pitch + this.ui.stick.y * dt * 40, -8, 88);
    if (this.ui.stick.x || this.ui.stick.y) this.goal = null;
    // the panel covers the bottom, so the middle of the view is above the middle of the free part
    const free = this.box.getBoundingClientRect().top / window.innerHeight, shift = this.camera.fov * (1 - Math.min(1, free)) * 0.5;
    if (this.goal) {
      const k = 1 - Math.exp(-dt * 3.2), d = ((((this.goal.az - this.yaw) % 360) + 540) % 360) - 180;
      this.yaw += d * k;
      this.pitch += (THREE.MathUtils.clamp(this.goal.alt - shift * 0.9, -8, 85) - this.pitch) * k;
    }
    this.camera.position.set(0, 0, 0);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(toScene({ az: this.yaw, alt: this.pitch }));
    this.points.material.uniforms.uSize.value = this.host.renderer?.getPixelRatio?.() ?? 1;
  }

  dispose(): void {
    for (const f of this.off) f();
    this.dropTrack();
    this.ui.dispose();
    this.scene.traverse((o) => { if (o instanceof THREE.Sprite) { o.material.map?.dispose(); o.material.dispose(); } });
  }
}

// ---------- drawing ----------
function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** `size`: height of the letters, degrees or so. */
export function text(s: string, color: string, size: number): THREE.Sprite {
  const font = "600 44px 'Golos Text Variable', sans-serif", probe = document.createElement("canvas").getContext("2d")!;
  probe.font = font;
  const w = Math.ceil(probe.measureText(s).width) + 24;
  const t = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvas(w, 64, (g) => {
    g.font = font; g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = "#000"; g.shadowBlur = 8;
    g.fillStyle = color; g.fillText(s, w / 2, 33);
  }), transparent: true, depthTest: false, depthWrite: false }));
  t.scale.set((size * w) / 64, size, 1);
  t.renderOrder = 4;
  return t;
}
export const blob = (color: string) => canvas(96, 96, (g) => {
  const r = g.createRadialGradient(48, 48, 0, 48, 48, 48);
  r.addColorStop(0, "#fff"); r.addColorStop(0.16, color); r.addColorStop(0.24, `${color}66`); r.addColorStop(0.5, `${color}1a`); r.addColorStop(1, `${color}00`);
  g.fillStyle = r; g.fillRect(0, 0, 96, 96);
});
/** The Moon with its lit part to the right. */
const moonDisc = (lit: number) => canvas(256, 256, (g) => {
  const c = 128, q = 88, halo = g.createRadialGradient(c, c, q * 0.8, c, c, 128);
  halo.addColorStop(0, `rgba(255,246,221,${0.1 + 0.25 * lit})`); halo.addColorStop(1, "rgba(255,246,221,0)");
  g.fillStyle = halo; g.fillRect(0, 0, 256, 256);
  g.fillStyle = "#20242e"; g.beginPath(); g.arc(c, c, q, 0, 7); g.fill();
  g.save();
  g.beginPath(); g.arc(c, c, q, -Math.PI / 2, Math.PI / 2);
  g.ellipse(c, c, q * Math.abs(1 - 2 * lit), q, 0, Math.PI / 2, -Math.PI / 2, lit < 0.5);
  g.fillStyle = "#f5efdf"; g.fill(); g.clip();
  g.fillStyle = "rgba(120,118,120,.5)";
  for (const [x, y, r] of [[-22, -34, 26], [24, -30, 19], [40, 2, 15], [-46, 6, 24], [-18, 26, 17], [56, -26, 9]]) { g.beginPath(); g.arc(c + x, c + y, r, 0, 7); g.fill(); }
  g.restore();
});
function starPoints(list: number[][]): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const p: number[] = [], b: number[] = [], c: number[] = [];
  for (const [ra, dec, k, r, g, z] of list) { p.push(...equator(ra, dec).map((x) => x * R * 1.6)); b.push(k); c.push(r, g, z); }
  const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(p, 3)).setAttribute("aB", new THREE.Float32BufferAttribute(b, 1)).setAttribute("aC", new THREE.Float32BufferAttribute(c, 3));
  const pts = new THREE.Points(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uSize: { value: 1 }, uDark: { value: 1 } },
    vertexShader: "#include <common>\n#include <logdepthbuf_pars_vertex>\nattribute float aB; attribute vec3 aC; uniform float uSize, uDark; varying vec4 vC;\nvoid main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);\n#include <logdepthbuf_vertex>\nfloat m = pow(aB, .42); gl_PointSize = (1.3 + 3.6 * m) * uSize; vC = vec4(aC, clamp(m * 1.7, .12, 1.) * uDark); }",
    fragmentShader: "#include <common>\n#include <logdepthbuf_pars_fragment>\nvarying vec4 vC; void main() {\n#include <logdepthbuf_fragment>\nfloat d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; gl_FragColor = vec4(vC.rgb, vC.a * smoothstep(1., .2, d)); }",
  }));
  pts.frustumCulled = false;
  return pts;
}
/** Dark hills and trees around the horizon. */
function land(): THREE.Mesh {
  const rnd = mulberry32(12), N = 720, pos: number[] = [], idx: number[] = [];
  let tree = 0, left = 0, wide = 1;
  for (let k = 0; k <= N; k++) {
    if (left-- <= 0) { wide = 2 + Math.floor(rnd() * 5); left = wide; tree = rnd() < 0.55 ? 0.5 + rnd() * 1.6 : 0; }
    const u = (k / N) * 2 * Math.PI, e = (k === N ? 0 : 1) * tree * Math.sin((Math.PI * (left + 0.5)) / (wide + 1));
    const h = 1.1 + 0.7 * Math.sin(u * 3 + 1) + 0.5 * Math.sin(u * 7) + e, a = toScene({ az: (u / DEG) % 360, alt: h }, R * 0.9), b = toScene({ az: (u / DEG) % 360, alt: -60 }, R * 0.9);
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
    if (k) idx.push(2 * k - 2, 2 * k - 1, 2 * k, 2 * k, 2 * k - 1, 2 * k + 1);
  }
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x05080d, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  return m;
}
