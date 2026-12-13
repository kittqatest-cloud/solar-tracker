// Start screen: it opens with the Big Bang (src/bigbang.ts); then, from the Local Group (Andromeda, Triangulum, the Magellanic Clouds) the camera
// closes in on the Milky Way, which then turns slowly with "You are here" at the Solar System.
// Neighbours sit at their real directions and distances (galactic l, b, d from the Sun).
// The galaxy is a schematic after the published structure (a barred spiral about 100,000
// light-years across, the Sun ~26,000 ly from the centre in the Orion Spur), not a photo.
import * as THREE from "three";
import { mulberry32 } from "./noise";
import { BANG_S, createBigBang } from "./bigbang";

export type IntroChoice = "start" | "help";

let markBangOver: () => void = () => {};
/** Resolves when the user starts (or skips the opening): only then does the app start its heavy
 *  loading, so the intro has the device to itself. On phones the app's loading while the galaxy
 *  was on screen made the browser drop the intro's graphics. */
export const bangOver = new Promise<void>((resolve) => { markBangOver = resolve; });

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.3, "rgba(255,255,255,0.5)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * Depth for the flat map: stars sampled from the map's own brightness and colour, lifted off the
 * plane by a thin disc (~1,000 ly) that swells into the bulge (~6,000 ly) near the centre. Seen at
 * an angle the galaxy then has thickness, and a bright bar of old stars stands out of the middle.
 */
function volumeFromMap(img: CanvasImageSource, rand: () => number): THREE.Points {
  const N = 512;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, N, N);
  const px = g.getImageData(0, 0, N, N).data;
  const pos: number[] = [], col: number[] = [];
  const gauss = () => (rand() + rand() + rand() + rand() - 2) * 0.85;
  let tries = 0;
  while (pos.length < 60000 * 3 && tries < 2_000_000) {
    tries++;
    const ix = Math.floor(rand() * N), iy = Math.floor(rand() * N);
    const o = (iy * N + ix) * 4;
    const lum = (px[o] + px[o + 1] + px[o + 2]) / 765;
    if (rand() > lum * lum * 1.6) continue; // brighter parts of the map get more stars
    const rc = Math.hypot(((ix + 0.5) / N - 0.5) * GALAXY_SIZE, ((iy + 0.5) / N - 0.5) * GALAXY_SIZE);
    if (rand() < 0.75 * Math.exp(-((rc / 7) ** 2))) continue; // but not a pile-up in the bright core
    const x = ((ix + rand()) / N - 0.5) * GALAXY_SIZE;
    const z = ((iy + rand()) / N - 0.5) * GALAXY_SIZE;
    const r = Math.hypot(x, z);
    const h = 0.45 + 3.2 * Math.exp(-((r / 5.5) ** 2)); // half-thickness, thousand ly
    pos.push(x, gauss() * h, z);
    const k = 1.25 - 0.45 * Math.exp(-((r / 8) ** 2)); // dimmer in the core: a softer glow
    col.push(Math.min(1, (px[o] / 255) * k), Math.min(1, (px[o + 1] / 255) * k), Math.min(1, (px[o + 2] / 255) * k));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.3, map: glowTexture(), vertexColors: true, transparent: true, opacity: 0.5,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  fading.push({ mat, centre: new THREE.Vector3(), size: 100, base: 0.5 });
  return new THREE.Points(geo, mat);
}

/** Width of the map in thousands of light-years, so the Sun lands 26,000 ly from the centre. */
const GALAXY_SIZE = 137;

