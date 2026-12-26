// Two great events to watch ahead of time: the total solar eclipse of 2 August 2027 (the Moon's
// shadow crossing the globe, and the Sun as seen from a chosen city) and Apophis passing closer than
// the TV satellites on 13 April 2029. Time runs by itself; the slider moves it by hand.
import * as THREE from "three";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { createEarth, type Earth } from "./earth";
import { APOPHIS_BEST, apophisAt, apophisFrom, circumstances, type Circumstances, eclipseFrom, greenwich, JD_ECLIPSE, moonAt, shadowCentre, sunAt, toGround } from "./events";
import { DEG, type Vec3 } from "./orbit";
import { CITIES, fromEarth, height, lookAt, type Place, toEquator, wind } from "./skyMath";
import { blob, clock, text } from "./skyTonight";
import { Game, GameHost, GameUi } from "./stage";
import { rockGeometry, tex } from "./visuals";

const SEC = 1 / 86400, EARTH_KM = 6378.137;
/** Along the path of the total eclipse, from west to east. */
const PATH: Place[] = [
  { name: "Тарифа, Испания", lat: 36.01, lon: -5.61, tz: "Europe/Madrid" }, { name: "Танжер, Марокко", lat: 35.77, lon: -5.8, tz: "Africa/Casablanca" }, { name: "Оран, Алжир", lat: 35.7, lon: -0.63, tz: "Africa/Algiers" },
  { name: "Сфакс, Тунис", lat: 34.74, lon: 10.76, tz: "Africa/Tunis" }, { name: "Бенгази, Ливия", lat: 32.12, lon: 20.07, tz: "Africa/Tripoli" }, { name: "Луксор, Египет", lat: 25.69, lon: 32.64, tz: "Africa/Cairo" },
  { name: "Джидда, Саудовская Аравия", lat: 21.54, lon: 39.17, tz: "Asia/Riyadh" },
];
/** Earth axes (z to the pole) to the scene (y to the pole). */
const scene3 = (v: Vec3, k = 1) => new THREE.Vector3(v[0] * k, v[2] * k, -v[1] * k);
const ground3 = (p: Place, r: number) => scene3([Math.cos(p.lat * DEG) * Math.cos(p.lon * DEG), Math.cos(p.lat * DEG) * Math.sin(p.lon * DEG), Math.sin(p.lat * DEG)], r);
const smooth = THREE.MathUtils.smoothstep, clamp = THREE.MathUtils.clamp;

function fatLine(points: THREE.Vector3[], color: number, width: number, opacity: number): Line2 {
  const l = new Line2(new LineGeometry().setPositions(points.flatMap((p) => p.toArray())), new LineMaterial({ color, linewidth: width, transparent: true, opacity, depthWrite: false }));
  l.frustumCulled = false;
  return l;
}

