// Mission "The hunt for other planets": watch a star's brightness, mark the dips, fit the size of the
// planet that makes them and decide whether water could be there. The stars and planets are real, the
// light curves are simulated from their measured parameters.
import * as THREE from "three";
import { mulberry32 } from "./noise";
import { Game, GameHost, GameUi } from "./stage";
import { flux, orbitAu, ratio, Target, TARGETS, waterZone } from "./transit";
import { tex } from "./visuals";

const N = 760; // points on the long chart
const DRAW = 9; // seconds to draw it
const WIDE = 0.034; // share of the chart a dip takes (much less in reality)

type Phase = "watch" | "size" | "zone" | "reveal" | "over";

export class PlanetHunt implements Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.01, 1e4);
  private ui: GameUi;
  private t: Target;
  private phase: Phase = "watch";
  private clock = 0;
  private data: number[] = [];
  private dips: number[] = []; // places of the dips on the chart, 0..1
  private marks: number[] = [];
  private fold: [number, number][] = []; // hours from the middle, brightness
  private guess = 3;
  private box = document.createElement("div");
  private canvas = document.createElement("canvas");
  private hint = document.createElement("p");
  private row = document.createElement("div");
  private star: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private glow: THREE.Sprite;
  private dot: THREE.Mesh;
  private planet: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private depth: number;

  constructor(private host: GameHost, index: number, private onFound: (id: string) => void, private open: (index: number) => void) {
    const t = this.t = TARGETS[index];
    this.depth = 1 - flux(0, ratio(t));
    const rnd = mulberry32(index * 77 + 5), gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.0;
    const first = 0.32 + 0.2 * rnd();
    for (let k = 0; first + k < t.window; k++) this.dips.push((first + k) / t.window);
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), near = this.dips.reduce((a, d) => (Math.abs(u - d) < Math.abs(a) ? u - d : a), 9);
      const wave = 0.12 * Math.sin(u * 9 + index) + 0.08 * Math.sin(u * 23); // spots on the turning star
      const stray = rnd() < 0.006 ? -0.55 * rnd() : 0; // single bad points: not a planet
      this.data.push(1 + this.depth * (t.noise * gauss() * 1.6 + wave * 0.5 + stray) - (1 - flux((near / (WIDE / 2)) * 1.05, ratio(t))));
    }
    for (let i = 0; i < 230; i++) {
      const h = (i / 229 - 0.5) * 2.6 * t.hours;
      this.fold.push([h, flux(h / (t.hours / 2), ratio(t)) + this.depth * t.noise * 0.55 * gauss()]);
    }
    this.guess = t.rp > 5 ? 5 : 2.6;

    const sky = tex("milkyway.jpg");
    sky.mapping = THREE.EquirectangularReflectionMapping;
    this.scene.background = sky;
    this.scene.backgroundIntensity = 0.35;
    this.scene.backgroundRotation.set(0.3 * index, 0.8 + index, 0.5);
    const color = starColor(t.temp);
    this.star = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), starMaterial(color));
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
    this.glow.scale.setScalar(5.2);
    this.dot = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.035, ratio(t)), 40, 28), new THREE.MeshBasicMaterial({ color: 0x05060a }));
    this.planet = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), planetMaterial(t));
    this.planet.visible = false;
    this.scene.add(this.star, this.glow, this.dot, this.planet);

    this.ui = new GameUi(host.root, "Охота за чужими планетами", host.exit);
    this.box.className = "g-hunt";
    this.box.append(this.hint, this.canvas, this.row);
    this.row.className = "actions";
    this.ui.el.appendChild(this.box);
    this.canvas.addEventListener("pointerdown", (e) => { if (this.phase === "watch") this.mark(e); });
    this.hint.innerHTML = `<b>${t.star}</b>Планета закрывает звезду, и свет чуть слабеет. Нажми на два соседних провала.`;
    this.ui.say("Телескоп смотрит на звезду. Ждём, не мелькнёт ли тень.", 5);
  }

  // ---------- 1: the dips ----------
  private mark(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect(), u = (e.clientX - r.left - PAD) / (r.width - PAD * 2);
    if (u > this.head() + 0.02) return;
    const d = this.dips.findIndex((x) => Math.abs(x - u) < Math.max(0.03, 22 / r.width));
    if (d < 0) { this.ui.say("Тут звезда светит ровно. Одинокая точка тоже не в счёт: это помеха.", 3, "bad"); return; }
    if (this.marks.includes(d)) return;
    if (this.marks.length && Math.abs(this.marks[0] - d) !== 1) { this.ui.say("Нужен соседний провал, а этот через один.", 3, "bad"); return; }
    this.marks.push(d);
    this.host.thud(0.12);
    if (this.marks.length === 1) { this.ui.say("Есть провал! Теперь соседний.", 4, "good"); return; }
    this.phase = "size";
    this.clock = 0;
    this.ui.say(`Провалы повторяются каждые ${days(this.t.period)}. Значит, это планета, и год на ней длится столько же!`, 7, "good");
    this.hint.innerHTML = `<b>Какого размера планета?</b>Мы сложили все провалы в один. Двигай ползунок, пока линия не ляжет на точки.`;
    const range = document.createElement("input"), label = document.createElement("output"), done = document.createElement("button");
    range.type = "range"; range.min = "0"; range.max = "1000";
    range.setAttribute("aria-label", "Размер планеты");
    const lo = Math.log(0.5), hi = Math.log(24);
    range.value = String(((Math.log(this.guess) - lo) / (hi - lo)) * 1000);
    const show = () => { this.guess = Math.exp(lo + (Number(range.value) / 1000) * (hi - lo)); label.innerHTML = `<b>${num(this.guess)}</b> Земли`; };
    range.addEventListener("input", show);
    show();
    done.textContent = "Готово";
    done.addEventListener("click", () => this.fit());
    this.row.replaceChildren(range, label, done);
  }

  // ---------- 2: the size ----------
  private fit(): void {
    const k = this.guess / this.t.rp;
    if (Math.abs(k - 1) > 0.1) { this.ui.say(k > 1 ? "Линия глубже точек: планета слишком большая." : "Линия мельче точек: планета слишком маленькая.", 3, "bad"); return; }
    this.phase = "zone";
    this.host.thud(0.12);
    const a = orbitAu(this.t), [z0, z1] = waterZone(this.t);
    this.ui.say(`Размер подходит: ${this.t.size}.`, 5, "good");
    this.hint.innerHTML = `<b>Может ли там быть жидкая вода?</b>Планета в ${num(a, a < 0.1 ? 3 : 2)} а. е. от звезды. У слабой звезды тёплая зона ближе, у яркой дальше.`;
    // distances from the star on a logarithmic line
    const lo = Math.log(Math.min(a, z0) / 3), hi = Math.log(Math.max(a, z1) * 2.2), x = (d: number) => 14 + ((Math.log(d) - lo) / (hi - lo)) * 78;
    const c = `#${starColor(this.t.temp).getHexString()}`;
    this.canvas.hidden = true;
    const map = document.createElement("div");
    map.className = "zone";
    map.innerHTML = `<i style="left:14%;width:${x(z0) - 14}%;background:rgba(255,110,80,.3)"></i><i style="left:${x(z0)}%;width:${x(z1) - x(z0)}%;background:rgba(127,220,164,.34)"></i><i style="left:${x(z1)}%;right:0;background:rgba(110,160,255,.25)"></i><u style="background:${c};box-shadow:0 0 26px ${c}"></u><s style="left:${x(a)}%"></s>`;
    this.canvas.after(map);
    const pick = (zone: Target["zone"], name: string) => { const b = document.createElement("button"); b.className = "ghost"; b.textContent = name; b.addEventListener("click", () => this.answer(zone)); return b; };
    this.row.replaceChildren(pick("hot", "Жарко, выкипит"), pick("good", "Может быть"), pick("cold", "Холодно, замёрзнет"));
  }

  // ---------- 3: the zone ----------
  private answer(zone: Target["zone"]): void {
    if (zone !== this.t.zone) { this.ui.say("Посмотри, в какой цветной полосе стоит планета: красная жаркая, зелёная тёплая, синяя холодная.", 4.5, "bad"); return; }
    this.phase = "reveal";
    this.clock = 0;
    this.host.thud(0.3);
    this.box.hidden = true;
    this.planet.visible = true;
    this.dot.visible = false;
    this.ui.say(`Планета найдена: ${this.t.name}!`, 5, "good");
    this.onFound(this.t.id);
  }

  private finish(): void {
    this.phase = "over";
    const i = TARGETS.indexOf(this.t), next = (i + 1) % TARGETS.length;
    this.ui.finish(`<h2>${this.t.name}</h2><div class="tiles"><div class="tile"><span>Размер</span><b>${num(this.t.rp)} Земли</b></div><div class="tile"><span>Год</span><b>${days(this.t.period)}</b></div><div class="tile"><span>До звезды</span><b>${num(orbitAu(this.t), orbitAu(this.t) < 0.1 ? 3 : 2)} а. е.</b></div></div>
      <p>${this.t.truth}</p><p class="secondary small">Звезда и планета настоящие, график рассчитан по их измерениям${this.t.id === "trappist1e" ? ", провалы от шести соседних планет убраны" : ""}. На длинном графике провалы нарисованы шире, чем есть. Как планета выглядит, никто не видел: это фантазия по её размеру и теплу.</p>`,
      [[next ? "Следующая звезда" : "К первой звезде", () => this.open(next)], ["Выйти", this.host.exit]]);
  }

  private head(): number { return this.phase === "watch" ? Math.min(1, this.clock / DRAW) : 1; }

  step(dt: number): void {
    this.clock += dt;
    this.ui.poll();
    this.star.material.uniforms.uTime.value += dt;
    const tall = this.camera.aspect < 1;
    if (this.phase === "watch" || this.phase === "size" || this.phase === "zone") {
      // the planet crosses in step with the pen on the chart, then keeps circling
      const u = this.phase === "watch" && this.clock < DRAW ? this.head() : (this.clock * 0.09) % 1;
      const near = this.dips.reduce((a, d) => (Math.abs(u - d) < Math.abs(a) ? u - d : a), 9);
      const x = (near / (WIDE / 2)) * 1.05;
      this.dot.position.set(x, -0.25, 1.02);
      this.dot.visible = Math.abs(x) < 3;
      const f = 1 - (1 - flux(x, ratio(this.t))) * 9;
      this.star.material.uniforms.uDim.value = 0.75 + 0.25 * Math.max(0, f);
      const box = this.box.getBoundingClientRect(), free = box.top / window.innerHeight; // the star sits in what is left above the panel
      const d = tall ? 6.6 : 4.6 / Math.max(0.42, free);
      this.camera.position.set(0, 0, d);
      this.camera.rotation.set(0, 0, 0);
      const half = Math.tan((this.camera.fov * Math.PI) / 360) * d;
      this.camera.position.y = -half * (1 - free) * 0.92;
      this.chart();
    } else {
      // fly up to the planet, its star behind
      const k = 1 - Math.exp(-this.clock * 0.9);
      this.star.position.set(-9, 3.4, -16);
      this.glow.position.copy(this.star.position);
      const s = this.t.zone === "hot" ? 3.6 : this.t.zone === "good" ? 1.5 : 0.6;
      this.star.scale.setScalar(s);
      this.glow.scale.setScalar(s * 5.2);
      this.planet.rotation.y = this.t.kind === "eyeball" ? 0 : this.clock * 0.05;
      this.planet.material.uniforms.uTime.value = this.clock;
      this.planet.material.uniforms.uSun.value.set(-0.72, 0.36, 0.6).normalize();
      const d = (tall ? 5.4 : 3.6) + 14 * (1 - k);
      this.camera.position.set(0.5 - Math.sin(this.clock * 0.05) * 0.2, 0.15, d);
      this.camera.lookAt(0, 0, 0);
      this.camera.position.y -= (tall ? 1.25 : 0.55) * k * (this.phase === "over" ? Math.min(1, (this.clock - 3.4) * 1.2) : 0);
      if (this.phase === "reveal" && this.clock > 3.4) this.finish();
    }
  }

  private chart(): void {
    if (this.phase === "zone") return;
    const c = this.canvas, dpr = Math.min(2, window.devicePixelRatio), w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const top = 1 + this.depth * 0.42, span = this.depth * 1.75, y = (f: number) => 10 + ((top - f) / span) * (h - 36), x = (u: number) => PAD + u * (w - PAD * 2);
    g.strokeStyle = "rgba(150,180,235,.22)";
    g.setLineDash([3, 4]);
    g.beginPath(); g.moveTo(PAD, y(1)); g.lineTo(w - PAD, y(1)); g.stroke();
    g.setLineDash([]);
    g.font = "12px 'Golos Text Variable', sans-serif";
    g.fillStyle = "#98a5bd";
    if (this.phase === "watch") {
      g.fillText("яркость звезды", PAD, h - 24);
      g.textAlign = "right";
      g.fillText(days(this.t.period * this.t.window), w - PAD, h - 6);
      g.textAlign = "left";
      g.fillText("0", PAD, h - 6);
      const n = Math.floor(this.head() * N);
      for (const d of this.marks) {
        g.fillStyle = "rgba(127,220,164,.22)";
        g.fillRect(x(this.dips[d]) - 14, 4, 28, h - 26);
      }
      g.fillStyle = "#ffd9a0";
      for (let i = 0; i < n; i++) g.fillRect(x(i / (N - 1)) - 1, y(this.data[i]) - 1, 2, 2);
      if (n < N) { g.fillStyle = "#fff"; g.beginPath(); g.arc(x(n / (N - 1)), y(this.data[Math.max(0, n - 1)]), 3.5, 0, 7); g.fill(); }
    } else {
      const H = this.t.hours * 1.3, xh = (t: number) => x((t + H) / (2 * H));
      g.fillText(`−${num(H / 2)} ч`, xh(-H / 2) - 14, h - 6);
      g.fillText("середина", xh(0) - 26, h - 6);
      g.fillText(`+${num(H / 2)} ч`, xh(H / 2) - 14, h - 6);
      g.fillStyle = "#ffd9a0";
      for (const [t, f] of this.fold) g.fillRect(xh(t) - 1.2, y(f) - 1.2, 2.4, 2.4);
      const ok = Math.abs(this.guess / this.t.rp - 1) <= 0.1;
      g.strokeStyle = ok ? "#7fdca4" : "#7cc0ff";
      g.lineWidth = 2.5;
      g.beginPath();
      g.save();
      g.rect(0, 0, w, h - 20); g.clip();
      g.beginPath();
      for (let i = 0; i <= 160; i++) { const t = (i / 160 - 0.5) * 2 * H, f = flux(t / (this.t.hours / 2), ratio(this.t, this.guess)); if (i) g.lineTo(xh(t), y(f)); else g.moveTo(xh(t), y(f)); }
      g.stroke();
      g.restore();
      g.lineWidth = 1;
    }
  }

  dispose(): void {
    this.phase = "over";
    this.ui.dispose();
    this.scene.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  }
}