function buildGalaxy(onTexture: (t: THREE.Texture) => void): { group: THREE.Group; sun: THREE.Vector3; neighbours: Neighbour[] } {
  const rand = mulberry32(2026);
  const group = new THREE.Group();
  // ESA's Gaia map of the Milky Way (data/prepare_galaxy.py; ESA/Gaia/DPAC, Stefan Payne-Wardenaar,
  // CC BY-SA 3.0 IGO). Units are 1,000 ly; the Sun sits 0.19 of the width below the centre.
  // phones and tablets get the 2048 px map: two WebGL pages (this one and the app) share their memory
  const light = window.matchMedia("(pointer: coarse)").matches;
  const tex = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/${light ? "galaxy_2k" : "galaxy"}.jpg`, (t) => {
    group.add(volumeFromMap(t.image as CanvasImageSource, rand));
    onTexture(t);
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  const disc = new THREE.Mesh(
    new THREE.PlaneGeometry(GALAXY_SIZE, GALAXY_SIZE),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  disc.rotation.x = -Math.PI / 2;
  group.add(disc);
  // a thin layer of stars above and below the disc gives it depth and sparkle
  const pos: number[] = [], col: number[] = [];
  for (let k = 0; k < 14000; k++) {
    const r = Math.sqrt(rand()) * 55;
    const a = rand() * Math.PI * 2;
    pos.push(r * Math.cos(a), (rand() - 0.5) * 2.2 * Math.exp(-r / 25), r * Math.sin(a));
    const warm = rand();
    col.push(1.0, 0.85 + 0.1 * warm, 0.7 + 0.25 * warm);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const discStars = new THREE.PointsMaterial({
    size: 0.18, map: glowTexture(), vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  fading.push({ mat: discStars, centre: new THREE.Vector3(), size: 100, base: 0.8 });
  group.add(new THREE.Points(geo, discStars));
  // a soft glow over the bar and bulge
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff0dc, transparent: true, opacity: 0.11, depthWrite: false, blending: THREE.AdditiveBlending }));
  core.scale.set(22, 22, 1);
  group.add(core);
  // from millions of light-years the map is a few pixels: a broad glow keeps the galaxy findable
  const far = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd9b0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  far.scale.set(70, 70, 1);
  group.add(far);
  farGlow = far.material;
  // the Sun: ~26,000 ly from the centre in the Orion Arm, at 6 o'clock on the map
  const sun = new THREE.Vector3(0, 0, 0.19 * GALAXY_SIZE);
  const neighbours = buildNeighbours(group, sun, tex, rand);
  return { group, sun, neighbours };
}

export interface Neighbour { name: string; sub: string; pos: THREE.Vector3 }

let farGlow: THREE.SpriteMaterial | null = null;

/** Star layers that fade with camera distance: far away they would pile up into a white blob. */
const fading: { mat: THREE.PointsMaterial; centre: THREE.Vector3; size: number; base: number }[] = [];

/** Galactic (l, b in degrees, d in kly) seen from the Sun -> position in the intro frame. */
function galactic(sun: THREE.Vector3, l: number, b: number, d: number): THREE.Vector3 {
  const up = new THREE.Vector3(0, 1, 0);
  const ex = sun.clone().negate().normalize(); // toward the galactic centre
  const ey = new THREE.Vector3().crossVectors(up, ex).normalize(); // toward l = 90°
  const L = THREE.MathUtils.degToRad(l), B = THREE.MathUtils.degToRad(b);
  return sun.clone()
    .addScaledVector(ex, d * Math.cos(B) * Math.cos(L))
    .addScaledVector(ey, d * Math.cos(B) * Math.sin(L))
    .addScaledVector(up, d * Math.sin(B));
}

function buildNeighbours(group: THREE.Group, sun: THREE.Vector3, tex: THREE.Texture, rand: () => number): Neighbour[] {
  const glow = glowTexture();
  const spiral = (pos: THREE.Vector3, size: number, tilt: number, spin: number, color: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    );
    m.position.copy(pos);
    m.lookAt(sun); // face the Sun, then tilt to the known inclination
    m.rotateZ(spin);
    m.rotateX(THREE.MathUtils.degToRad(tilt));
    group.add(m);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.copy(pos);
    halo.scale.set(size * 0.35, size * 0.35, 1);
    group.add(halo);
  };
  // an irregular dwarf: a lumpy cloud of stars with pink star-forming knots
  const cloud = (pos: THREE.Vector3, size: number, n: number, knot: THREE.Vector3 | null) => {
    const p: number[] = [], c: number[] = [];
    const lumps = Array.from({ length: 7 }, () => new THREE.Vector3(rand() - 0.5, (rand() - 0.5) * 0.4, rand() - 0.5).multiplyScalar(size * 0.6));
    for (let k = 0; k < n; k++) {
      const base = rand() < 0.45 ? new THREE.Vector3((rand() - 0.5) * size * 0.7, 0, (rand() - 0.5) * size * 0.16) : lumps[Math.floor(rand() * lumps.length)];
      const g = () => (rand() + rand() + rand() - 1.5) * size * 0.18;
      p.push(pos.x + base.x + g(), pos.y + base.y + g() * 0.5, pos.z + base.z + g());
      const pink = rand() < 0.05;
      c.push(pink ? 1 : 0.8, pink ? 0.6 : 0.86, pink ? 0.75 : 1);
    }
    if (knot) for (let k = 0; k < 150; k++) {
      const g = () => (rand() - 0.5) * size * 0.06;
      p.push(knot.x + g(), knot.y + g(), knot.z + g());
      c.push(1, 0.55, 0.7);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
    const mat = new THREE.PointsMaterial({
      size: size * 0.045, map: glow, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    fading.push({ mat, centre: pos.clone(), size, base: 0.85 });
    group.add(new THREE.Points(geo, mat));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xcfdcff, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.copy(pos);
    halo.scale.set(size * 1.1, size * 0.6, 1);
    group.add(halo);
  };
  const m31 = galactic(sun, 121.2, -21.6, 2540);
  const m33 = galactic(sun, 133.6, -31.3, 2730);
  const lmc = galactic(sun, 280.5, -32.9, 163);
  const smc = galactic(sun, 302.8, -44.3, 203);
  spiral(m31, 220, 77, 0.6, 0xffe9d0);
  spiral(m33, 60, 55, 1.9, 0xd8e2ff);
  cloud(lmc, 14, 4000, lmc.clone().add(new THREE.Vector3(2.5, 0.3, 1.5)));
  cloud(smc, 7, 2000, null);

  // far background: faint stars and a scatter of distant galaxies
  const bp: number[] = [];
  for (let k = 0; k < 2500; k++) {
    const v = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize().multiplyScalar(12000 + rand() * 3000);
    bp.push(v.x, v.y, v.z);
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute("position", new THREE.Float32BufferAttribute(bp, 3));
  group.add(new THREE.Points(bg, new THREE.PointsMaterial({ size: 1.3, sizeAttenuation: false, color: 0x9aa3b0, transparent: true, opacity: 0.7, depthWrite: false })));
  for (let k = 0; k < 40; k++) {
    const v = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize().multiplyScalar(9000 + rand() * 4000);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: rand() < 0.5 ? 0xffe2c0 : 0xc8d6ff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.copy(v);
    const sz = 60 + rand() * 120;
    sp.scale.set(sz, sz * (0.3 + rand() * 0.7), 1);
    group.add(sp);
  }
  return [
    { name: "Milky Way", sub: "our galaxy", pos: new THREE.Vector3(0, 0, 0) },
    { name: "Andromeda Galaxy", sub: "M31 · 2.5 million ly", pos: m31 },
    { name: "Triangulum Galaxy", sub: "M33 · 2.7 million ly", pos: m33 },
    { name: "Large Magellanic Cloud", sub: "163,000 ly", pos: lmc },
    { name: "Small Magellanic Cloud", sub: "200,000 ly", pos: smc },
  ];
}

/** Shows the start screen; resolves when the user starts the simulation. */
export interface IntroHooks {
  /** Runs inside the user's tap (start, help or skip): phones allow sound only from a gesture. */
  onGesture?: () => void;
  /** Plays the recorded narration of the Pale Blue Dot line; resolves when it ends. */
  narrate?: (url: string) => Promise<void>;
  /** Starts downloading a recording early. */
  preload?: (url: string) => void;
  /** The sound of the flash. */
  bang?: () => void;
}

export function showIntro(root: HTMLElement, hooks: IntroHooks = {}): Promise<IntroChoice> {
  // fetch the Pale Blue Dot picture now, so it is there when its moment comes
  const dotImg = new Image();
  dotImg.src = `${import.meta.env.BASE_URL}textures/pale_blue_dot.jpg`;
  hooks.preload?.(DOT_VOICE);
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.id = "intro";
    wrap.innerHTML = `
      <div class="intro-text" style="opacity:0">
        <div class="intro-title">Our Solar System</div>
        <div class="intro-sub">Живая модель по данным NASA: планеты, 1,6 млн астероидов, кометы, телескопы и зонды — в реальном времени</div>
        <div class="intro-actions">
          <button id="intro-start">Начать симуляцию</button>
          <button id="intro-help" class="ghost">Как пользоваться</button>
        </div>
        <div class="intro-note">Млечный Путь: ESA/Gaia/DPAC, Stefan Payne-Wardenaar (CC BY-SA 3.0 IGO). Соседи стоят на своих настоящих местах.</div>
      </div>
      <div id="intro-flash"></div>
      <div id="intro-era"><b>The Big Bang</b><span>13.8 billion years ago</span></div>
      <div id="intro-skip" style="opacity:0">Нажмите, чтобы пропустить</div>
      <div id="intro-gate">
        <div class="gate-brand"><img src="${import.meta.env.BASE_URL}logo.svg" alt="" /><div class="gate-name">Our Solar System</div><div class="gate-sub">Наша Солнечная система</div></div>
        <b>Нажмите, чтобы начать</b><span>лучше со звуком</span>
      </div>
      <div id="intro-dist" style="opacity:0"><b id="intro-ly">—</b><span>light-years from the Sun</span></div>
      <div id="intro-labels" style="opacity:0"></div>
      <div id="intro-here" style="opacity:0"><span class="ring"></span><b>Sun</b><span>You are here</span></div>`;
    root.appendChild(wrap);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    wrap.prepend(renderer.domElement);
    // if a phone drops the graphics under memory pressure, ask for them back instead of going black
    renderer.domElement.addEventListener("webglcontextlost", (e) => e.preventDefault());
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 40000);
    // resting pose: the galaxy sits in the upper part, text below
    const restPos = new THREE.Vector3(0, 58, -70); // from beyond the centre, so the Sun is in the upper half
    const restLook = new THREE.Vector3(0, -14, 0);
    // the galaxy map goes to the GPU as soon as it arrives, while the screen is still dark,
    // not on the first frame it is seen (that hitch fell right on Andromeda's entrance)
    const { group, sun, neighbours } = buildGalaxy((t) => renderer.initTexture(t));
    scene.add(group);
    // opening shot: just behind Andromeda, looking past it across the Local Group at the Milky Way
    const m31 = neighbours[1].pos;
    const side = new THREE.Vector3().crossVectors(m31, new THREE.Vector3(0, 1, 0)).normalize();
    const openPos = m31.clone().multiplyScalar(1 + 900 / m31.length()).addScaledVector(side, 230).add(new THREE.Vector3(0, 140, 0));
    const openLook = new THREE.Vector3(0, 0, 0);
    const OPEN_MS = 11000;
    camera.position.copy(openPos);
    camera.lookAt(openLook);
    const labelBox = wrap.querySelector<HTMLElement>("#intro-labels")!;
    const labels = neighbours.map((n) => {
      const el = document.createElement("div");
      el.className = "intro-gal";
      el.innerHTML = `<b>${n.name}</b><span>${n.sub}</span>`;
      labelBox.appendChild(el);
      return el;
    });
    const textEl = wrap.querySelector<HTMLElement>(".intro-text")!;
    const actionsEl = wrap.querySelector<HTMLElement>(".intro-actions")!;
    actionsEl.style.pointerEvents = "none";
    textEl.style.opacity = "0";
    const tmp = new THREE.Vector3();
    const look = new THREE.Vector3();
    let t0: number | null = null;
    let restSince = 0;
    const here = wrap.querySelector<HTMLElement>("#intro-here")!;
    const lyEl = wrap.querySelector<HTMLElement>("#intro-ly")!;
    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener("resize", onResize);
    const bang = createBigBang(window.innerWidth / window.innerHeight);
    let bangOn = true;
    let bang0: number | null = null;
    const flashEl = wrap.querySelector<HTMLElement>("#intro-flash")!;
    const eraEl = wrap.querySelector<HTMLElement>("#intro-era")!;
    const skipEl = wrap.querySelector<HTMLElement>("#intro-skip")!;
    const distEl = wrap.querySelector<HTMLElement>("#intro-dist")!;
    renderer.autoClear = false;
    renderer.compile(scene, camera); // shaders of the galaxy scene, before the show starts
    // a tap on the picture skips the opening and lands on the resting view
    renderer.domElement.addEventListener("pointerdown", () => {
      hooks.onGesture?.();
      if (!gateOpen) { openGate(); return; }
      if (leaving) return;
      markBangOver();
      const now = clock;
      bang0 = now - BANG_S * 1000;
      t0 = now - OPEN_MS;
    });

    let frame = 0;
    let leaving: { t0: number; choice: IntroChoice } | null = null;
    const v = new THREE.Vector3();
    const startPos = camera.position.clone();
    let clock = 0;
    let prev: number | null = null;
    let gateOpen = false;
    let bangSounded = false;
    const gateEl = wrap.querySelector<HTMLElement>("#intro-gate")!;
    const openGate = () => {
      if (gateOpen) return;
      gateOpen = true;
      skipEl.style.opacity = "1";
      hooks.onGesture?.();
      gateEl.classList.add("gone");
      window.setTimeout(() => gateEl.remove(), 900);
    };
    skipEl.style.opacity = "0";
    // on a phone the tap that opens the gate is followed by a click at the same spot, which used to
    // land on the still-invisible "Начать симуляцию" under it and skip the whole show
    gateEl.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); openGate(); });
    gateEl.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); });
    const loop = (realNow: number) => {
      if (!gateOpen) {
        // before the first tap: only the logo on black; the singularity appears with the tap
        renderer.clear();
        frame = requestAnimationFrame(loop);
        return;
      }
      // the show runs on its own clock: a stalled frame advances it by at most 0.1 s,
      // so on a slow device the explosion plays slower instead of being skipped
      clock += prev === null ? 0 : Math.min(realNow - prev, 100);
      prev = realNow;
      const now = clock;
      if (bang0 === null) bang0 = now;
      const bt = (now - bang0) / 1000;
      let bangVis = 0;
      if (bangOn) {
        const flash = bang.update(Math.min(bt, BANG_S));
        if (!bangSounded && bt >= 1.3) { bangSounded = true; hooks.bang?.(); }
        bangVis = bang.visibility(bt);
        flashEl.style.opacity = String(flash);
        eraEl.style.opacity = String(Math.max(0, Math.min(1, bt / 0.6, (3.8 - bt) / 0.8)));
        if (bangVis <= 0) {
          bangOn = false;
          bang.dispose();
          flashEl.remove();
          eraEl.remove();
        }
      }
      // the Local Group appears as the bang fades
      if (bangVis > 0 && bt < BANG_S - 1.5) {
        bang.camera.aspect = camera.aspect;
        bang.camera.updateProjectionMatrix();
        renderer.clear();
        renderer.render(bang.scene, bang.camera);
        distEl.style.opacity = "0";
        here.style.opacity = "0";
        labelBox.style.opacity = "0";
        frame = requestAnimationFrame(loop);
        return;
      }
      if (t0 === null) t0 = now;
      distEl.style.opacity = String(1 - bangVis);
      labelBox.style.opacity = String(1 - bangVis);
      const op = Math.min(1, (now - t0) / OPEN_MS);
      if (!leaving && op < 1) {
        // the approach: distance shrinks logarithmically, direction and aim blend to the resting pose
        const e = op < 0.5 ? 4 * op * op * op : 1 - (-2 * op + 2) ** 3 / 2;
        const d = Math.exp(Math.log(openPos.length()) + (Math.log(restPos.length()) - Math.log(openPos.length())) * e);
        tmp.copy(openPos).normalize().lerp(restPos.clone().normalize(), e).normalize();
        camera.position.copy(tmp).multiplyScalar(d);
        look.lerpVectors(openLook, restLook, Math.min(1, e * 1.15));
        camera.lookAt(look);
        restSince = now;
      } else if (!leaving) {
        const rt = (now - restSince) / 1000;
        // drift closer over half a minute and rock gently up and down, while the galaxy turns
        const closer = 1 - 0.3 * (1 - Math.exp(-rt / 18));
        const tilt = 0.22 * Math.sin(rt / 9);
        camera.position.copy(restPos).sub(restLook).applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt).multiplyScalar(closer).add(restLook);
        camera.lookAt(restLook);
        group.rotation.y = -rt / 45; // a slow turn
      }
      textEl.style.opacity = leaving ? "0" : String(Math.max(0, Math.min(1, (op - 0.75) / 0.2)));
      // the buttons answer only once they can be seen
      actionsEl.style.pointerEvents = !leaving && op > 0.9 ? "auto" : "none";
      skipEl.style.opacity = leaving || op > 0.7 ? "0" : "1";
      here.style.opacity = leaving ? "0" : String(Math.max(0, Math.min(1, (op - 0.85) / 0.15)));
      if (leaving) {
        // fly toward the Sun, then fade out
        const t = Math.min(1, (now - leaving.t0) / 3200);
        const ease = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
        const target = sun.clone().applyMatrix4(group.matrixWorld);
        // logarithmic approach: from tens of thousands of light-years down to light-days
        const dir = startPos.clone().sub(target);
        const d0 = dir.length();
        const d = Math.exp(Math.log(d0) + (Math.log(0.0002) - Math.log(d0)) * ease);
        camera.position.copy(target).addScaledVector(dir.normalize(), d);
        camera.lookAt(target);
        if (dot) dot.style.opacity = String(Math.max(0, (t - 0.82) / 0.18));
        else wrap.style.opacity = String(1 - Math.max(0, (t - 0.82) / 0.18));
        if (t >= 1) {
          cancelAnimationFrame(frame);
          window.removeEventListener("resize", onResize);
          renderer.dispose();
          renderer.forceContextLoss();
          wrap.remove();
          const choice = leaving.choice;
          if (dot) playPaleBlueDot(dot, hooks).then(() => resolve(choice));
          else resolve(choice);
          return;
        }
      }
      for (const f of fading) {
        const dist = camera.position.distanceTo(tmp.copy(f.centre).applyMatrix4(group.matrixWorld));
        f.mat.opacity = f.base * Math.max(0, Math.min(1, (f.size * 8 - dist) / (f.size * 5)));
      }
      if (farGlow) farGlow.opacity = 0.55 * Math.max(0, Math.min(1, (camera.position.length() - 400) / 800));
      renderer.clear();
      renderer.render(scene, camera);
      if (bangVis > 0) {
        // the last of the cooling matter thins out over the galaxies
        bang.scene.traverse((o) => {
          if (o instanceof THREE.Points || o instanceof THREE.Sprite) (o.material as THREE.Material).opacity *= bangVis;
        });
        renderer.render(bang.scene, bang.camera);
      }
      const sunWorld = sun.clone().applyMatrix4(group.matrixWorld);
      const ly = camera.position.distanceTo(sunWorld) * 1000;
      lyEl.textContent = ly >= 1 ? Math.round(ly).toLocaleString("ru-RU") : ly.toLocaleString("ru-RU", { maximumSignificantDigits: 2 });
      v.copy(sun).applyMatrix4(group.matrixWorld).project(camera);
      neighbours.forEach((n, i) => {
        v.copy(n.pos).applyMatrix4(group.matrixWorld).project(camera);
        const on = v.z < 1 && Math.abs(v.x) < 0.92 && v.y < 0.8 && v.y > -0.92;
        // the Milky Way label only while we are still outside it
        let fade = i === 0 ? 1 - Math.max(0, Math.min(1, (op - 0.55) / 0.2)) : 1;
        // the Magellanic Clouds crowd the Milky Way label from far away
        if (i >= 3 && camera.position.length() > 700) fade = 0;
        labels[i].style.opacity = on && !leaving ? String(fade) : "0";
        labels[i].style.transform = `translate(${((v.x + 1) / 2) * window.innerWidth}px, ${((1 - v.y) / 2) * window.innerHeight}px)`;
      });
      v.copy(sun).applyMatrix4(group.matrixWorld).project(camera);
      here.style.transform = `translate(${((v.x + 1) / 2) * window.innerWidth}px, ${((1 - v.y) / 2) * window.innerHeight}px)`;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    let dot: HTMLElement | null = null;
    const leave = (choice: IntroChoice) => {
      hooks.onGesture?.();
      if (leaving) return;
      markBangOver();
      if (choice === "start" && paleBlueDotDue()) {
        dot = paleBlueDotCard();
        root.appendChild(dot);
      }
      startPos.copy(camera.position);
      leaving = { t0: clock, choice };
      wrap.classList.add("leaving");
    };
    wrap.querySelector("#intro-start")!.addEventListener("click", () => leave("start"));
    wrap.querySelector("#intro-help")!.addEventListener("click", () => leave("help"));
  });
}

// ---------- the Pale Blue Dot ----------
// After the flight into the Solar System, once a day: Voyager 1's picture of Earth from six billion
// kilometres, with a line from Carl Sagan. A tap or 12 seconds moves on.

const DOT_KEY = "paleBlueDotShown";

function paleBlueDotDue(): boolean {
  try {
    const last = Number(localStorage.getItem(DOT_KEY) ?? 0);
    return Date.now() - last > 20 * 3600 * 1000;
  } catch {
    return true;
  }
}

function paleBlueDotCard(): HTMLElement {
  const el = document.createElement("div");
  el.id = "pale-dot";
  el.style.opacity = "0";
  el.innerHTML = `
    <div class="pd-photo" style="background-image:url(${import.meta.env.BASE_URL}textures/pale_blue_dot.jpg)"></div>
    <div class="pd-ring"></div>
    <figure class="pd-quote">
      <blockquote>Look again at that dot. That's here. That's home. That's us.</blockquote>
      <div class="pd-ru">«Взгляните ещё раз на эту точку. Это здесь. Это наш дом. Это мы».</div>
      <figcaption>— Carl Sagan, <i>Pale Blue Dot</i>, 1994</figcaption>
    </figure>
    <div class="pd-note">Земля с расстояния 6 млрд км: снимок «Вояджера-1», 14 февраля 1990 г. (NASA/JPL-Caltech). Нажмите, чтобы продолжить</div>`;
  return el;
}

function playPaleBlueDot(el: HTMLElement, hooks: IntroHooks): Promise<void> {
  try { localStorage.setItem(DOT_KEY, String(Date.now())); } catch { /* private mode */ }
  el.classList.add("playing");
  return new Promise((done) => {
    let finished = false;
    let speaking = false;
    const shownAt = performance.now();
    // the narrator reads the line once it is on screen; the card waits for the end of the reading
    window.setTimeout(() => {
      if (finished || !hooks.narrate) return;
      speaking = true;
      hooks.narrate(DOT_VOICE).catch(() => undefined).finally(() => {
        speaking = false;
        // a moment of quiet after the voice, and never less than 12 s on screen (sound may be off)
        window.setTimeout(finish, Math.max(2500, 12000 - (performance.now() - shownAt)));
      });
    }, 3200);
    const finish = () => {
      if (finished) return;
      finished = true;
      el.style.transition = "opacity 1.2s";
      el.style.opacity = "0";
      setTimeout(() => { el.remove(); }, 1300);
      done();
    };
    // give the reader a moment before a tap counts, so the click that started the flight does not skip it
    setTimeout(() => el.addEventListener("pointerdown", finish), 600);
    setTimeout(() => { if (!speaking) finish(); }, 12000);
    setTimeout(finish, 25000); // in case a speech engine never reports its end
  });
}

// ---------- the narrator ----------
// The line in Russian, recorded once with a neural text-to-speech voice (Microsoft Edge,
// ru-RU-DmitryNeural, via the edge-tts tool): the same calm reading on every device.
// It is a synthetic narrator, not an imitation of Carl Sagan's voice.
const DOT_VOICE = `${import.meta.env.BASE_URL}audio/pale_blue_dot_ru.mp3`;