/** What both events share: the panel with two views, a slider and a play button, and an orbiting camera. */
abstract class Event implements Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.01, 1e8);
  protected ui: GameUi;
  protected box = document.createElement("div");
  protected view = 0;
  protected playing = true;
  protected yaw = 0;
  protected pitch = 0;
  protected dist = 1;
  protected reach: [number, number] = [1, 10];
  protected clock = 0;
  private slider = document.createElement("input");
  private off: (() => void)[] = [];

  constructor(protected host: GameHost, title: string, private views: [string, string], protected jd: number, protected span: [number, number], protected place: Place, private seen: () => void) {
    const sky = tex("milkyway.jpg");
    sky.mapping = THREE.EquirectangularReflectionMapping;
    this.scene.background = sky;
    this.scene.backgroundIntensity = 0.16;
    this.ui = new GameUi(host.root, title, host.exit);
    this.box.className = "g-hunt g-sky g-event";
    this.ui.el.appendChild(this.box);
    this.bindLook();
  }
  protected abstract places(): string;
  protected abstract rate(): number; // seconds of the event per second of watching
  protected abstract show(): void; // draw the moment
  protected abstract tell(): string;
  protected abstract settle(): void; // after a change of view or city
  protected abstract best(): number;

  protected panel(): void {
    this.box.innerHTML = `<div class="sky-top">${this.views.map((n, i) => `<button data-view="${i}">${n}</button>`).join("")}<output></output></div>
      <div class="sky-top run"><button class="play"></button></div><div class="sky-top where"><span>Город</span><select aria-label="Город">${this.places()}</select></div><p></p>`;
    this.slider.type = "range";
    this.slider.step = "0.00002";
    this.slider.setAttribute("aria-label", "Время события");
    this.slider.oninput = () => { this.playing = false; this.jd = Number(this.slider.value); this.button(); };
    this.box.querySelector(".run")!.appendChild(this.slider);
    this.box.querySelector(".play")!.addEventListener("click", () => {
      this.playing = !this.playing;
      if (this.playing && this.jd >= this.span[1] - SEC) this.jd = this.span[0];
      this.button();
    });
    this.box.querySelectorAll<HTMLElement>("[data-view]").forEach((b) => b.addEventListener("click", () => this.look(Number(b.dataset.view))));
    const sel = this.box.querySelector("select")!;
    sel.addEventListener("change", () => { this.place = [...PATH, ...CITIES, this.place].find((c) => c.name === sel.value)!; this.look(this.view); });
    this.look(0);
  }
  private button(): void {
    const b = this.box.querySelector(".play")!;
    b.setAttribute("aria-label", this.playing ? "Пауза" : "Смотреть");
    b.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${this.playing ? "M4 3h3v10H4zM9 3h3v10H9z" : "M4 2.5v11l9-5.5z"}" fill="currentColor"/></svg>`;
  }
  private look(n: number): void {
    this.view = n;
    this.box.querySelectorAll<HTMLElement>("[data-view]").forEach((b) => b.classList.toggle("on", Number(b.dataset.view) === n));
    this.settle();
    this.jd = this.span[0];
    this.playing = true;
    Object.assign(this.slider, { min: String(this.span[0]), max: String(this.span[1]) });
    this.box.querySelector("p")!.innerHTML = this.tell();
    this.button();
  }

  private bindLook(): void {
    const el = this.host.root, ids = new Map<number, { x: number; y: number }>();
    const inPanel = (e: globalThis.Event) => !!(e.target as HTMLElement).closest?.("button, select, input, .g-hunt, .g-card");
    const zoom = (k: number) => { this.dist = clamp(this.dist * k, ...this.reach); };
    const down = (e: PointerEvent) => { if (!inPanel(e)) ids.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
    const move = (e: PointerEvent) => {
      const p = ids.get(e.pointerId);
      if (!p) return;
      if (ids.size === 1) {
        this.yaw -= (e.clientX - p.x) * 0.006;
        this.pitch = clamp(this.pitch + (e.clientY - p.y) * 0.006, -1.4, 1.4);
      } else {
        const o = [...ids.entries()].find(([i]) => i !== e.pointerId)![1];
        zoom(Math.hypot(p.x - o.x, p.y - o.y) / Math.max(20, Math.hypot(e.clientX - o.x, e.clientY - o.y)));
      }
      ids.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent) => { ids.delete(e.pointerId); };
    const wheel = (e: WheelEvent) => { if (!inPanel(e)) zoom(Math.exp(e.deltaY * 0.001)); };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: true });
    this.off.push(() => { el.removeEventListener("pointerdown", down); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); el.removeEventListener("wheel", wheel); });
  }

  /** Share of the screen above the panel. */
  protected free(): number { return clamp(this.box.getBoundingClientRect().top / window.innerHeight, 0.35, 1); }
  /** Circle a point; frame's -z is what yaw 0 looks along. The point stands in the middle of the free part. */
  protected orbit(at: THREE.Vector3, frame: THREE.Quaternion): void {
    this.yaw += this.ui.stick.x * 0.02;
    this.pitch = clamp(this.pitch + this.ui.stick.y * 0.02, -1.4, 1.4);
    const c = Math.cos(this.pitch), cam = this.camera;
    cam.position.set(Math.sin(this.yaw) * c, Math.sin(this.pitch), Math.cos(this.yaw) * c).applyQuaternion(frame).multiplyScalar(this.dist).add(at);
    cam.up.set(0, 1, 0).applyQuaternion(frame);
    cam.lookAt(at);
    cam.rotateX(-Math.atan((1 - this.free()) * Math.tan((cam.fov * DEG) / 2)));
    cam.updateMatrixWorld();
  }

  step(dt: number, now: number): void {
    this.ui.poll();
    this.clock += dt;
    if (this.playing) {
      const was = this.jd;
      this.jd = Math.min(this.span[1], this.jd + this.rate() * Math.min(dt, 0.1) * SEC);
      if (was < this.best() && this.jd >= this.best()) this.seen();
      if (this.jd >= this.span[1]) { this.playing = false; this.button(); }
      this.slider.value = String(this.jd);
    }
    this.show();
    this.earth.update(this.camera, window.innerHeight * (this.host.renderer?.getPixelRatio?.() ?? 1), now);
  }
  protected abstract earth: Earth;

  dispose(): void {
    for (const f of this.off) f();
    this.ui.dispose();
    this.scene.traverse((o) => { if (o instanceof THREE.Sprite) { o.material.map?.dispose(); o.material.dispose(); } });
  }
}
const options = (list: Place[], picked: string) => list.map((c) => `<option${c.name === picked ? " selected" : ""}>${c.name}</option>`).join("");

