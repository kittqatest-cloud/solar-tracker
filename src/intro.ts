// Start screen: it opens with the Big Bang (src/bigbang.ts); then, from the Local Group (Andromeda, Triangulum, the Magellanic Clouds) the camera
// closes in on the Milky Way, which then turns slowly with "You are here" at the Solar System.
// Neighbours sit at their real directions and distances (galactic l, b, d from the Sun).
// The galaxy is ESA's Gaia map given real thickness (src/galaxyVolume.ts): a barred spiral about
// 100,000 light-years across, the Sun ~26,600 ly from the centre in the Orion Arm. Not a photo:
// nobody has ever seen it from outside. At rest it can be turned and brought closer.
import * as THREE from "three";
import { mulberry32 } from "./noise";
import { BANG_FADE_S, BANG_S, createBigBang, ERAS } from "./bigbang";
import { createGalaxy, type GalaxyVolume, GALAXY_SIZE, spiralMaterial, SUN_Z, sunSurroundings } from "./galaxyVolume";

export type IntroChoice = "start" | "help";

let markBangOver: () => void = () => {};
/** Resolves when the show is over: the galaxy has come to rest, or the user skipped or started. The
 *  app builds itself then, under the slowly turning galaxy, so it is ready when it is asked for. */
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

/** A blinding little disc with a warm halo that dies out smoothly, for the Sun at the end of the flight. */
function sunGlare(): THREE.CanvasTexture {
  const n = 256, c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d")!, img = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2), edge = Math.max(0, 1 - r) ** 2;
    const core = Math.exp(-((r / 0.05) ** 2)) * 1.6, halo = (0.05 / (r + 0.05)) ** 1.25 * edge, o = (y * n + x) * 4;
    img.data[o] = 255 * Math.min(1, core + halo * 1.15);
    img.data[o + 1] = 255 * Math.min(1, core + halo * 0.82);
    img.data[o + 2] = 255 * Math.min(1, core + halo * 0.5);
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Galaxy { volume: GalaxyVolume; group: THREE.Group; sun: THREE.Vector3; neighbours: Neighbour[]; near: ReturnType<typeof sunSurroundings> }

function buildGalaxy(px: { value: number }, onReady: () => void): Galaxy {
  const rand = mulberry32(2026);
  const group = new THREE.Group();
  // ESA's Gaia map of the Milky Way (data/prepare_galaxy.py; ESA/Gaia/DPAC, Stefan Payne-Wardenaar,
  // CC BY-SA 3.0 IGO). Units are 1,000 ly.
  const light = window.matchMedia("(pointer: coarse)").matches;
  const volume = createGalaxy(px, rand, light, onReady);
  group.add(volume.stars);
  // from millions of light-years the map is a few pixels: a broad glow keeps the galaxy findable
  const far = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd9b0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  far.scale.set(70, 70, 1);
  group.add(far);
  farGlow = far.material;
  const sun = new THREE.Vector3(0, 0, SUN_Z);
  const neighbours = buildNeighbours(group, sun, volume, rand);
  const near = sunSurroundings(rand, light);
  near.group.position.copy(sun);
  group.add(near.group);
  return { volume, group, sun, neighbours, near };
}

export interface Neighbour { name: string; sub: string; pos: THREE.Vector3 }

/** Places inside the galaxy, named once it is at rest; x and y as on ESA's labelled map (0..1). */
const PLACES = [
  { name: "Sagittarius A*", sub: "black hole, 4 million Suns", x: 0.5, y: 0.5 },
  { name: "Perseus Arm", sub: "", x: 0.321, y: 0.632 },
  { name: "Outer Arm", sub: "", x: 0.259, y: 0.677 },
  { name: "Centaurus Arm", sub: "", x: 0.623, y: 0.596 },
  { name: "Sagittarius Arm", sub: "", x: 0.661, y: 0.632 },
].map((p) => ({ ...p, pos: new THREE.Vector3((p.x - 0.5) * GALAXY_SIZE, 0, (p.y - 0.5) * GALAXY_SIZE) }));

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

function buildNeighbours(group: THREE.Group, sun: THREE.Vector3, volume: GalaxyVolume, rand: () => number): Neighbour[] {
  const glow = glowTexture();
  const spiral = (pos: THREE.Vector3, size: number, tilt: number, spin: number, color: number, heart: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      spiralMaterial(volume.light, volume.dust, color, heart),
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
  spiral(m31, 220, 77, 0.6, 0xdfe6ff, 0xffd9a8);
  spiral(m33, 60, 55, 1.9, 0xbfd2ff, 0xfff0dc);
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

/** Length of the flight into the galaxy, ms, and the share of it after which it waits for the app. */
const DIVE_MS = 6200, HOLD = 0.8;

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
  /** Is the app built and ready to be shown? The flight cruises on among the stars until it is. */
  ready?: () => boolean;
  /** The start screen begins to dissolve: the app should start drawing. */
  reveal?: () => void;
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
        <div class="intro-note">Млечный Путь: ESA/Gaia/DPAC, Stefan Payne-Wardenaar (CC BY-SA 3.0 IGO). Соседи стоят на своих настоящих местах. Галактику можно вращать и приближать.</div>
      </div>
      <div id="intro-flash"></div>
      <div id="intro-era"></div>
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
    const px = { value: 800 };
    const fit = () => {
      // an upright phone sees a narrow strip: step back and look more from above, so the arms fit in
      const tall = THREE.MathUtils.clamp(1 / camera.aspect - 1, 0, 1);
      restPos.set(0, 58 + 62 * tall, -70 - 22 * tall);
      restLook.set(0, -14 - 14 * tall, 0);
      px.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    };
    fit();
    const { volume, group, sun, neighbours, near } = buildGalaxy(px, () => {
      volume.warm(renderer);
      renderer.compile(scene, camera);
    });
    scene.add(group);
    // the Sun itself: a star that brightens as the flight comes in
    const sunStar = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunGlare(), transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    sunStar.position.copy(sun);
    sunStar.renderOrder = 9;
    group.add(sunStar);
    // opening shot: just behind Andromeda, looking past it across the Local Group at the Milky Way
    const m31 = neighbours[1].pos;
    const side = new THREE.Vector3().crossVectors(m31, new THREE.Vector3(0, 1, 0)).normalize();
    const openPos = m31.clone().multiplyScalar(1 + 900 / m31.length()).addScaledVector(side, 230).add(new THREE.Vector3(0, 140, 0));
    const openLook = new THREE.Vector3(0, 0, 0);
    const OPEN_MS = 11000;
    camera.position.copy(openPos);
    camera.lookAt(openLook);
    const labelBox = wrap.querySelector<HTMLElement>("#intro-labels")!;
    const places = window.innerWidth < 600 ? PLACES.filter((p) => p.name !== "Outer Arm") : PLACES;
    const labels = [...neighbours, ...places].map((n, i) => {
      const el = document.createElement("div");
      el.className = i < neighbours.length ? "intro-gal" : "intro-gal place";
      el.innerHTML = `<b>${n.name}</b><span>${n.sub}</span>`;
      el.style.opacity = "0";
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
      fit();
    };
    window.addEventListener("resize", onResize);
    const bang = createBigBang();
    // black between the bang and the galaxies, lifted slowly, so one grows out of the other
    const veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ color: 0, transparent: true, depthTest: false, depthWrite: false }));
    const veilScene = new THREE.Scene(), veilCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    veilScene.add(veil);
    let bangOn = true;
    let bang0: number | null = null;
    const flashEl = wrap.querySelector<HTMLElement>("#intro-flash")!;
    const eraEl = wrap.querySelector<HTMLElement>("#intro-era")!;
    const skipEl = wrap.querySelector<HTMLElement>("#intro-skip")!;
    const distEl = wrap.querySelector<HTMLElement>("#intro-dist")!;
    renderer.autoClear = false;
    renderer.compile(scene, camera); // shaders of the galaxy scene, before the show starts
    bang.warm(renderer);
    // a tap on the picture skips the opening and lands on the resting view
    renderer.domElement.addEventListener("pointerdown", () => {
      hooks.onGesture?.();
      if (!gateOpen) { openGate(); return; }
      if (leaving || resting) return;
      markBangOver();
      const now = clock;
      bang0 = now - BANG_S * 1000;
      t0 = now - OPEN_MS;
      restSince = now;
    });

    // at rest the galaxy can be turned with a finger or the mouse and brought closer with a pinch or the wheel
    const turn = { yaw: 0, pitch: 0, zoom: 1, vYaw: 0, vPitch: 0 };
    let resting = false;
    const fingers = new Map<number, { x: number; y: number }>();
    const canvas = renderer.domElement;
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const zoomBy = (k: number) => { turn.zoom = THREE.MathUtils.clamp(turn.zoom * k, 0.35, 1.7); };
    canvas.addEventListener("pointerdown", (e) => {
      if (!resting || leaving) return;
      canvas.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    canvas.addEventListener("pointermove", (e) => {
      const f = fingers.get(e.pointerId);
      if (!f || leaving) return;
      const before = fingers.size > 1 ? spread() : 0, k = 3.2 / Math.min(window.innerWidth, window.innerHeight);
      const dx = e.clientX - f.x, dy = e.clientY - f.y;
      f.x = e.clientX; f.y = e.clientY;
      if (fingers.size > 1) { zoomBy(before / Math.max(spread(), 1)); return; }
      turn.vYaw = dx * k; turn.vPitch = dy * k * 0.7;
      turn.yaw += turn.vYaw; turn.pitch += turn.vPitch;
    });
    for (const type of ["pointerup", "pointercancel"] as const) canvas.addEventListener(type, (e) => fingers.delete(e.pointerId));
    canvas.addEventListener("wheel", (e) => { if (resting && !leaving) { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.001)); } }, { passive: false });

    let frame = 0;
    let leaving: { p: number; choice: IntroChoice; held: number } | null = null;
    let revealed = false;
    let restTold = false;
    const reveal = () => { if (!revealed) { revealed = true; hooks.reveal?.(); } };
    let frameMs = 0;
    const v = new THREE.Vector3();
    const startPos = camera.position.clone(), leaveLook = new THREE.Vector3(), tmp2 = new THREE.Vector3();
    let leaveAt = 0;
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
      frameMs = prev === null ? 0 : Math.min(realNow - prev, 250); // the flight keeps its length on slow devices
      clock += Math.min(frameMs, 100);
      prev = realNow;
      const now = clock;
      if (bang0 === null) bang0 = now;
      const bt = (now - bang0) / 1000;
      let bangVis = 0;
      if (bangOn) {
        if (!bangSounded && bt >= 1.3) { bangSounded = true; hooks.bang?.(); }
        bangVis = bang.visibility(bt);
        const era = ERAS.find((e) => bt >= e.from && bt < e.to);
        if (era) {
          if (eraEl.dataset.era !== era.title) {
            eraEl.dataset.era = era.title;
            eraEl.innerHTML = `<b>${era.title}</b><span>${era.sub}</span>`;
          }
          eraEl.style.opacity = String(Math.max(0, Math.min(1, (bt - era.from) / 0.7, (era.to - bt) / 0.7)));
        } else eraEl.style.opacity = "0";
        if (bangVis <= 0) {
          bangOn = false;
          bang.dispose();
          veil.geometry.dispose();
          veil.material.dispose();
          flashEl.remove();
          eraEl.remove();
        }
      }
      // the Local Group appears as the bang fades
      if (bangVis > 0 && bt < BANG_S - BANG_FADE_S) {
        renderer.clear();
        flashEl.style.opacity = String(bang.render(renderer, bt, 1, camera.aspect));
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
        if (rt > 0.8 && !restTold) { restTold = true; markBangOver(); }
        // drift closer over half a minute and rock gently up and down, while the galaxy turns
        resting = true;
        if (!fingers.size) { // let go: it glides on and settles
          const drag = Math.exp(-frameMs / 320);
          turn.vYaw *= drag; turn.vPitch *= drag;
          turn.yaw += turn.vYaw; turn.pitch += turn.vPitch;
        }
        turn.pitch = THREE.MathUtils.clamp(turn.pitch, -1.5, 0.55); // from below the disc to straight above it
        const closer = (1 - 0.3 * (1 - Math.exp(-rt / 18))) * turn.zoom;
        const tilt = 0.22 * Math.sin(rt / 9) * (1 - Math.min(1, Math.abs(turn.pitch) * 2)) + turn.pitch;
        camera.position.copy(restPos).sub(restLook).applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt).multiplyScalar(closer).add(restLook);
        camera.lookAt(restLook);
        group.rotation.y = turn.yaw - rt / 45; // a slow turn
        look.copy(restLook);
      }
      textEl.style.opacity = leaving ? "0" : String(Math.max(0, Math.min(1, (op - 0.75) / 0.2)));
      // the buttons answer only once they can be seen
      actionsEl.style.pointerEvents = !leaving && op > 0.9 ? "auto" : "none";
      skipEl.style.opacity = leaving || op > 0.7 ? "0" : "1";
      here.style.opacity = leaving ? "0" : String(Math.max(0, Math.min(1, (op - 0.85) / 0.15)));
      if (leaving) {
        // Down into the disc: the path swings round to the outer side and flattens out, so we enter
        // the galaxy edge-on, with its bright centre behind the Sun and stars streaming past.
        const ready = hooks.ready?.() ?? true;
        leaving.held += ready || leaving.p < HOLD ? 0 : frameMs;
        const limit = ready || leaving.held > 45_000 ? 1 : HOLD;
        // slow down before the hold, so waiting looks like cruising and not like a stop
        const ease1 = limit < 1 ? Math.min(1, Math.max(0.0, (limit - leaving.p) / 0.12)) : 1;
        leaving.p = Math.min(limit, leaving.p + (frameMs / DIVE_MS) * ease1);
        const t = leaving.p, ease = t * t * t * (t * (6 * t - 15) + 10);
        const target = tmp2.copy(sun).applyMatrix4(group.matrixWorld);
        const from = v.copy(startPos).sub(target), d0 = from.length();
        const outward = Math.atan2(target.x, target.z);
        const az0 = Math.atan2(from.x, from.z), el0 = Math.asin(from.y / d0);
        let turn = outward + 0.5 - az0;
        turn = THREE.MathUtils.euclideanModulo(turn + Math.PI, Math.PI * 2) - Math.PI;
        const swing = THREE.MathUtils.smootherstep(t, 0, 0.72);
        const az = az0 + turn * swing + Math.max(0, now - leaveAt) * 0.000006, el = el0 + (0.13 - el0) * swing;
        // even steps on a logarithmic scale: from tens of thousands of light-years to a fraction of one
        const d = Math.exp(Math.log(d0) + (Math.log(0.0006) - Math.log(d0)) * ease);
        camera.position.set(target.x + d * Math.cos(el) * Math.sin(az), target.y + d * Math.sin(el), target.z + d * Math.cos(el) * Math.cos(az));
        look.lerpVectors(leaveLook, target, THREE.MathUtils.smootherstep(t, 0, 0.45));
        camera.lookAt(look);
        const bright = THREE.MathUtils.smoothstep(t, 0.45, 1);
        sunStar.material.opacity = bright;
        sunStar.scale.setScalar(Math.max(1e-9, d * (0.12 + 3.2 * bright ** 4)));
        const out = THREE.MathUtils.smootherstep(t, 0.84, 1);
        if (out > 0 && !dot) reveal();
        if (dot) dot.style.opacity = String(out);
        else wrap.style.opacity = String(1 - out);
        if (t >= 1) {
          cancelAnimationFrame(frame);
          window.removeEventListener("resize", onResize);
          scene.traverse((o) => {
            const m = o as THREE.Mesh;
            m.geometry?.dispose();
            if (m.material) for (const x of [m.material].flat()) x.dispose();
          });
          volume.dispose();
          renderer.dispose();
          renderer.forceContextLoss();
          wrap.remove();
          const choice = leaving.choice;
          if (dot) playPaleBlueDot(dot, hooks, reveal).then(() => resolve(choice));
          else resolve(choice);
          return;
        }
      }
      // the near plane follows the camera in: the last stars are light-days away
      const toSun = camera.position.distanceTo(tmp.copy(sun).applyMatrix4(group.matrixWorld));
      camera.near = Math.min(0.1, toSun * 0.002);
      camera.updateProjectionMatrix();
      near.update(toSun);
      for (const f of fading) {
        const dist = camera.position.distanceTo(tmp.copy(f.centre).applyMatrix4(group.matrixWorld));
        f.mat.opacity = f.base * Math.max(0, Math.min(1, (f.size * 8 - dist) / (f.size * 5)));
      }
      // from millions of light-years the stars merge into the soft glow instead of a white blot
      const starry = 1 - 0.97 * THREE.MathUtils.smoothstep(camera.position.length(), 160, 700);
      // seen edge-on from inside, tens of thousands of stars line up: dim them so the band keeps its colour
      const inside = (1 - THREE.MathUtils.smoothstep(Math.abs(camera.position.y), 0.5, 12)) * (1 - THREE.MathUtils.smoothstep(camera.position.length(), 50, 90));
      for (const m of volume.starMats) {
        m.uniforms.uFade.value = starry * (1 - 0.5 * inside);
        m.uniforms.uHaze.value = 0.06 * inside;
      }
      if (farGlow) farGlow.opacity = 0.55 * Math.max(0, Math.min(1, (camera.position.length() - 400) / 800));
      renderer.clear();
      volume.render(renderer, camera, group.matrixWorld, 1.8 - 0.6 * inside);
      renderer.render(scene, camera);
      if (bangVis > 0) {
        // the web of young galaxies thins out as our own neighbourhood comes up behind it
        veil.material.opacity = bangVis;
        renderer.render(veilScene, veilCam);
        flashEl.style.opacity = String(bang.render(renderer, bt, bangVis, camera.aspect));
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
      const named = leaving ? 0 : THREE.MathUtils.smoothstep(now - restSince, 1200, 2600) * (op < 1 ? 0 : 1)
        * THREE.MathUtils.smoothstep(Math.abs(camera.position.y) / camera.position.length(), 0.28, 0.45); // edge-on the names would pile up
      places.forEach((p, i) => {
        const el = labels[neighbours.length + i];
        v.copy(p.pos).applyMatrix4(group.matrixWorld).project(camera);
        const on = v.z < 1 && Math.abs(v.x) < 1 - 110 / window.innerWidth && v.y < 0.95 && v.y > -0.1;
        el.style.opacity = on ? String(named) : "0";
        el.style.transform = `translate(${((v.x + 1) / 2) * window.innerWidth}px, ${((1 - v.y) / 2) * window.innerHeight}px)`;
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
      leaveLook.copy(look);
      leaveAt = clock;
      leaving = { p: 0, choice, held: 0 };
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

function playPaleBlueDot(el: HTMLElement, hooks: IntroHooks, reveal: () => void): Promise<void> {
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
      reveal();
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