const PAD = 12;
const num = (x: number, d = x < 10 ? 1 : 0) => x.toFixed(d).replace(".", ",");
function days(d: number): string {
  if (d > 700) return `${num(d / 365.25)} года`;
  const n = d < 20 ? num(d) : String(Math.round(d));
  if (n.includes(",")) return `${n} дня`;
  const v = Number(n) % 100, e = v % 10;
  return `${n} ${v > 10 && v < 15 ? "дней" : e === 1 ? "день" : e > 1 && e < 5 ? "дня" : "дней"}`;
}

function starColor(temp: number): THREE.Color {
  const stops: [number, number][] = [[2500, 0xff7a3c], [3500, 0xffa062], [4900, 0xffc88f], [5800, 0xffe9cf], [6100, 0xfff3e6], [8000, 0xdfe8ff]];
  const i = Math.max(1, stops.findIndex(([t]) => t >= temp)), [a, ca] = stops[i - 1], [b, cb] = stops[i];
  return new THREE.Color(ca).lerp(new THREE.Color(cb), (temp - a) / (b - a));
}
function halo(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!, r = g.createRadialGradient(128, 128, 40, 128, 128, 128);
  for (const [k, a] of [[0, 0.55], [0.12, 0.42], [0.3, 0.16], [0.6, 0.045], [1, 0]]) r.addColorStop(k, `rgba(255,255,255,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

const NOISE = `
float h3(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a = .5, s = 0.; for (int k = 0; k < 6; k++) { s += a * n3(p); p = p * 2.03 + 7.1; a *= .5; } return s; }`;
const VERT = `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vP, vN, vV, vW;
void main() { vP = position; vN = normalize(normalMatrix * normal); vW = normalize(mat3(modelMatrix) * normal); vec4 mv = modelViewMatrix * vec4(position, 1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}`;
const shader = (uniforms: Record<string, THREE.IUniform>, body: string) => new THREE.ShaderMaterial({
  uniforms, vertexShader: VERT,
  fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vP, vN, vV, vW; uniform float uTime; ${Object.keys(uniforms).filter((k) => k !== "uTime").map((k) => `uniform ${uniforms[k].value instanceof THREE.Color || uniforms[k].value instanceof THREE.Vector3 ? "vec3" : "float"} ${k};`).join(" ")}
${NOISE}
void main() {
#include <logdepthbuf_fragment>
${body}
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
});

/** Boiling grains, spots and the darker edge of a star. */
function starMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return shader({ uTime: { value: 0 }, uColor: { value: color }, uDim: { value: 1 } }, `
  float mu = max(0., dot(normalize(vN), normalize(vV)));
  float g = fbm(vP * 16. + vec3(0., uTime * .06, uTime * .04)), big = fbm(vP * 3. + uTime * .01);
  float s = fbm(vP * 4.6 + 4.) + .25 * (fbm(vP * 14.) - .5) - .22 * smoothstep(.15, .5, abs(abs(vP.y) - .35)); // spots keep to two belts
  vec3 c = uColor * uColor * (.55 + .5 * smoothstep(.25, .75, g)) * (.85 + .3 * big);
  c = mix(c, c * vec3(.62, .5, .42), smoothstep(.62, .66, s));
  c = mix(c, c * vec3(.25, .17, .13), smoothstep(.67, .71, s));
  c *= mix(vec3(.5, .3, .17), vec3(1.), pow(mu, .6)) * 1.15 * uDim;
  gl_FragColor = vec4(c, 1.);`);
}

/** What such a planet might look like, by its size and warmth. */
function planetMaterial(t: Target): THREE.ShaderMaterial {
  const light = starColor(t.temp).lerp(new THREE.Color(1, 1, 1), 0.35);
  const looks: Record<Target["kind"], string> = {
    hotjupiter: `
  float w = fbm(vP * vec3(2., 6., 2.) + vec3(uTime * .03, 0., 0.));
  float b = .5 + .5 * sin(vP.y * 15. + w * 5.);
  c = mix(vec3(.10, .13, .34), vec3(.35, .47, .85), b) * (.65 + .6 * w);
  glow = vec3(1., .26, .07) * pow(max(0., 1. - abs(day - .12) * 1.5), 2.) * (.35 + .65 * w) * .75; air = vec3(.35, .55, 1.);`,
    eyeball: `
  float land = fbm(vP * 2.6 + 3.), ice = smoothstep(.12, .3, .52 - day + (land - .5) * .55);
  vec3 sea = vec3(.03, .15, .25), soil = mix(vec3(.36, .2, .11), vec3(.55, .36, .2), fbm(vP * 9.));
  c = mix(sea, soil, smoothstep(.5, .56, land));
  c = mix(c, vec3(.74, .82, .9) * (.8 + .3 * fbm(vP * 12.)), ice);
  float cl = smoothstep(.5, .75, fbm(vP * 3.4 + vec3(uTime * .012, 0., 0.) + fbm(vP * 5.) * .8)); c = mix(c, vec3(.9), cl * .75); air = vec3(.55, .7, .9);`,
    superearth: `
  float land = fbm(vP * 2.1 + 9.);
  c = mix(vec3(.02, .1, .26), mix(vec3(.13, .22, .09), vec3(.46, .36, .22), smoothstep(.52, .7, land + .15 * fbm(vP * 8.))), smoothstep(.52, .55, land));
  c = mix(c, vec3(.9), smoothstep(.78, .86, abs(vP.y) + .12 * (land - .5)));
  float cl = smoothstep(.46, .72, fbm(vP * vec3(2.6, 4.2, 2.6) + vec3(uTime * .015, 0., 0.) + fbm(vP * 6.) * .7)); c = mix(c, vec3(.95), cl * .9); air = vec3(.35, .6, 1.);`,
    jupiter: `
  float w = fbm(vP * vec3(3., 9., 3.) + vec3(uTime * .02, 0., 0.)), b = .5 + .5 * sin(vP.y * 21. + (w - .5) * 5.);
  c = mix(vec3(.52, .4, .33), vec3(.9, .84, .74), b); c = mix(c, vec3(.7, .73, .8), smoothstep(.55, .95, abs(vP.y))) * (.75 + .5 * w); air = vec3(.75, .8, 1.);`,
  };
  return shader({ uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0, 0, 1) }, uLight: { value: light } }, `
  vec3 n = normalize(vW); float day = dot(n, uSun), rim = pow(1. - max(0., dot(normalize(vN), normalize(vV))), 3.);
  vec3 c = vec3(0.), glow = vec3(0.), air = vec3(0.);
${looks[t.kind]}
  float lit = smoothstep(-.12, 1., day);
  gl_FragColor = vec4(c * uLight * lit * 1.9 + glow + air * rim * smoothstep(-.3, .5, day) * .9, 1.);`);
}