// ---------- the eclipse ----------

const groundFragment = /* glsl */ `
varying vec2 vUv;
uniform vec2 uFit; // half the screen, in Sun radii
uniform float uMid, uRatio, uDay, uGlass, uBead, uTime, uRes;
uniform vec2 uOff;
float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
void main() {
  vec2 s = vUv * 2. - 1., p = (s - vec2(0., uMid)) * uFit;
  float r = length(p), m = length(p - uOff) / uRatio, px = 2. * uFit.y / uRes, seen = smoothstep(1. - px, 1. + px, m);
  float night = 1. - smoothstep(.0, .3, uDay);
  float up = clamp((s.y + 1.) * .5, 0., 1.);
  // the open sky: blue by day, a deep dusk with a glow all around the horizon in totality
  vec3 sky = mix(vec3(.30, .52, .84), vec3(.08, .25, .60), up) * uDay;
  sky += (1. - uDay) * (vec3(.016, .034, .098) + vec3(.95, .42, .15) * exp(-max(0., s.y - uMid + .75) * 3.4) * .62);
  vec2 g = p * 3.2, cell = floor(g); // a few bright stars come out
  vec3 h = vec3(hash(vec3(cell, 3.)), hash(vec3(cell, 8.)), hash(vec3(cell, 13.)));
  sky += step(.93, h.x) * smoothstep(.055, .0, length(g - cell - .2 - .6 * h.yz)) * night * smoothstep(.3, .55, up) * .9;
  sky += vec3(1., .94, .8) * uDay * .85 / (1. + r * r * .22);
  // the corona
  vec2 d = p / max(r, 1e-3);
  vec2 bent = d + .10 * (vec2(noise(vec3(p * 1.3, 2.)), noise(vec3(p * 1.3, 7.))) - .5) * r; // streamers are not ruler-straight
  float ray = noise(vec3(bent * 2.6, r * .25 + 4.)) * .68 + noise(vec3(bent * 6.5, r * .4)) * .24 + noise(vec3(bent * 17., r * .7)) * .13;
  float wide = 1. + .55 * pow(abs(d.x * .93 + d.y * .36), 3.);
  float cor = pow(max(r, 1.), -3.9 / wide) * (.16 + 1.7 * ray * ray) + .55 * exp(-(r - 1.) * 9.);
  vec3 open = sky + vec3(.93, .96, 1.) * cor * night * 1.1;
  float flame = smoothstep(.62, .8, noise(vec3(d * 6.3, 9.))) * smoothstep(1.075, 1.0, r);
  open += vec3(1., .22, .34) * (flame * 1.6 + .5 * exp(-(r - 1.) * 60.)) * night;
  open = mix(mix(sky, vec3(.012, .015, .026), night), open, seen); // by day the Moon itself cannot be seen
  open += vec3(1., .97, .9) * (1. - smoothstep(1. - px, 1. + px, r)) * seen * step(.0001, uBead) * 2.;
  // the last bead of sunlight: the diamond ring
  vec2 b = p + normalize(uOff + 1e-5);
  float bd = length(b), cross_ = max(0., 1. - abs(b.x) * abs(b.y) * 90.) * exp(-bd * 1.7);
  open += vec3(1., .96, .88) * uBead * (.09 / (bd * bd + .012) + .35 * cross_);
  // the round filter held in front of the Sun
  float limb = sqrt(max(0., 1. - r * r));
  vec3 dark = vec3(1., .56, .13) * (.5 + .62 * limb) * (1. - smoothstep(1. - px, 1. + px, r)) * seen + vec3(1., .5, .1) * .02 / (.2 + r * r);
  dark += vec3(.012, .012, .018);
  float lens = 1. - smoothstep(2.1 - px, 2.1 + px, r), rim = smoothstep(.09, .05, abs(r - 2.16));
  vec3 col = mix(open, dark, lens * uGlass);
  col = mix(col, vec3(.17, .20, .27) * (.6 + .6 * smoothstep(-2., 2., p.y - p.x)), rim * uGlass);
  // dunes below
  float w = s.x * uFit.x / uFit.y, y = uMid - .62 + .05 * sin(w * 2.1 + 1.) + .035 * sin(w * 5.3), y2 = y - .1 + .06 * sin(w * 3.4 + 2.);
  vec3 sand = vec3(.80, .60, .38), glow = vec3(.16, .11, .13);
  float slope = .5 + .5 * cos(w * 2.1 + 1.);
  col = mix(col, mix(glow * .55, sand * (.62 + .2 * slope), uDay), smoothstep(y + .004, y - .004, s.y));
  col = mix(col, mix(glow * .35, sand * (.50 + .25 * noise(vec3(w * 3., s.y * 9., 1.))), uDay), smoothstep(y2 + .004, y2 - .004, s.y));
  col += (hash(vec3(gl_FragCoord.xy, 1.)) - .5) / 255.;
  gl_FragColor = vec4(col, 1.);
}`;

export class Eclipse extends Event {
  protected earth: Earth;
  private globe = new THREE.Group();
  private pane: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private pin: THREE.Group;
  private c: Circumstances | null = null;
  private inside = false;

  constructor(host: GameHost, place: Place, seen: () => void) {
    super(host, "Полное солнечное затмение 2 августа 2027 года", ["Из космоса", "С Земли"], JD_ECLIPSE, [JD_ECLIPSE, JD_ECLIPSE + 0.25], PATH[5], seen);
    this.mine = place;
    this.earth = createEarth(1, tex);
    this.globe.add(this.earth.body);
    const path: THREE.Vector3[] = [];
    for (let jd = JD_ECLIPSE; jd < JD_ECLIPSE + 0.25; jd += 60 * SEC) { const p = shadowCentre(jd); if (p) path.push(scene3(p, 1.004)); }
    this.globe.add(fatLine(path, 0xffb84d, 2, 0.5));
    this.pin = new THREE.Group();
    this.globe.add(this.pin);
    this.pane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { uFit: { value: new THREE.Vector2(3, 3) }, uMid: { value: 0.3 }, uOff: { value: new THREE.Vector2() }, uRatio: { value: 1 }, uDay: { value: 1 }, uGlass: { value: 1 }, uBead: { value: 0 }, uTime: { value: 0 }, uRes: { value: 800 } },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }", fragmentShader: groundFragment, depthTest: false, depthWrite: false,
    }));
    this.pane.frustumCulled = false;
    this.scene.add(this.globe, this.pane);
    this.panel();
  }
  private mine: Place;
  protected places(): string {
    const others = CITIES.some((c) => c.name === this.mine.name) ? CITIES : [this.mine, ...CITIES];
    return `<optgroup label="На пути тени">${options(PATH, this.place.name)}</optgroup><optgroup label="Другие города">${options(others, this.place.name)}</optgroup>`;
  }
  protected settle(): void {
    if (this.place.name === "Моё место") this.place = this.mine;
    this.c = circumstances(this.place);
    this.globe.visible = this.view === 0;
    this.pane.visible = this.view === 1;
    this.inside = false;
    const c = this.c;
    this.span = this.view === 0 || !c ? [JD_ECLIPSE + 30 / 1440, JD_ECLIPSE + 0.238] : [c.first - 60 * SEC, c.last + 60 * SEC];
    this.reach = [1.35, 9];
    this.dist = window.innerWidth < window.innerHeight ? 4.6 : 3.7;
    this.yaw = 0.32;
    this.pitch = 0.42;
    this.pin.clear();
    const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: blob("#ffffff"), transparent: true, depthWrite: false })), tag = text(this.place.name.split(",")[0], "#ffffff", 0.085);
    dot.scale.setScalar(0.07);
    dot.position.copy(ground3(this.place, 1.012));
    tag.position.copy(ground3(this.place, 1.03)).add(new THREE.Vector3(0, 0.075, 0));
    this.pin.add(dot, tag);
  }
  protected best(): number { return this.c?.best ?? JD_ECLIPSE + 0.13; }
  protected rate(): number {
    if (this.view === 0) return 560;
    const t = this.c?.total;
    if (!t) return 750;
    const gap = Math.min(Math.abs(this.jd - t[0]), Math.abs(this.jd - t[1])) / SEC, during = this.jd > t[0] && this.jd < t[1];
    return Math.min(during ? 34 : 800, 6 + gap * 1.4);
  }
  protected tell(): string {
    if (this.view === 0) return `<b>2 августа 2027 года</b>Тёмное пятнышко на Земле — тень Луны. Внутри него посреди дня наступает ночь. Тень промчится от Атлантики через Испанию, Африку и Аравию. Вокруг неё, в большой полутени, Луна закроет Солнце только частично.`;
    const c = this.c, t = (jd: number) => clock(jd, this.place), name = this.place.name.split(",")[0];
    if (!c) return `<b>${name}: здесь затмение не увидеть</b>Солнце будет под горизонтом или тень пройдёт мимо. Выбери другой город.`;
    const s = c.total ? Math.round((c.total[1] - c.total[0]) / SEC) : 0;
    const head = c.total ? `${name}: темнота на ${Math.floor(s / 60)} мин ${s % 60} с` : `${name}: Луна закроет ${Math.max(1, Math.round(c.cover * 100))}% Солнца`;
    return `<b>${head}</b>Начало в ${t(c.first)}, ${c.total ? "полная фаза" : "максимум"} в ${t(c.total?.[0] ?? c.best)}, конец в ${t(c.last)} по местному времени. На Солнце смотрят только через специальный фильтр!${c.total ? " Без него можно лишь те минуты, когда оно закрыто целиком." : ""}`;
  }
  protected show(): void {
    const jd = this.jd, out = this.box.querySelector("output")!;
    out.innerHTML = this.view === 1 ? `<b>${clock(jd, this.place)}</b>` : `<b>${new Date((jd - 2_440_587.5) * 86_400_000).toISOString().slice(11, 16)}</b> UTC`;
    if (this.view === 0) {
      const s = scene3(toGround(sunAt(jd), jd)).normalize();
      this.earth.setSun(s);
      this.earth.setMoon(scene3(toGround(moonAt(jd), jd), 1 / EARTH_KM), s);
      this.orbit(new THREE.Vector3(), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2));
      return;
    }
    const v = eclipseFrom(this.place, jd), u = this.pane.material.uniforms, t = this.c?.total, free = this.free(), a = window.innerWidth / window.innerHeight;
    // the Sun with its filter fills most of the free part of the screen
    const half = 1 / Math.min((free * 0.78) / 2.9, (a * 0.92) / 2.9);
    const k = half * clamp(this.dist / 4, 0.6, 1.7);
    u.uFit.value.set(k * a, k);
    u.uMid.value = 1 - free + 0.05;
    u.uOff.value.set(v.x, v.y);
    u.uRatio.value = v.ratio;
    u.uTime.value = this.clock;
    u.uRes.value = window.innerHeight * (this.host.renderer?.getPixelRatio?.() ?? 1);
    const left = 1 - v.cover, away = t ? Math.max(t[0] - jd, jd - t[1]) / SEC : 1e6; // seconds outside totality, negative inside
    u.uDay.value = v.alt < 0 ? 0.05 : away <= 0 ? 0 : 0.16 * smooth(away, 0, 25) + 0.84 * Math.pow(left, 0.6);
    u.uGlass.value = smooth(away, 7, 16);
    u.uBead.value = away > 0 ? 1 - smooth(away, 5, 12) : Math.exp(away / 1.1);
    const now = away <= 0;
    if (now !== this.inside) {
      this.inside = now;
      if (now) this.ui.say("Полная фаза! Фильтр убираем: вокруг Луны светится корона Солнца", 6, "good");
      else if (t && jd > t[1] && this.playing) this.ui.say("Солнце возвращается: фильтр снова перед глазами!", 4);
    }
  }
}

// ---------- Apophis ----------

export class Apophis extends Event {
  protected earth: Earth;
  private rock: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: blob("#ffd38a"), transparent: true, depthWrite: false, depthTest: false }));
  private far = new THREE.Group(); // lines and names for the wide view
  private tag = text("Апофис", "#ffd9a0", 6500);
  private sunDir: THREE.Vector3;
  private fill = new THREE.DirectionalLight(0x9fc0ff, 0.45); // a little light from our side

  constructor(host: GameHost, place: Place, seen: () => void) {
    super(host, "Пролёт Апофиса 13 апреля 2029 года", ["Пролёт", "Рядом"], APOPHIS_BEST.jd, [APOPHIS_BEST.jd - 0.2, APOPHIS_BEST.jd + 0.2], place, seen);
    this.sunDir = scene3(toEquator(fromEarth("sun", APOPHIS_BEST.jd))).normalize();
    this.earth = createEarth(EARTH_KM, tex);
    this.earth.setSun(this.sunDir);
    const light = new THREE.DirectionalLight(0xfff4e2, 3.4);
    light.position.copy(this.sunDir);
    this.fill.position.set(0, 0, 1);
    this.camera.add(this.fill, this.fill.target);
    this.rock = new THREE.Mesh(rockGeometry(99942, 44), new THREE.MeshStandardMaterial({ color: 0xa3988c, roughness: 0.96, vertexColors: true, emissive: 0x211d19 }));
    this.rock.scale.setScalar(0.17); // about 340 m across, in km
    const trail: THREE.Vector3[] = [];
    for (let jd = this.span[0]; jd <= this.span[1]; jd += 0.004) trail.push(scene3(apophisAt(jd)));
    const ring = Array.from({ length: 181 }, (_, k) => new THREE.Vector3(Math.cos(k * 2 * DEG), 0, Math.sin(k * 2 * DEG)).multiplyScalar(42_164));
    const sats = new THREE.Points(new THREE.BufferGeometry().setFromPoints(ring.filter((_, k) => k % 4 === 0)), new THREE.PointsMaterial({ color: 0x9fd0ff, size: 3.5, sizeAttenuation: false }));
    const name = text("Телеспутники", "#9fd0ff", 5600);
    name.position.set(0, -4500, 44_000);
    this.dot.scale.setScalar(9000);
    this.far.add(fatLine(trail, 0xffb84d, 2.4, 0.75), fatLine(ring, 0x6fb4ff, 1.4, 0.45), sats, name, this.dot, this.tag);
    this.scene.add(this.camera, this.earth.body, light, light.target, this.rock, this.far);
    this.panel();
  }
  protected places(): string { return options(CITIES.some((c) => c.name === this.place.name) ? CITIES : [this.place, ...CITIES], this.place.name); }
  protected settle(): void {
    this.far.visible = this.view === 0;
    this.rock.visible = this.view === 1;
    const tall = window.innerWidth < window.innerHeight;
    if (this.view === 0) { this.reach = [16_000, 420_000]; this.dist = tall ? 200_000 : 130_000; this.yaw = Math.atan2(this.sunDir.x, this.sunDir.z) + 0.75; this.pitch = 0.42; }
    else { this.reach = [0.45, 6]; this.dist = tall ? 1.5 : 1.1; this.yaw = tall ? 0.16 : 0.3; this.pitch = tall ? 0.24 : 0.12; }
  }
  protected best(): number { return APOPHIS_BEST.jd; }
  protected rate(): number { return 420 + Math.abs(this.jd - APOPHIS_BEST.jd) / SEC * (this.view ? 0.1 : 0.12); }
  protected tell(): string {
    let from = 0, to = 0, near = 0, km = Infinity;
    for (let jd = APOPHIS_BEST.jd - 0.3; jd < APOPHIS_BEST.jd + 0.3; jd += 5 / 1440) {
      const a = apophisFrom(this.place, jd);
      if (a.alt < 8 || lookAt("sun", this.place, jd).alt > -7 || a.km > 130_000) continue;
      from ||= jd;
      to = jd;
      if (a.km < km) { km = a.km; near = jd; }
    }
    const t = (jd: number) => clock(jd, this.place), at = near ? apophisFrom(this.place, near) : null;
    const eye = at ? `<b>${this.place.name}: увидим без телескопа!</b>Бледная звёздочка с ${t(from)} до ${t(to)}, ярче всего около ${t(near)} на ${wind(at.az)}, ${height(at.alt)}. За минуту она проползает больше, чем ширина Луны.` : `<b>${this.place.name}: отсюда не видно</b>В эти часы здесь день или Апофис под горизонтом. Выбери другой город.`;
    return `${eye} Астероид размером с Эйфелеву башню пройдёт ближе спутников телевидения. Удара не будет: его путь измерен радаром.`;
  }
  protected show(): void {
    const jd = this.jd, a = apophisAt(jd), p = scene3(a), km = Math.hypot(...a) - EARTH_KM;
    this.box.querySelector("output")!.innerHTML = `<b>${new Intl.NumberFormat("ru-RU").format(Math.round(km / 100) * 100)}</b> км до Земли`;
    this.earth.body.rotation.y = greenwich(jd);
    this.dot.position.copy(p);
    this.tag.position.copy(p).add(new THREE.Vector3(0, 7500, 0));
    this.rock.position.copy(p);
    this.rock.rotation.set(0.4, (jd - APOPHIS_BEST.jd) * 5 + 1, 0.3);
    if (this.view === 0) { this.orbit(new THREE.Vector3(), new THREE.Quaternion()); return; }
    // yaw 0 looks past the asteroid at the Earth
    const back = p.clone().normalize(), side = new THREE.Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(side);
    this.orbit(p, new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, back)));
  }
}
