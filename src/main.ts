import "./depth";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { AsteroidCloud } from "./asteroids";
import { SpaceAudio } from "./audio";
import { bangOver, type IntroChoice, showIntro } from "./intro";
import {
  CLASS_TEXT, DEEP_PROBES, FAR_GROUPS, MISSION_INFO, moonGeocentric, PLANET_FACTS, PLANET_GENITIVE, REAL_EVENTS, SATELLITES, SEARCH_ALIASES, spacecraftGeocentric, TELESCOPES,
} from "./bodies";
import {
  type Approach, type Fireball, type ImpactObject, loadBeltFull, loadData, loadDebris, loadFar, type MissionCraft, type MoonData,
  type VirtualImpactor,
} from "./data";
import { bestImpactDate, buildImpact, impactEffects, scenarioTrajectory, trackTrajectory, type Trajectory } from "./impact";
import {
  asteroidMassKg, COMPOSITION, compGroup, deflect, type Deflection, HUBBLE_MISSIONS, type Landing, MOON_LANDINGS, SAMPLE_MISSIONS,
} from "./missions";
import { isProcedural, loadModel, ModelViewer, MODEL_FILES, studioEnvironment } from "./modelViewer";
import { MissionCamera } from "./missionCamera";
import { framingBox } from "./modelKit";
import { DEBRIS_ORIGIN, type Omm, satPosition, SatelliteCloud, type SatSource } from "./satellites";
import { type CaptureMethod, CleanupMission, type CleanupFrame, DERELICT_INFO, METHODS } from "./cleanup";
import { DERELICTS_FALLBACK } from "./derelictsFallback";
import { MoonLanding, SITES } from "./moonLanding";
import { AsteroidSample, ROCKS } from "./asteroidSample";
import { HubbleRepair } from "./hubbleRepair";
import { startGuide } from "./guide";
import { Sizes } from "./sizes";
import { MarsLanding } from "./marsLanding";
import { VoyagerTour } from "./voyagerTour";
import { Docking } from "./docking";
import { PlanetHunt } from "./planetHunt";
import { Apophis, Eclipse } from "./bigEvents";
import { CometLanding } from "./cometLanding";
import { bindPassport, celebrate, earn, flown, passportHtml, rankOf, type Stamp, STAMPS, stampCount, visitMoon } from "./passport";
import { clock, day, savedPlace, SKY_NAMES, SkyTonight } from "./skyTonight";
import { guessCity, night, passes, sights } from "./skyMath";
import { TARGETS as STARS } from "./transit";
import { foldOnSky, makeSheet } from "./sheets";
import type { Game, GameHost } from "./stage";
import {
  AU_KM, dateFromJd, diameterFromH, distance, jdFromDate, K_GAUSS, LD_AU, orbitPath, periodDays,
  positionFromE, solveKepler, type Vec3,
} from "./orbit";
import { PLANETS, planetElements, planetPosition } from "./planets";
import { updateDetailedMaps,
  createDustDisk, createMoon, createOortCloud, createPlanet, createRing, createSatellite, createSky, createSun, eclipticToLatLon,
  latLonToEcliptic, type PlanetVisual, rockGeometry,
  orientation as poleOf,
} from "./visuals";

/** Planet-centred position of a moon (ecliptic AU) from Horizons osculating elements. */
function satOffset(m: MoonData, jd: number): Vec3 {
  const el = { a: m.a, e: m.e, i: m.i, node: m.node, peri: m.peri, m0: m.m0, epoch: m.epoch };
  return positionFromE(el, solveKepler(m.m0 + m.n * (jd - m.epoch), m.e));
}

// ---------- helpers ----------

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
// wide range for impact scenarios (Sentry dates reach the 2880s); accuracy drops far from today
const JD_MIN = jdFromDate(new Date("1800-01-01T00:00:00Z"));
const JD_MAX = jdFromDate(new Date("3000-01-01T00:00:00Z"));
const JD_GOOD_FROM = jdFromDate(new Date("1950-01-01T00:00:00Z"));
const JD_GOOD_TO = jdFromDate(new Date("2050-01-01T00:00:00Z"));
const SUN_RADIUS = 695_700 / AU_KM;
const MOON_RADIUS = 1737.4 / AU_KM;

/** Ecliptic (x, y, z) to three.js (x, z, -y), so the ecliptic plane is horizontal. */
function toV3(p: Vec3, v = new THREE.Vector3()): THREE.Vector3 {
  return v.set(p[0], p[2], -p[1]);
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

const nf = (digits: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: digits });
const fmtKm = (km: number) => `${nf(0).format(km)} км`;

function fmtDistance(au: number): string {
  if (au < 0.001) return fmtKm(au * AU_KM);
  if (au < 0.02) return `${fmtKm(au * AU_KM)} · ${nf(1).format(au / LD_AU)} LD`;
  if (au < 0.3) return `${nf(2).format((au * AU_KM) / 1e6)} млн км · ${nf(0).format(au / LD_AU)} LD`;
  return `${nf(3).format(au)} а. е. · ${nf(0).format((au * AU_KM) / 1e6)} млн км`;
}

function fmtSize(km: number): string {
  return km < 1 ? `${nf(0).format(km * 1000)} м` : `${nf(1).format(km)} км`;
}

function sizeText(diameter: number | null, h: number | null, short = false): string {
  if (diameter) return short ? fmtSize(diameter) : `${fmtSize(diameter)} (измерен)`;
  if (h == null) return "неизвестен";
  const [lo, hi] = diameterFromH(h);
  return short ? `${fmtSize(lo)}–${fmtSize(hi)}` : `${fmtSize(lo)} – ${fmtSize(hi)} (оценка по яркости)`;
}

function fmtYears(y: number): string {
  return `${y.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} года`;
}

const pad = (n: number) => String(n).padStart(2, "0");
function fmtUtc(jd: number, seconds = true): string {
  const d = dateFromJd(jd);
  const s = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  return seconds ? `${s}:${pad(d.getUTCSeconds())}` : s;
}

function fmtLocal(jd: number): string {
  return dateFromJd(jd).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function spriteTexture(draw: (g: CanvasRenderingContext2D, s: number) => void, s = 64): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = s;
  draw(c.getContext("2d")!, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const discTex = spriteTexture((g, s) => {
  g.strokeStyle = "#fff";
  g.lineWidth = 4;
  g.beginPath();
  g.arc(s / 2, s / 2, s / 2 - 8, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "#fff";
  g.beginPath();
  g.arc(s / 2, s / 2, 9, 0, Math.PI * 2);
  g.fill();
});
const diamondTex = spriteTexture((g, s) => {
  g.strokeStyle = "#fff";
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(s / 2, 8); g.lineTo(s - 8, s / 2); g.lineTo(s / 2, s - 8); g.lineTo(8, s / 2);
  g.closePath();
  g.stroke();
});
const bracketTex = spriteTexture((g, s) => {
  // selection: a thin ring
  g.strokeStyle = "#fff";
  g.lineWidth = 5;
  g.beginPath();
  g.arc(s / 2, s / 2, s / 2 - 6, 0, Math.PI * 2);
  g.stroke();
}, 128);
/** A plain glow without rays, for flashes and engines. */
const softGlow = spriteTexture((g, s) => {
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  for (const [at, color] of [[0, "rgba(255,250,235,1)"], [0.15, "rgba(255,225,160,0.7)"], [0.45, "rgba(255,160,70,0.2)"], [1, "rgba(255,130,40,0)"]] as [number, string][]) grad.addColorStop(at, color);
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
}, 128);
const glowTex = spriteTexture((g, s) => {
  const c = s / 2;
  const disc = (stops: [number, string][]) => {
    const grad = g.createRadialGradient(c, c, 0, c, c, c);
    for (const [at, color] of stops) grad.addColorStop(at, color);
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  };
  disc([[0, "rgba(255,236,200,0.5)"], [0.1, "rgba(255,206,130,0.34)"], [0.3, "rgba(255,160,70,0.12)"], [1, "rgba(255,130,40,0)"]]);
  // fine rays, as a camera sees a bright star
  g.globalCompositeOperation = "lighter";
  for (let k = 0; k < 6; k++) {
    g.save();
    g.translate(c, c);
    g.rotate((k * Math.PI) / 6 + 0.26);
    const len = k % 3 === 0 ? c * 0.95 : c * 0.55;
    const ray = g.createLinearGradient(-len, 0, len, 0);
    ray.addColorStop(0, "rgba(255,190,110,0)");
    ray.addColorStop(0.5, `rgba(255,232,190,${k % 3 === 0 ? 0.55 : 0.28})`);
    ray.addColorStop(1, "rgba(255,190,110,0)");
    g.fillStyle = ray;
    g.beginPath();
    g.moveTo(-len, 0); g.lineTo(0, 1.6); g.lineTo(len, 0); g.lineTo(0, -1.6);
    g.fill();
    g.restore();
  }
  disc([[0, "rgba(255,255,250,1)"], [0.045, "rgba(255,250,232,1)"], [0.1, "rgba(255,226,160,0.4)"], [0.2, "rgba(255,190,100,0)"]]);
}, 256);

function marker(tex: THREE.Texture, color: number, size: number, additive = false): THREE.Sprite {
  const m = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, color, sizeAttenuation: false, depthWrite: false, depthTest: false, transparent: true,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  }));
  m.scale.setScalar(size);
  m.renderOrder = 5;
  return m;
}

// names drawn on the map are in English; menus and cards stay in Russian
const MAP_NAMES: Record<string, string> = {
  sun: "Sun", mercury: "Mercury", venus: "Venus", earth: "Earth", mars: "Mars", jupiter: "Jupiter",
  saturn: "Saturn", uranus: "Uranus", neptune: "Neptune", moon: "Moon",
  jwst: "James Webb", euclid: "Euclid", gaia: "Gaia", tess: "TESS", chandra: "Chandra",
  hubble: "Hubble", spitzer: "Spitzer", kepler: "Kepler", roman: "Roman",
  voyager1: "Voyager 1", voyager2: "Voyager 2", newhorizons: "New Horizons",
  mro: "MRO", odyssey: "Mars Odyssey", tgo: "TGO", mex: "Mars Express", hope: "Hope", juno: "Juno", lro: "LRO",
  chandrayaan2: "Chandrayaan-2", danuri: "Danuri", bepi: "BepiColombo", juice: "JUICE", clipper: "Europa Clipper",
  lucy: "Lucy", psyche: "Psyche", hera: "Hera", parker: "Parker Solar Probe", solo: "Solar Orbiter",
};

function label(text: string, cls = ""): CSS2DObject {
  const div = document.createElement("div");
  div.className = `label ${cls}`;
  div.textContent = text;
  return new CSS2DObject(div);
}

/**
 * Size to draw a tiny object at: up close it is enlarged to a fixed share k of the camera
 * distance so it can be seen; between `near` and `far` (AU) the enlargement fades out, so on
 * zooming out it shrinks back to its real (invisible) size instead of dwarfing the planets.
 * Returns 0 when it should not be drawn.
 */
function enlargedSize(real: number, camDist: number, k: number, near: number, far: number): number {
  const fade = Math.min(1, Math.max(0, (far - camDist) / (far - near)));
  const size = Math.max(real, k * camDist * fade * fade);
  return size * 400 < camDist ? 0 : size; // below ~0.1° it is not worth drawing
}

function orbitLine(points: Vec3[], color: number, opacity: number): THREE.Line {
  const geom = new THREE.BufferGeometry().setFromPoints(points.map((p) => toV3(p)));
  return new THREE.Line(geom, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
}

function eclipticGrid(): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.LineBasicMaterial({ color: 0x8b9096, transparent: true, opacity: 0.14, depthWrite: false });
  for (const r of [0.5, 1, 1.5, 2, 3, 4, 5, 10, 20, 30, 40]) {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 256; k++) {
      const a = (k / 256) * Math.PI * 2;
      pts.push(new THREE.Vector3(r * Math.cos(a), 0, r * Math.sin(a)));
    }
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
  }
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0.3 * Math.cos(a), 0, 0.3 * Math.sin(a)), new THREE.Vector3(40 * Math.cos(a), 0, 40 * Math.sin(a)),
    ]), mat));
  }
  const eq = label("♈ Vernal equinox", "craft");
  eq.position.set(5.2, 0, 0);
  g.add(eq);
  return g;
}

// ---------- scene objects ----------

type Selection =
  | { kind: "sun" }
  | { kind: "planet"; id: string }
  | { kind: "moon" }
  | { kind: "craft"; id: string }
  | { kind: "sat"; id: string }
  | { kind: "far"; src: "outer" | "belt"; k: number }
  | { kind: "probe"; id: string }
  | { kind: "mcraft"; id: string }
  | { kind: "orb"; k: number }
  | { kind: "asteroid"; k: number }
  | { kind: "approach"; ap: Approach };

interface Body {
  sel: Selection;
  name: string;
  radius: number; // AU, 0 for spacecraft
  group: THREE.Group;
  marker: THREE.Sprite;
  label: CSS2DObject;
  parent: string | null; // planet id: hide the marker while it overlaps the planet on screen
}

const sameSel = (a: Selection | null, b: Selection | null) => JSON.stringify(a) === JSON.stringify(b);

/** Lets the browser draw a frame of the start screen between two pieces of heavy work. */
const breathe = () => new Promise<void>((go) => { window.setTimeout(go, 0); });

async function main(): Promise<void> {
  await bangOver; // let the opening show have the device to itself
  const data = await dataSoon.catch(loadData); // on its way since the page opened; once more if that failed
  const container = $("#scene");

  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  container.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer();
  labels.setSize(window.innerWidth, window.innerHeight);
  Object.assign(labels.domElement.style, { position: "absolute", top: "0", pointerEvents: "none" });
  container.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 3e-13, 1e7);
  camera.position.set(0, 2.6, 3.0);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 4e-12; // half a metre: a CubeSat is only 34 cm tall
  controls.maxDistance = 300_000; // out to the Oort cloud
  controls.zoomSpeed = 1.4;
  const missionCam = new MissionCamera(camera, renderer.domElement);

  const sky = createSky(data.stars);
  scene.add(sky);
  scene.add(new THREE.PointLight(0xfff6e8, 2.6, 0, 0)); // sunlight, no falloff
  scene.add(new THREE.AmbientLight(0x8aa4c8, 0.06));

  const grid = eclipticGrid();
  grid.visible = false;
  scene.add(grid);

  // phones and touch tablets: sections along the bottom, sheets instead of side panels (see style.css)
  const flatPhone = window.matchMedia("(max-height: 500px) and (max-width: 1000px)"); // a phone on its side
  const compactLayout = window.matchMedia("(max-width: 900px), (pointer: coarse) and (max-width: 1400px)");
  const bodies: Body[] = [];
  const planetVisuals = new Map<string, PlanetVisual>();

  // Sun
  const sun = createSun(SUN_RADIUS);
  const sunGroup = new THREE.Group();
  const sunGlow = marker(glowTex, 0xffffff, 0.17, true);
  sunGroup.add(sun.group, sunGlow);
  const sunLabel = label(MAP_NAMES.sun, "planet");
  sunGroup.add(sunLabel);
  scene.add(sunGroup);
  bodies.push({ sel: { kind: "sun" }, name: "Солнце", radius: SUN_RADIUS, group: sunGroup, marker: sunGlow, label: sunLabel, parent: null });

  // Planets
  const orbitGroup = new THREE.Group();
  scene.add(orbitGroup);
  const jdNow = jdFromDate(new Date());
  for (const p of PLANETS) {
    await breathe();
    const group = new THREE.Group();
    const radius = p.radiusKm / AU_KM;
    const vis = createPlanet(p.id, radius);
    planetVisuals.set(p.id, vis);
    group.add(vis.body);
    const m = marker(discTex, p.color, 0.022);
    group.add(m);
    const l = label(MAP_NAMES[p.id], "planet");
    group.add(l);
    scene.add(group);
    orbitGroup.add(orbitLine(orbitPath(planetElements(p, jdNow), 360), p.color, p.id === "earth" ? 0.5 : 0.28));
    bodies.push({ sel: { kind: "planet", id: p.id }, name: p.name, radius, group, marker: m, label: l, parent: null });
  }

  // Moon
  const moonGroup = new THREE.Group();
  const moonMesh = createMoon(MOON_RADIUS);
  const moonMarker = marker(discTex, 0xdddddd, 0.016);
  const moonLabel = label(MAP_NAMES.moon, "planet");
  moonGroup.add(moonMesh, moonMarker, moonLabel);
  scene.add(moonGroup);
  bodies.push({ sel: { kind: "moon" }, name: "Луна", radius: MOON_RADIUS, group: moonGroup, marker: moonMarker, label: moonLabel, parent: "earth" });
  const moonOrbit = new THREE.Group();
  {
    const pts: Vec3[] = [];
    for (let k = 0; k <= 180; k++) pts.push(moonGeocentric(jdNow + (k / 180) * 27.32));
    moonOrbit.add(orbitLine(pts, 0x9fb3c8, 0.3));
  }
  scene.add(moonOrbit);

  // landing sites on the Moon, in its rotating frame (selenographic: +x faces Earth, east toward -z)
  const landingMarks = new Map<string, { mark: THREE.Sprite; label: CSS2DObject; local: THREE.Vector3 }>();
  for (const l of MOON_LANDINGS) {
    const la = (l.lat * Math.PI) / 180, lo = (l.lon * Math.PI) / 180;
    const local = new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo));
    const mark = marker(discTex, 0xf5a524, 0.008);
    mark.position.copy(local).multiplyScalar(MOON_RADIUS * 1.004);
    const lab = label(l.label, "landing");
    lab.position.copy(mark.position);
    mark.visible = false;
    lab.visible = false;
    moonMesh.add(mark, lab);
    landingMarks.set(l.id, { mark, label: lab, local });
  }

  // Moons of the other planets
  const satOrbits: { group: THREE.Group; parent: string }[] = [];
  for (const m of data.moons) {
    if (satOrbits.length % 4 === 0) await breathe();
    const info = SATELLITES[m.id];
    const group = new THREE.Group();
    const radius = m.radiusKm / AU_KM;
    const mesh = createSatellite(m.id, radius);
    mesh.name = "surface";
    const mk = marker(discTex, 0xc9ccd1, 0.012);
    const l = label(info?.en ?? m.id, "craft");
    group.add(mesh, mk, l);
    scene.add(group);
    bodies.push({ sel: { kind: "sat", id: m.id }, name: info?.ru ?? m.id, radius, group, marker: mk, label: l, parent: m.parent });
    const og = new THREE.Group();
    const pts: Vec3[] = [];
    for (let k = 0; k <= 180; k++) {
      pts.push(positionFromE({ a: m.a, e: m.e, i: m.i, node: m.node, peri: m.peri, m0: 0, epoch: 0 }, (k / 180) * Math.PI * 2));
    }
    og.add(orbitLine(pts, 0x8b9096, 0.28));
    scene.add(og);
    satOrbits.push({ group: og, parent: m.parent });
  }
  const moonByID = new Map(data.moons.map((m) => [m.id, m]));

  // ---------- far space: belts (loaded after start), dust, probes, Oort cloud ----------

  const far: { outer: AsteroidCloud | null; belt: AsteroidCloud | null; outerNames: string[]; beltNames: string[]; beltFull: boolean } =
    { outer: null, belt: null, outerNames: [], beltNames: [], beltFull: false };
  const farOn: Record<string, boolean> = { belt: true, hilda: true, trojan: true, centaur: true, tno: true };
  function applyFarFilter(): void {
    far.outer?.setFilter({ APO: farOn.hilda, AMO: farOn.trojan, ATE: farOn.centaur, IEO: farOn.tno }, false);
    if (far.belt) far.belt.points.visible = farOn.belt;
  }
  function makeFarCloud(elems: Float32Array, palette: number, size: number): AsteroidCloud {
    const c = new AsteroidCloud(elems, 8, data.meta.refJd);
    c.material.uniforms.uPalette.value = palette;
    c.material.uniforms.uSizeScale.value = size;
    c.setShare(Number($<HTMLInputElement>("#rng-share").value) / 100); // clouds that load late follow the slider
    scene.add(c.points);
    return c;
  }
  void loadFar("outer").then((set) => {
    if (!set) return;
    far.outer = makeFarCloud(set.elems, 1, 0.8);
    far.outerNames = set.names;
    applyFarFilter();
  });
  void loadFar("belt").then((set) => {
    if (!set || far.beltFull) return;
    far.belt = makeFarCloud(set.elems, 2, 0.6);
    far.beltNames = set.names;
    applyFarFilter();
  });

  await breathe();
  const beltDust = createDustDisk(2.1, 3.3, 0.06, 24000, 0xb9a98c, 0.22, 11);
  const kuiperDust = createDustDisk(30, 50, 0.08, 26000, 0x8fb0d8, 0.18, 12);
  const oort = createOortCloud(40000);
  scene.add(beltDust, kuiperDust, oort);
  const helio = createRing(120, 0x6f8fbf, 0.35);
  scene.add(helio);
  // region names: each shown only in the zoom range where it means something
  const regionLabels: { l: CSS2DObject; min: number; max: number }[] = [];
  const REGIONS: [string, number[], number, number][] = [
    ["Main Belt", [2.75, 0.25, 0], 1.5, 40], ["Main Belt", [-2.75, 0.25, 0], 1.5, 40],
    ["Kuiper Belt", [44, 3, 0], 15, 3000], ["Kuiper Belt", [-44, 3, 0], 15, 3000],
    ["Heliopause ~120 AU", [0, 0, -120], 40, 8000],
    ["Oort Cloud", [0, 26000, 0], 3000, 1e7], ["Oort Cloud", [60000, 0, 0], 3000, 1e7],
  ];
  for (const [text, pos, min, max] of REGIONS) {
    const l = label(text, "region");
    l.position.set(pos[0], pos[1], pos[2]);
    scene.add(l);
    regionLabels.push({ l, min, max });
  }

  // probes leaving the Solar System
  const probeByID = new Map(data.deepSpace.map((d) => [d.id, d]));
  function probePosition(id: string, jd: number): Vec3 | null {
    const s = probeByID.get(id)!.samples;
    if (jd < s[0][0] || jd > s[s.length - 1][0]) return null;
    let lo = 0, hi = s.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid][0] <= jd) lo = mid; else hi = mid; }
    const t = (jd - s[lo][0]) / (s[hi][0] - s[lo][0]);
    return [0, 1, 2].map((i) => s[lo][i + 1] + (s[hi][i + 1] - s[lo][i + 1]) * t) as Vec3;
  }
  for (const d of data.deepSpace) {
    const group = new THREE.Group();
    const m = marker(diamondTex, 0xf5a524, 0.014);
    const l = label(MAP_NAMES[d.id] ?? d.name, "craft");
    group.add(m, l);
    scene.add(group);
    scene.add(orbitLine(d.samples.map((r) => [r[1], r[2], r[3]] as Vec3), 0xf5a524, 0.35));
    bodies.push({ sel: { kind: "probe", id: d.id }, name: d.name, radius: 0, group, marker: m, label: l, parent: null });
  }
  const planetBody = new Map(bodies.filter((b) => b.sel.kind === "planet").map((b) => [(b.sel as { id: string }).id, b]));

  // Space telescopes; the 3D model is attached when the camera comes close
  const craftModels = new Map<string, { holder: THREE.Group; size: number } | "loading">();
  for (const sc of data.spacecraft) {
    const group = new THREE.Group();
    const active = TELESCOPES[sc.id]?.active ?? true;
    const m = marker(diamondTex, active ? 0xc9ccd1 : 0x6b6f75, 0.014);
    group.add(m);
    const l = label(MAP_NAMES[sc.id] ?? sc.name, "craft");
    group.add(l);
    scene.add(group);
    bodies.push({ sel: { kind: "craft", id: sc.id }, name: sc.name, radius: 0, group, marker: m, label: l, parent: "earth" });
  }

  // spacecraft at other worlds (positions relative to their planet, the Moon or the Sun)
  const mcraftByID = new Map<string, MissionCraft>(data.missionCraft.map((c) => [c.id, c]));
  function centerPos(c: MissionCraft["center"], jd: number): Vec3 {
    if (c === "sun") return [0, 0, 0];
    if (c === "moon") return add(earthPos(jd), moonGeocentric(jd));
    return planetPosition(PLANETS.find((p) => p.id === c)!, jd);
  }
  function interpSamples(s: number[][], jd: number): Vec3 | null {
    if (!s.length || jd < s[0][0] || jd > s[s.length - 1][0]) return null;
    let lo = 0, hi = s.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid][0] <= jd) lo = mid; else hi = mid; }
    const t = (jd - s[lo][0]) / (s[hi][0] - s[lo][0] || 1);
    return [0, 1, 2].map((i) => s[lo][i + 1] + (s[hi][i + 1] - s[lo][i + 1]) * t) as Vec3;
  }
  for (const c of data.missionCraft) {
    const group = new THREE.Group();
    const m = marker(diamondTex, 0xc9ccd1, 0.013);
    const l = label(MAP_NAMES[c.id] ?? c.name, "craft");
    group.add(m, l);
    scene.add(group);
    bodies.push({ sel: { kind: "mcraft", id: c.id }, name: c.name, radius: 0, group, marker: m, label: l,
      parent: c.center === "mars" || c.center === "jupiter" ? c.center : c.center === "moon" ? "earth" : null });
  }

  // which 3D model a selection has (telescopes, mission spacecraft, crewed stations)
  function modelIdOf(sel: Selection | null): string | null {
    if (!sel) return null;
    if (sel.kind === "craft" || sel.kind === "mcraft") return MODEL_FILES[sel.id] ? sel.id : null;
    if (sel.kind === "probe") return sel.id === "newhorizons" ? "newhorizons" : sel.id.startsWith("voyager") ? "voyager" : null;
    if (sel.kind === "orb" && sats) {
      const name = sats.cloud.sources[sel.k].omm.OBJECT_NAME;
      if (name.startsWith("ISS")) return "iss";
      if (name.includes("TIANHE")) return "tiangong";
      if (isGuarani(sats.cloud.sources[sel.k].omm)) return "guaranisat2";
    }
    return null;
  }
  // GuaraniSat-2: catalogued as "TRANSPORTER-18 OBJECT BF"; SatNOGS matched its signal to this object
  const isGuarani = (o: Omm) => o.NORAD_CAT_ID === 100936 || /GUARANI ?SAT-?2/i.test(o.OBJECT_NAME);
  // overall size, metres (the diagonal of the box around the model)
  const REAL_SIZE_M: Record<string, number> = { newhorizons: 5, voyager: 18, guaranisat2: 0.75, gaia: 14.8, euclid: 6.2, hope: 7.5, mex: 13, tgo: 18, bepi: 11, hera: 12, psyche: 26, danuri: 7, chandrayaan2: 9, solo: 18, hubble: 18, chandra: 24, tess: 5, spitzer: 5, kepler: 6, roman: 15, mro: 16, odyssey: 9, lro: 8, parker: 4, iss: 125, tiangong: 58, jwst: 27, clipper: 32, juice: 31, juno: 21, lucy: 19 };

  // satellites and debris around Earth (loaded after the start)
  let sats: { cloud: SatelliteCloud; origins: string[] } | null = null;
  const satGroupOn = [true, true, true, true]; // Starlink, other active, stations, debris
  let issOmm: Omm | null = null; // for its flights over the city
  let derelicts: Omm[] = DERELICTS_FALLBACK; // big dead objects for the clean-up mission
  void loadDebris().then((raw) => {
    if (!raw) return;
    const sources: SatSource[] = [];
    const add = (list: unknown[] | undefined, group: (o: Omm) => SatSource["group"], origin: string) => {
      for (const o of (list ?? []) as Omm[]) sources.push({ omm: o, group: group(o), origin });
    };
    add(raw.active, (o) => (o.OBJECT_NAME.startsWith("STARLINK") ? 0 : 1), "active");
    issOmm = ((raw.stations ?? raw.active ?? []) as Omm[]).find((o) => o.NORAD_CAT_ID === 25544) ?? null;
    tellSky();
    add(raw.stations, (o) => (/ISS \(ZARYA\)|TIANHE/.test(o.OBJECT_NAME) ? 2 : 1), "stations");
    for (const key of ["debris_fy1c", "debris_iridium", "debris_cosmos"]) add(raw[key], () => 3, key);
    const fresh = (raw.derelicts ?? []) as Omm[];
    if (fresh.length) derelicts = DERELICTS_FALLBACK.map((f) => fresh.find((o) => o.NORAD_CAT_ID === f.NORAD_CAT_ID) ?? f);
    if (!sources.length) return;
    const cloud = new SatelliteCloud(sources);
    scene.add(cloud.points);
    sats = { cloud, origins: sources.map((x) => x.origin) };
    // crewed stations and GuaraniSat-2 get a marker, a label and a 3D model like the telescopes
    sources.forEach((src, k) => {
      const names = src.omm.OBJECT_NAME.startsWith("ISS") && src.group === 2 ? ["ISS", "МКС"] : src.group === 2 ? ["Tiangong", "Тяньгун"] : isGuarani(src.omm) ? ["GuaraniSat-2", "GuaraniSat-2"] : null;
      if (!names) return;
      const group = new THREE.Group();
      const m = marker(diamondTex, 0xffd34d, 0.014);
      const l = label(names[0], "craft");
      group.add(m, l);
      scene.add(group);
      bodies.push({ sel: { kind: "orb", k }, name: names[1], radius: 0, group, marker: m, label: l, parent: "earth" });
    });
    updateSatFilter();
  });
  function updateSatFilter(): void {
    if (!sats) return;
    (sats.cloud.material.uniforms.uOn.value as THREE.Vector4).set(...(satGroupOn.map((x) => (x ? 1 : 0)) as [number, number, number, number]));
  }

  const _wp = new THREE.Vector3();
  /** The closest planet (or the Moon) to a point: its centre and the distance in AU. */
  function nearestWorld(p: THREE.Vector3): { at: THREE.Vector3; dist: number } {
    let at = moonMesh.getWorldPosition(_wp).clone(), dist = p.distanceTo(at);
    for (const b of planetBody.values()) {
      const d = p.distanceTo(b.group.position);
      if (d < dist) { dist = d; at = b.group.position.clone(); }
    }
    return { at, dist };
  }
  const nearestWorldDist = (p: THREE.Vector3) => nearestWorld(p).dist;

  let craftEnv: THREE.Texture | null = null;
  // the side each spacecraft keeps toward the Sun: solar panels, a sunshield, or (far out, where the
  // Earth is next to the Sun) the big dish
  const SUNWARD: Record<string, [number, number, number]> = {
    gaia: [0, -1, 0], euclid: [0, 0, -1], solo: [0, 0, 1], voyager: [0, 1, 0], newhorizons: [0, 1, 0], hope: [0, 1, 0],
    mex: [0, 0, 1], tgo: [0, 0, 1], chandrayaan2: [0, 0, 1], danuri: [0, 0, 1], bepi: [0, 0.6, 0.8], juice: [0, 0, 1],
    lucy: [0, 0, 1], psyche: [0, 0, 1], hera: [0, 0, 1], tiangong: [0, 0.6, 0.8], guaranisat2: [0.25, 0.1, 1],
  };
  function craftModel(key: string, group: THREE.Group, modelId: string): { holder: THREE.Group; size: number } | null {
    const id = key;
    const cached = craftModels.get(id);
    if (cached === "loading") return null;
    if (cached) return cached;
    if (!MODEL_FILES[modelId]) return null;
    craftModels.set(id, "loading");
    loadModel(modelId).then((scn) => {
      const model = scn.clone();
      // something to reflect, kept dim: the lit side still comes from the Sun, and the far side
      // does not vanish against black space
      craftEnv ??= studioEnvironment(renderer);
      model.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mats = (Array.isArray(o.material) ? o.material : [o.material]).map((mt) => {
          if (!(mt instanceof THREE.MeshStandardMaterial)) return mt;
          const c = mt.clone();
          c.envMap = craftEnv;
          c.envMapIntensity = 0.42;
          return c;
        });
        o.material = Array.isArray(o.material) ? mats : mats[0];
      });
      const box = framingBox(model);
      model.position.sub(box.getCenter(new THREE.Vector3()));
      const holder = new THREE.Group();
      holder.add(model);
      holder.visible = false;
      group.add(holder);
      craftModels.set(id, { holder, size: box.getSize(new THREE.Vector3()).length() });
    }).catch((err: unknown) => console.error(`model ${id}:`, err));
    return null;
  }

  // Asteroids
  await breathe();
  const compArr = new Float32Array(Math.floor(data.elems.length / data.meta.stride));
  (data.info.spec ?? []).forEach((sp, k) => {
    const g = compGroup(sp);
    compArr[k] = g === "C" ? 1 : g === "S" ? 2 : g === "X" ? 3 : g === "V" ? 4 : 0;
  });
  const cloud = new AsteroidCloud(data.elems, data.meta.stride, data.meta.refJd, compArr);
  scene.add(cloud.points);

  // Selection visuals
  const selBracket = marker(bracketTex, 0xffffff, 0.034);
  const selLabel = label("", "sel");
  const selGroup = new THREE.Group();
  selGroup.add(selBracket, selLabel);
  selGroup.visible = false;
  scene.add(selGroup);
  let selOrbit: THREE.Object3D | null = null;
  let selOrbitFollowsEarth = false;
  let selOrbitAnchor: ((jd: number) => Vec3) | null = null;
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x9a8f84, roughness: 0.95, metalness: 0.02, vertexColors: true,
    // fill light for the night side: without it the shaded half is pure black and the rock looks
    // cut in half against black space
    emissive: 0x4d463e,
  });
  let rock: THREE.Mesh | null = null;

  // ---------- state ----------

  const state = {
    jd: jdNow,
    rate: 1 / 86400,
    playing: true,
    reverse: false,
    selection: null as Selection | null,
    follow: { kind: "sun" } as Selection | null,
    flight: null as null | { t0: number; dur: number; fromTarget: THREE.Vector3; dir: THREE.Vector3; fromLen: number; toLen: number },
    exaggerated: "",
    camMode: "chase" as "chase" | "fixed", // chase: fly along with the object; fixed: stay, watch it pass
  };

  const earthDef = PLANETS.find((p) => p.id === "earth")!;
  const earthPos = (jd: number) => planetPosition(earthDef, jd);

  function positionOf(sel: Selection, jd: number): Vec3 | null {
    switch (sel.kind) {
      case "sun": return [0, 0, 0];
      case "planet": return planetPosition(PLANETS.find((p) => p.id === sel.id)!, jd);
      case "moon": return add(earthPos(jd), moonGeocentric(jd));
      case "craft": {
        const sc = data.spacecraft.find((s) => s.id === sel.id)!;
        const g = spacecraftGeocentric(sc, jd);
        return g ? add(earthPos(jd), g) : null;
      }
      case "asteroid": return cloud.position(sel.k, jd);
      case "far": return (sel.src === "outer" ? far.outer : far.belt)?.position(sel.k, jd) ?? null;
      case "probe": return probePosition(sel.id, jd);
      case "mcraft": {
        const c = mcraftByID.get(sel.id)!;
        const o = interpSamples(c.samples, jd);
        return o ? add(centerPos(c.center, jd), o) : null;
      }
      case "orb": return sats ? add(earthPos(jd), satPosition(sats.cloud.els[sel.k], jd)) : null;
      case "sat": {
        const m = moonByID.get(sel.id)!;
        return add(planetPosition(PLANETS.find((p) => p.id === m.parent)!, jd), satOffset(m, jd));
      }
      case "approach": return null;
    }
  }

  function asteroidRadiusAu(k: number): number {
    const d = data.info.diameter[k];
    if (d) return d / 2 / AU_KM;
    const [lo, hi] = diameterFromH(cloud.h(k));
    return Math.sqrt(lo * hi) / 2 / AU_KM;
  }

  // ---------- camera flights ----------

  function viewDistance(sel: Selection): number {
    const mid = modelIdOf(sel);
    if (mid) return ((REAL_SIZE_M[mid] ?? 20) / (AU_KM * 1000)) * 1.9;
    switch (sel.kind) {
      case "sun": return SUN_RADIUS * 9;
      case "planet": {
        const p = PLANETS.find((x) => x.id === sel.id)!;
        return (p.radiusKm / AU_KM) * (p.id === "saturn" ? 9 : 5.5);
      }
      case "moon": return MOON_RADIUS * 6;
      case "sat": return Math.max((moonByID.get(sel.id)!.radiusKm / AU_KM) * 6, 3e-7);
      case "far": return Math.max(0.03, ((sel.src === "outer" ? far.outer : far.belt)?.elements(sel.k).a ?? 3) * 0.02);
      case "probe": return 3;
      case "mcraft": {
        const c = mcraftByID.get(sel.id)!;
        const o = interpSamples(c.samples, state.jd);
        return c.center === "sun" ? 0.0003 : Math.max(2e-5, (o ? Math.hypot(...o) : 1e-4) * 2.5);
      }
      case "orb": return 0.00012;
      case "craft": {
        const g = spacecraftGeocentric(data.spacecraft.find((s) => s.id === sel.id)!, state.jd);
        const d = g ? Math.hypot(...g) : 0.01;
        return Math.max(1.5e-5, d * 0.08);
      }
      case "asteroid": return 0.0004;
      case "approach": return 0.06;
    }
  }

  /** Make the selection the centre of rotation, keeping the current zoom (a short glide). */
  function centerOn(sel: Selection): void {
    if (state.camMode === "fixed") return;
    const dist = camera.position.distanceTo(controls.target);
    flyTo(sel, Math.max(dist, viewDistance(sel)));
  }

  function flyTo(sel: Selection, dist = viewDistance(sel), dirOverride?: THREE.Vector3): void {
    state.follow = sel.kind === "approach" ? { kind: "planet", id: "earth" } : sel;
    const offset = camera.position.clone().sub(controls.target);
    if (!dirOverride && modelIdOf(sel) && dist < 1e-8) {
      const p = positionOf(sel, state.jd);
      if (p) {
        // sunlit side, a little above; near a planet, from the outside so the planet is the backdrop
        const at3 = toV3(p), sunny = at3.clone().negate().normalize();
        const side = new THREE.Vector3(0, 1, 0).cross(sunny).normalize();
        dirOverride = sunny.multiplyScalar(0.75).addScaledVector(side, 0.45).add(new THREE.Vector3(0, 0.35, 0));
        const world = nearestWorld(at3);
        if (world.dist < 0.005) dirOverride.addScaledVector(at3.sub(world.at).normalize(), 0.75);
      }
    }
    // planets and moons: come in from the lit side, not over the dark one
    if (!dirOverride && (sel.kind === "planet" || sel.kind === "moon" || sel.kind === "sat")) {
      const p = positionOf(sel, state.jd);
      if (p) {
        const sunny = toV3(p).negate().normalize(), dir = offset.clone().normalize();
        if (sel.kind === "planet" && sel.id === "saturn") {
          // from the sunlit side of the rings, a little above their plane: from the other side they look dull
          const pole = new THREE.Vector3(0, 1, 0).applyQuaternion(poleOf("saturn", state.jd));
          const lift = sunny.dot(pole), flat = sunny.clone().addScaledVector(pole, -lift).normalize();
          dirOverride = flat.applyAxisAngle(pole, 0.6).multiplyScalar(Math.cos(0.33)).addScaledVector(pole, Math.sin(0.33) * (lift < 0 ? -1 : 1));
        }
        const angle = dir.angleTo(sunny), most = 0.95; // about 55 degrees off the Sun leaves a soft shadow edge
        if (!dirOverride && angle > most) {
          const axis = new THREE.Vector3().crossVectors(sunny, dir);
          if (axis.lengthSq() < 1e-6) axis.set(0, 1, 0);
          dirOverride = sunny.applyAxisAngle(axis.normalize(), most);
        }
      }
    }
    state.flight = {
      t0: performance.now(), dur: 1800,
      fromTarget: controls.target.clone(),
      dir: dirOverride ? dirOverride.clone().normalize() : offset.clone().normalize(),
      fromLen: offset.length(),
      toLen: dist,
    };
  }

  // ---------- selection & card ----------

  await breathe();
  const card = $("#card");
  const cardBody = $("#card-body");
  const viewer = new ModelViewer();
  let cardTimer = 0;

  /** Stamps in the passport; `quiet` for what was done before it existed. */
  function award(get: () => Stamp[], quiet = false): void {
    const before = stampCount(), fresh = get();
    if (!quiet) celebrate(fresh, before);
    const n = stampCount();
    $("#pass-rank").textContent = `${rankOf(n).name}. Штампы за миры и миссии`;
    $("#pass-count").textContent = `${n}/${STAMPS.length}`;
  }

  function select(sel: Selection | null): void {
    state.selection = sel;
    if (sel?.kind === "planet") award(() => earn([`w-${sel.id}`]));
    else if (sel?.kind === "sun" || sel?.kind === "moon") award(() => earn([`w-${sel.kind}`]));
    else if (sel?.kind === "sat") award(() => visitMoon(sel.id));
    else if (sel?.kind === "probe") award(() => earn(["w-far"]));
    viewer.dispose();
    if (selOrbit) {
      scene.remove(selOrbit);
      selOrbit = null;
    }
    if (rock) {
      scene.remove(rock);
      rock.geometry.dispose();
      rock = null;
    }
    selOrbitFollowsEarth = false;
    selOrbitAnchor = null;
    if (!sel) {
      card.hidden = true;
      selGroup.visible = false;
      return;
    }
    if (sel.kind === "asteroid") {
      selOrbit = orbitLine(orbitPath(cloud.elements(sel.k), 512), cloud.isPha(sel.k) ? 0xef5b5b : 0xd6d8db, 0.6);
      scene.add(selOrbit);
      rock = new THREE.Mesh(rockGeometry(sel.k), rockMat);
      rock.visible = false;
      scene.add(rock);
    } else if (sel.kind === "craft") {
      const sc = data.spacecraft.find((s) => s.id === sel.id)!;
      const span = sc.id === "hubble" ? 0.07 : sc.id === "chandra" ? 3 : sc.id === "tess" ? 14 : 90;
      const pts = sc.samples.filter((s) => Math.abs(s[0] - state.jd) <= span).map((s) => [s[1], s[2], s[3]] as Vec3);
      if (pts.length > 1) {
        selOrbit = orbitLine(pts, 0xaeb2b8, 0.5);
        selOrbitFollowsEarth = true;
        scene.add(selOrbit);
      }
    } else if (sel.kind === "mcraft") {
      const c = mcraftByID.get(sel.id)!;
      const pts = c.samples.map((s) => [s[1], s[2], s[3]] as Vec3);
      if (pts.length > 1) {
        selOrbit = orbitLine(pts, 0xaeb2b8, 0.5);
        selOrbitAnchor = (jd) => centerPos(c.center, jd);
        scene.add(selOrbit);
      }
    } else if (sel.kind === "orb" && sats) {
      const el = sats.cloud.els[sel.k];
      const period = (2 * Math.PI) / el.n;
      const pts: Vec3[] = [];
      for (let i = 0; i <= 180; i++) pts.push(satPosition(el, state.jd + (period * i) / 180));
      selOrbit = orbitLine(pts, 0xaeb2b8, 0.6);
      selOrbitAnchor = (jd) => earthPos(jd);
      scene.add(selOrbit);
    }
    card.hidden = false;
    renderCard();
    const mid = modelIdOf(sel);
    if (mid) showPreview(mid);
  }

  function modelNote(sel: Selection): string {
    const mid = modelIdOf(sel);
    if (!mid) return "";
    return `<p class="secondary small">${isProcedural(mid) ? "3D-модель построена по фотографиям и чертежам аппарата; мелкие детали упрощены." : "3D-модель NASA."}</p>`;
  }

  function nameOf(sel: Selection): string {
    switch (sel.kind) {
      case "asteroid": return data.info.name[sel.k];
      case "approach": return sel.ap.name;
      case "far": return (sel.src === "outer" ? far.outerNames : far.beltNames)[sel.k] ?? `Астероид пояса №${sel.k + 1}`;
      default: return bodies.find((b) => sameSel(b.sel, sel))?.name ?? "";
    }
  }

  const row = (name: string, value: string) => `<tr><td>${name}</td><td>${value}</td></tr>`;

  function shortDistance(sel: Selection): string {
    const p = positionOf(sel, state.jd);
    if (!p) return "нет данных";
    const au = sel.kind === "planet" && sel.id === "earth" ? Math.hypot(...p) : distance(p, earthPos(state.jd));
    if (au < 0.001) return `${nf(0).format(au * AU_KM)} км`;
    if (au < 0.3) return `${nf(1).format((au * AU_KM) / 1e6)} млн км`;
    return `${nf(2).format(au)} а. е.`;
  }

  function liveRows(sel: Selection, withEarth = true): string {
    const p = positionOf(sel, state.jd);
    if (!p) return row("Положение", "нет данных на эту дату");
    const e = earthPos(state.jd);
    let out = "";
    if (withEarth && !(sel.kind === "planet" && sel.id === "earth")) out += row("От Земли", fmtDistance(distance(p, e)));
    if (sel.kind !== "sun") out += row("От Солнца", fmtDistance(Math.hypot(...p)));
    if (sel.kind === "asteroid") {
      const el = cloud.elements(sel.k);
      const r = Math.hypot(...p);
      const v = (Math.sqrt(K_GAUSS * K_GAUSS * (2 / r - 1 / el.a)) * AU_KM) / 86400;
      out += row("Скорость вокруг Солнца", `${nf(1).format(v)} км/с`);
    }
    return out;
  }

  const tile = (name: string, value: string, id = "", cls = "") =>
    `<div class="tile ${cls}"><span>${name}</span><b${id ? ` id="${id}"` : ""}>${value}</b></div>`;
  const flyButton = `<button data-act="fly">Подлететь</button>`;
  const camText = () => (state.camMode === "chase" ? "Камера летит рядом" : "Камера стоит на месте");
  const camButton = () => `<button data-act="cam" class="ghost" title="Переключить: лететь вместе с объектом или остаться и смотреть, как он улетает">${camText()}</button>`;

  function renderCard(): void {
    const sel = state.selection;
    if (!sel) return;
    let html = "";
    if (sel.kind === "asteroid") {
      const k = sel.k;
      const el = cloud.elements(k);
      const pdes = data.info.pdes[k];
      const cls = CLASS_TEXT[data.info.cls[k]];
      const moid = data.info.moid[k];
      const sentry = data.info.sentry[pdes];
      const years = periodDays(el.a) / 365.25;
      const ap = data.approaches.find((a) => a.des === pdes);
      html += `<div class="kind">Околоземный астероид${cls ? ` · ${cls.name}` : ""}</div>`;
      html += `<h2>${escapeHtml(data.info.name[k])}</h2>`;
      if (cls) html += `<div class="sub">${cls.text[0].toUpperCase()}${cls.text.slice(1)}.</div>`;
      html += `<div class="tiles">${tile("От Земли", shortDistance(sel), "tile-earth")}${tile("Размер", sizeText(data.info.diameter[k], cloud.h(k), true))}${tile("Год на нём", fmtYears(years).replace(" года", " г."))}</div>`;
      if (ap) html += `<div class="note important">Пролетит мимо Земли ${fmtLocal(ap.jd)}: ${fmtKm(ap.dist * AU_KM)}, это ${nf(1).format(ap.dist / LD_AU)} расстояния до Луны. Скорость ${nf(1).format(ap.vRel)} км/с.</div>`;
      if (cloud.isPha(k)) html += `<div class="note danger">Потенциально опасный: крупнее ~140 м, и его орбита проходит ближе 7,5 млн км от орбиты Земли. Это не значит, что он упадёт.</div>`;
      if (sentry) {
        const odds = sentry.ip > 0 ? `1 из ${nf(0).format(1 / sentry.ip)}` : "—";
        html += `<div class="note danger">В списке риска NASA Sentry: вероятность удара ${odds} (${escapeHtml(sentry.range)}).</div>`;
      }
      const imp = impactByDes.get(pdes);
      if (imp?.vis.length) {
        html += `<h3 class="sec">Возможные удары (NASA Sentry)</h3><div class="vi-list">${imp.vis.slice(0, 6).map((v, i) => `
          <div class="vi-row"><div class="vi-main">${fmtDay(v.jd)}<div class="vi-sub">шанс 1 из ${nf(0).format(1 / v.ip)} · ${fmtMt(v.energy)}</div></div>
          <button data-vi="${i}">Запустить</button></div>`).join("")}</div>`;
      }
      html += `<div class="secondary small">Что если он врежется…</div><div class="whatif">
        <button data-whatif="earth">в Землю</button><button data-whatif="moon">в Луну</button><button data-whatif="mars">в Марс</button></div>`;
      html += "<table>";
      html += `<tbody id="live">${liveRows(sel, false)}</tbody>`;
      html += row("Ближе всего к Солнцу", `${nf(3).format(el.a * (1 - el.e))} а. е.`);
      html += row("Дальше всего от Солнца", `${nf(3).format(el.a * (1 + el.e))} а. е.`);
      html += row("Большая полуось", `${nf(4).format(el.a)} а. е.`);
      html += row("Эксцентриситет", nf(4).format(el.e));
      html += row("Наклон орбиты", `${nf(2).format((el.i * 180) / Math.PI)}°`);
      html += row("Абсолютная величина H", nf(2).format(cloud.h(k)));
      const spec = data.info.spec?.[k];
      const grp = compGroup(spec);
      if (grp) {
        const dM = data.info.diameter[k] ? data.info.diameter[k]! * 1000 : (() => { const [lo, hi] = diameterFromH(cloud.h(k)); return Math.sqrt(lo * hi) * 1000; })();
        const massT = asteroidMassKg(dM, COMPOSITION[grp].density) / 1000;
        html += row("Состав (спектр. класс " + escapeHtml(spec!) + ")", COMPOSITION[grp].name);
        html += row("Масса (оценка)", massT > 1e9 ? `${nf(1).format(massT / 1e9)} млрд т` : `${nf(1).format(massT / 1e6)} млн т`);
      }
      if (moid != null) html += row("Мин. расстояние орбит (MOID)", fmtDistance(moid));
      if (sentry) {
        html += row("Шкала Турина", `${sentry.ts} из 10`);
        html += row("Шкала Палермо", nf(2).format(sentry.ps));
      }
      html += "</table>";
      html += `<div class="actions">${flyButton}${camButton()}`;
      html += `<a href="https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(pdes)}" target="_blank" rel="noopener">Страница в NASA JPL</a></div>`;
    } else if (sel.kind === "approach") {
      const ap = sel.ap;
      html += `<div class="kind">Сближение с Землёй</div><h2>${escapeHtml(ap.name)}</h2>`;
      html += `<div class="tiles">${tile("Расстояние", `${nf(1).format(ap.dist / LD_AU)} LD`, "", ap.dist < LD_AU ? "important" : "")}${tile("Размер", sizeText(ap.diameter, ap.h, true))}${tile("Скорость", `${nf(1).format(ap.vRel)} км/с`)}</div>`;
      html += `<table>${row("Когда", fmtLocal(ap.jd))}${row("Расстояние", fmtDistance(ap.dist))}</table>`;
      html += `<p class="secondary small">Орбиты этого объекта ещё нет в каталоге MPC: вероятно, его открыли только что.</p>`;
    } else if (sel.kind === "craft") {
      const t = TELESCOPES[sel.id];
      html += `<div class="kind">Космический телескоп${t ? ` · ${escapeHtml(t.agency)}` : ""}${t && !t.active ? " · выключен" : ""}</div>`;
      html += `<h2>${escapeHtml(nameOf(sel))}</h2>`;
      if (MODEL_FILES[sel.id]) html += `<div class="model-box" id="model-box" role="button" tabindex="0" aria-label="Открыть 3D-модель на весь экран"><div class="expand">Увеличить</div></div>`;
      html += `<div class="tiles">${tile("От Земли", shortDistance(sel), "tile-earth")}${tile("Запуск", t ? t.launch.slice(-4) : "—")}${tile("Статус", t?.active ? "Работает" : "Выключен")}</div>`;
      if (t) html += `<p>${escapeHtml(t.what)}</p>`;
      html += "<table>";
      html += `<tbody id="live">${liveRows(sel, false)}</tbody>`;
      if (t) {
        html += row("Дата запуска", t.launch);
        html += row("Орбита", t.orbit);
      }
      html += row("Положения", "NASA JPL Horizons");
      html += `</table>${modelNote(sel)}<div class="actions">${flyButton}${camButton()}</div>`;
    } else if (sel.kind === "mcraft") {
      const c = mcraftByID.get(sel.id)!;
      const info = MISSION_INFO[sel.id];
      const where = c.center === "sun" ? "в полёте" : c.center === "moon" ? "у Луны" : `у ${PLANET_GENITIVE[c.center]}`;
      html += `<div class="kind">Межпланетный аппарат${info ? ` · ${escapeHtml(info.agency)}` : ""} · ${where}</div><h2>${escapeHtml(c.name)}</h2>`;
      html += `<div class="model-box" id="model-box" role="button" tabindex="0" aria-label="Открыть 3D-модель на весь экран"><div class="expand">Увеличить</div></div>`;
      const o = interpSamples(c.samples, state.jd);
      const alt = c.center !== "sun" && o ? Math.hypot(...o) * AU_KM : null;
      html += `<div class="tiles">${tile("От Земли", shortDistance(sel), "tile-earth")}${tile(alt != null ? "От центра планеты" : "От Солнца", alt != null ? fmtKm(alt) : o ? `${nf(2).format(Math.hypot(...o))} а. е.` : "—")}${tile("Запуск", info?.launch ?? "—")}</div>`;
      if (info) html += `<p>${escapeHtml(info.text)}</p>`;
      if (!o) html += `<div class="note">Траектория NASA есть только около сегодняшней даты: вернись кнопкой «Сейчас».</div>`;
      html += `<table><tbody id="live">${liveRows(sel, false)}</tbody>${row("Траектория", "NASA JPL Horizons")}</table>`;
      html += modelNote(sel);
      html += `<div class="actions">${flyButton}${camButton()}</div>`;
    } else if (sel.kind === "orb" && sats) {
      const src = sats.cloud.sources[sel.k];
      const el = sats.cloud.els[sel.k];
      const kinds = ["Спутник Starlink", "Работающий спутник", "Космическая станция", "Космический мусор"];
      const peri = el.aKm * (1 - el.e) - 6371, apo = el.aKm * (1 + el.e) - 6371;
      const period = 1440 / src.omm.MEAN_MOTION;
      const v = Math.sqrt(398600.4418 / el.aKm);
      const guarani = isGuarani(src.omm);
      html += `<div class="kind">${guarani ? "Кубсат · Парагвай" : kinds[src.group]}</div><h2>${escapeHtml(guarani ? "GuaraniSat-2" : src.omm.OBJECT_NAME)}</h2>`;
      if (modelIdOf(sel)) html += `<div class="model-box" id="model-box" role="button" tabindex="0" aria-label="Открыть 3D-модель на весь экран"><div class="expand">Увеличить</div></div>`;
      html += `<div class="tiles">${tile("Высота", `${nf(0).format((peri + apo) / 2)} км`)}${tile("Скорость", `${nf(1).format(v)} км/с`)}${tile("Виток", period < 200 ? `${nf(0).format(period)} мин` : `${nf(1).format(period / 60)} ч`)}</div>`;
      if (guarani) {
        html += `<p>Второй спутник Парагвая и первый, который спроектировали и собрали в самой стране: больше 40 инженеров, техников и студентов работали над ним три года. Размер — 10×10×34 см, масса меньше 4 кг.</p>`;
        html += `<p>Он проверяет раскладные солнечные панели, обрабатывает снимки прямо на борту на микросхеме из JPL, ретранслирует радиолюбителей и измеряет радиацию в Южно-Атлантической аномалии. Проработает около двух лет и сгорит в атмосфере.</p>`;
      }
      if (src.group === 3) html += `<div class="note danger">${escapeHtml(DEBRIS_ORIGIN[src.origin] ?? "Обломок.")}</div>`;
      if (src.group === 0) html += `<p>Один из тысяч спутников интернета Starlink компании SpaceX — самой большой группировки спутников в истории.</p>`;
      html += "<table>";
      html += row("Перигей / апогей", `${nf(0).format(peri)} / ${nf(0).format(apo)} км`);
      html += row("Наклон орбиты", `${nf(1).format((el.i * 180) / Math.PI)}°`);
      html += row("Номер NORAD", String(src.omm.NORAD_CAT_ID));
      if (guarani) {
        html += row("Запуск", "1 октября 2026, Falcon 9, миссия Transporter-18");
        html += row("В каталоге", `${escapeHtml(src.omm.OBJECT_NAME)} — имя спутнику ещё не присвоили; объект опознали радиолюбители SatNOGS`);
      } else if (src.omm.OBJECT_ID) html += row("Запущен", `${src.omm.OBJECT_ID.slice(0, 4)} год`);
      html += row("Элементы орбиты", `NORAD через CelesTrak, ${src.omm.EPOCH.slice(0, 10)}`);
      html += `</table><p class="secondary small">Положение посчитано упрощённо по элементам орбиты: точность — километры. Далеко от сегодняшней даты спутники не показываются.</p>${modelNote(sel)}`;
      html += `<div class="actions">${flyButton}${camButton()}</div>`;
    } else if (sel.kind === "far") {
      const c = (sel.src === "outer" ? far.outer : far.belt)!;
      const el = c.elements(sel.k);
      const code = c.classCode(sel.k);
      const grp = sel.src === "belt" ? "belt" : (["hilda", "trojan", "centaur", "tno"][code] ?? "tno");
      const info = FAR_GROUPS[grp];
      const years = periodDays(el.a) / 365.25;
      html += `<div class="kind">${escapeHtml(info.name)}</div><h2>${escapeHtml(nameOf(sel))}</h2>`;
      html += `<div class="tiles">${tile("От Земли", shortDistance(sel), "tile-earth")}${tile("Размер", sizeText(null, c.h(sel.k), true))}${tile("Год на нём", years < 100 ? fmtYears(years).replace(" года", " г.") : `${nf(0).format(years)} лет`)}</div>`;
      html += `<p>${escapeHtml(info.text)}</p><table><tbody id="live">${liveRows(sel, false)}</tbody>`;
      html += row("Большая полуось", `${nf(3).format(el.a)} а. е.`);
      html += row("Ближе всего к Солнцу", `${nf(2).format(el.a * (1 - el.e))} а. е.`);
      html += row("Дальше всего от Солнца", `${nf(2).format(el.a * (1 + el.e))} а. е.`);
      html += row("Наклон орбиты", `${nf(1).format((el.i * 180) / Math.PI)}°`);
      html += row("Абсолютная величина H", nf(1).format(c.h(sel.k)));
      html += row("Орбита", "Minor Planet Center");
      html += `</table><div class="actions">${flyButton}${camButton()}</div>`;
    } else if (sel.kind === "probe") {
      const info = DEEP_PROBES[sel.id];
      const p = positionOf(sel, state.jd);
      const r = p ? Math.hypot(...p) : 0;
      html += `<div class="kind">Межпланетный зонд · NASA</div><h2>${escapeHtml(nameOf(sel))}</h2>`;
      html += `<div class="model-box" id="model-box" role="button" tabindex="0" aria-label="Открыть 3D-модель на весь экран"><div class="expand">Увеличить</div></div>`;
      html += `<div class="tiles">${tile("От Солнца", p ? `${nf(1).format(r)} а. е.` : "—")}${tile("Сигнал идёт", p ? `${nf(1).format((r * 499) / 3600)} ч` : "—")}${tile("Запуск", info ? info.launch.slice(-4) : "—")}</div>`;
      if (info) html += `<p>${escapeHtml(info.text)}</p>`;
      html += `<table><tbody id="live">${liveRows(sel, false)}</tbody>${row("Траектория", "NASA JPL Horizons")}</table>`;
      html += modelNote(sel);
      html += `<div class="actions">${flyButton}${camButton()}</div>`;
    } else if (sel.kind === "sat") {
      const m = moonByID.get(sel.id)!;
      const info = SATELLITES[sel.id];
      html += `<div class="kind">Спутник ${PLANET_GENITIVE[m.parent] ?? ""}</div><h2>${escapeHtml(info?.ru ?? sel.id)}</h2>`;
      const periodD = (2 * Math.PI) / m.n;
      const orbit = periodD < 1 ? `${nf(1).format(periodD * 24)} ч` : `${nf(1).format(periodD)} сут`;
      html += `<div class="tiles">${tile("От Земли", shortDistance(sel), "tile-earth")}${tile("Диаметр", fmtKm(m.radiusKm * 2))}${tile("Оборот", orbit)}</div>`;
      if (info) html += `<p>${escapeHtml(info.fact)}</p>`;
      if (info?.partial) html += `<div class="note">Больше половины этого спутника никто никогда не видел: «Вояджер-2» пролетел мимо один раз и снял только освещённую южную часть. Остальное дорисовано рельефом снятой части, чтобы шар не выглядел обрезанным, — это реконструкция, а не карта.</div>`;
      html += `<table><tbody id="live">${liveRows(sel, false)}</tbody>`;
      html += row(`Расстояние до ${PLANET_GENITIVE[m.parent] ?? "планеты"}`, fmtKm(m.a * AU_KM));
      if (m.i > Math.PI / 2) html += row("Направление", "обратное (ретроградное)");
      html += row("Орбита", "NASA JPL Horizons");
      html += `</table><div class="actions">${flyButton}${camButton()}</div>`;
    } else {
      const name = nameOf(sel);
      const fact = sel.kind === "planet" ? PLANET_FACTS[sel.id]
        : sel.kind === "moon" ? "Единственный естественный спутник Земли. Всегда повёрнута к нам одной стороной."
          : "Звезда в центре системы. В ней 99,86 % всей массы Солнечной системы.";
      const kind = sel.kind === "planet" ? "Планета" : sel.kind === "moon" ? "Спутник Земли" : "Звезда";
      html += `<div class="kind">${kind}</div><h2>${escapeHtml(name)}</h2>`;
      const diam = sel.kind === "planet" ? PLANETS.find((x) => x.id === sel.id)!.radiusKm * 2 : sel.kind === "moon" ? 3474.8 : 1_391_400;
      const year = sel.kind === "planet" ? fmtYears(periodDays(PLANETS.find((x) => x.id === sel.id)!.el[0]) / 365.25).replace(" года", " г.") : sel.kind === "moon" ? "27,3 сут" : "—";
      const isEarth = sel.kind === "planet" && sel.id === "earth";
      html += `<div class="tiles">${tile(isEarth ? "От Солнца" : "От Земли", shortDistance(sel), "tile-earth")}${tile("Диаметр", fmtKm(diam))}${tile(sel.kind === "moon" ? "Оборот" : "Год", year)}</div>`;
      html += `<p>${escapeHtml(fact)}</p>`;
      const sats = sel.kind === "planet" ? data.moons.filter((m) => m.parent === sel.id) : [];
      if (sats.length) {
        html += `<div class="secondary small">Спутники</div><div class="chips sat-chips">${sats
          .map((m) => `<button data-sat="${m.id}">${escapeHtml(SATELLITES[m.id]?.ru ?? m.id)}</button>`).join("")}</div>`;
      }
      html += `<table><tbody id="live">${liveRows(sel, false)}</tbody>`;
      if (sel.kind === "planet") html += row("Большая полуось", `${nf(3).format(PLANETS.find((x) => x.id === sel.id)!.el[0])} а. е.`);
      html += `</table><div class="actions">${flyButton}${camButton()}</div>`;
    }
    cardBody.innerHTML = html;
  }

  // small preview in the card; a click opens the model full screen
  const overlayViewer = new ModelViewer();
  function showPreview(id: string): void {
    const box = document.getElementById("model-box");
    if (!box) return;
    const hint = box.querySelector(".expand");
    void viewer.show(box, id, false).then(() => {
      if (hint && !box.contains(hint)) box.appendChild(hint);
    });
  }
  function openModelOverlay(): void {
    const sel = state.selection;
    const mid = modelIdOf(sel);
    if (!sel || !mid) return;
    viewer.dispose();
    $("#mo-title").textContent = nameOf(sel);
    $("#model-overlay").hidden = false;
    void overlayViewer.show($("#mo-stage"), mid, true);
  }
  function closeModelOverlay(): void {
    overlayViewer.dispose();
    $("#mo-stage").innerHTML = "";
    $("#model-overlay").hidden = true;
    const sel = state.selection;
    const mid = modelIdOf(sel);
    if (mid) showPreview(mid);
  }
  $("#mo-close").addEventListener("click", closeModelOverlay);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#model-overlay").hidden) closeModelOverlay();
  });
  cardBody.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && (e.target as HTMLElement).id === "model-box") {
      e.preventDefault();
      openModelOverlay();
    }
  });

  cardBody.addEventListener("click", (ev) => {
    const viBtn = (ev.target as HTMLElement).closest("[data-vi]") as HTMLElement | null;
    if (viBtn && state.selection?.kind === "asteroid") {
      const k = state.selection.k;
      const imp = impactByDes.get(data.info.pdes[k])!;
      startScenario({ k, target: "earth", vi: imp.vis[Number(viBtn.dataset.vi)], imp });
      return;
    }
    const wiBtn = (ev.target as HTMLElement).closest("[data-whatif]") as HTMLElement | null;
    if (wiBtn && state.selection?.kind === "asteroid") {
      startWhatIf(state.selection.k, wiBtn.dataset.whatif as TargetId);
      return;
    }
    const pbBtn = (ev.target as HTMLElement).closest("[data-pb]") as HTMLElement | null;
    if (pbBtn && playback) {
      if (pbBtn.dataset.pb === "again") startScenario(playback.params);
      if (pbBtn.dataset.pb === "close") stopPlayback();
      return;
    }
    const satBtn = (ev.target as HTMLElement).closest("[data-sat]") as HTMLElement | null;
    if (satBtn) {
      const sel: Selection = { kind: "sat", id: satBtn.dataset.sat! };
      select(sel);
      flyTo(sel);
      return;
    }
    if ((ev.target as HTMLElement).closest("#model-box")) {
      openModelOverlay();
      return;
    }
    const btn = (ev.target as HTMLElement).closest("[data-act]") as HTMLElement | null;
    if (btn?.dataset.act === "fly" && state.selection) flyTo(state.selection);
    if (btn?.dataset.act === "cam") {
      state.camMode = state.camMode === "chase" ? "fixed" : "chase";
      if (state.camMode === "fixed") {
        state.follow = null; // the camera stays where it is; the object flies on
        state.flight = null;
      } else if (state.selection) {
        state.follow = state.selection;
        flyTo(state.selection, camera.position.distanceTo(controls.target));
      }
      btn.textContent = camText();
    }
  });
  $("#card-close").addEventListener("click", () => (playback ? stopPlayback() : cleanup ? leaveCleanup() : select(null)));
  makeSheet(card, [card.querySelector<HTMLElement>(".grip")!], () => compactLayout.matches);
  makeSheet($("#panel"), [$("#panel").querySelector<HTMLElement>(".grip")!, $("#panel").querySelector<HTMLElement>(".p-head")!], () => compactLayout.matches);
  foldOnSky(renderer.domElement, [card, $("#panel")], () => compactLayout.matches);

  // ---------- picking ----------

  let down: { x: number; y: number; t: number } | null = null;
  renderer.domElement.addEventListener("pointerdown", (e) => {
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if ((playback && playback.phase !== "done") || missionCam.active) return;
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const quick = performance.now() - down.t < 500;
    down = null;
    if (moved > 6 || !quick) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const nx = (e.clientX / w) * 2 - 1;
    const ny = -(e.clientY / h) * 2 + 1;
    const touch = e.pointerType === "touch" ? 1.8 : 1;
    let best: Body | null = null;
    let bestD = 16 * touch;
    const v = new THREE.Vector3();
    for (const b of bodies) {
      if (!b.group.visible) continue;
      v.copy(b.group.position).project(camera);
      if (v.z > 1) continue;
      const rPx = screenRadius(b.radius, b.group.position);
      const d = Math.hypot(((v.x - nx) * w) / 2, ((v.y - ny) * h) / 2) - rPx;
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best) {
      select(best.sel);
      centerOn(best.sel);
      return;
    }
    if (sats && sats.cloud.points.visible) {
      const ks = sats.cloud.pick(state.jd, sats.cloud.points.position, camera, nx, ny, w, h, 8 * touch);
      if (ks >= 0) {
        const sel: Selection = { kind: "orb", k: ks };
        select(sel);
        centerOn(sel);
        return;
      }
    }
    const k = cloud.points.visible ? cloud.pick(state.jd, camera, nx, ny, w, h, 12 * touch) : -1;
    let picked: Selection | null = k >= 0 ? { kind: "asteroid", k } : null;
    if (!picked && far.outer) {
      const ko = far.outer.pick(state.jd, camera, nx, ny, w, h, 10 * touch);
      if (ko >= 0) picked = { kind: "far", src: "outer", k: ko };
    }
    if (!picked && far.belt && far.belt.points.visible) {
      const kb = far.belt.pick(state.jd, camera, nx, ny, w, h, 8 * touch);
      if (kb >= 0) picked = { kind: "far", src: "belt", k: kb };
    }
    select(picked);
    if (picked) centerOn(picked);
  });

  function screenRadius(radius: number, pos: THREE.Vector3): number {
    if (radius <= 0) return 0;
    const d = camera.position.distanceTo(pos);
    return (radius / d) * (window.innerHeight / 2) / Math.tan((camera.fov * Math.PI) / 360);
  }

  // ---------- panel UI ----------

  const classOn: Record<string, boolean> = { APO: true, AMO: true, ATE: true, IEO: true };
  const phaBox = $<HTMLInputElement>("#chk-pha");
  function updateFilter(): void {
    cloud.setFilter(classOn, phaBox.checked);
    $("#stats").textContent = `Показано ${nf(0).format(cloud.visibleCount())} из ${nf(0).format(cloud.count)} астероидов`;
  }
  document.querySelectorAll<HTMLInputElement>("input[data-cls]").forEach((box) => {
    box.addEventListener("change", () => {
      classOn[box.dataset.cls!] = box.checked;
      updateFilter();
    });
  });
  phaBox.addEventListener("change", updateFilter);
  document.querySelectorAll<HTMLInputElement>("input[data-far]").forEach((box) => box.addEventListener("change", () => {
    farOn[box.dataset.far!] = box.checked;
    applyFarFilter();
  }));
  $<HTMLInputElement>("#chk-dust").addEventListener("change", (e) => {
    beltDust.visible = kuiperDust.visible = (e.target as HTMLInputElement).checked;
  });
  $<HTMLInputElement>("#chk-oort").addEventListener("change", (e) => {
    oort.visible = (e.target as HTMLInputElement).checked;
  });
  $("#btn-belt-full").addEventListener("click", async () => {
    const btn = $<HTMLButtonElement>("#btn-belt-full");
    if (far.beltFull) return;
    btn.disabled = true;
    try {
      const elems = await loadBeltFull((share) => (btn.textContent = `Загружаю весь пояс… ${Math.round(share * 100)} %`));
      if (far.belt) scene.remove(far.belt.points);
      if (state.selection?.kind === "far" && state.selection.src === "belt") select(null);
      far.belt = makeFarCloud(elems, 2, 0.45);
      far.beltNames = [];
      far.beltFull = true;
      applyFarFilter();
      btn.textContent = `Весь пояс: ${nf(0).format(far.belt.count)} астероидов`;
    } catch {
      btn.disabled = false;
      btn.textContent = "Не удалось загрузить — попробовать ещё раз";
    }
  });
  $<HTMLInputElement>("#chk-ast").addEventListener("change", (e) => {
    cloud.points.visible = (e.target as HTMLInputElement).checked;
  });
  $("#legend-open").addEventListener("click", () => openTab("layers"));
  $<HTMLInputElement>("#chk-orbits").addEventListener("change", (e) => {
    orbitGroup.visible = (e.target as HTMLInputElement).checked;
  });
  $<HTMLInputElement>("#chk-grid").addEventListener("change", (e) => {
    grid.visible = (e.target as HTMLInputElement).checked;
  });
  $<HTMLInputElement>("#chk-sky").addEventListener("change", (e) => {
    sky.visible = (e.target as HTMLInputElement).checked;
  });
  $<HTMLInputElement>("#rng-share").addEventListener("input", (e) => {
    const share = Number((e.target as HTMLInputElement).value) / 100;
    $("#rng-share-v").textContent = `${Math.round(share * 100)} %`;
    cloud.setShare(share);
    far.outer?.setShare(share);
    far.belt?.setShare(share);
    updateFilter();
  });
  $<HTMLInputElement>("#rng-size").addEventListener("input", (e) => {
    cloud.material.uniforms.uSizeScale.value = Number((e.target as HTMLInputElement).value);
  });
  updateFilter();

  let phaCount = 0;
  for (let k = 0; k < cloud.count; k++) if (cloud.isPha(k)) phaCount++;
  $("#st-neo").textContent = `Околоземных астероидов: ${nf(0).format(cloud.count)}`;
  $("#st-pha").textContent = `Потенциально опасных: ${nf(0).format(phaCount)} · в списке риска Sentry: ${nf(0).format(Object.keys(data.info.sentry).length)}`;
  $("#st-upd").textContent = `Загружено: ${fmtUtc(jdFromDate(new Date(data.meta.updated)), false)} UTC`;
  function updateDataAge(): void {
    const hours = (Date.now() - new Date(data.meta.updated).getTime()) / 3.6e6;
    const ago = hours < 1 ? "меньше часа назад" : hours < 48 ? `${Math.floor(hours)} ч назад` : `${Math.floor(hours / 24)} сут назад`;
    const el = $("#data-age");
    el.classList.toggle("stale", hours > 48);
    el.innerHTML = `Каталог обновлён <b>${new Date(data.meta.updated).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}</b> · ${ago}`
      + (hours > 48 ? "<br>Данные устарели: запусти <b>npm run data</b>" : "");
  }
  updateDataAge();
  setInterval(updateDataAge, 60_000);

  // ---------- sections: a dock on the left (or at the bottom on phones) opens one panel ----------

  const panel = $("#panel");
  const TAB_KEY = "tab";
  function openTab(id: string | null): void {
    panel.hidden = !id;
    document.body.classList.toggle("tab-open", !!id);
    document.querySelectorAll<HTMLButtonElement>("#dock [data-tab]").forEach((b) => {
      const on = b.dataset.tab === id;
      b.classList.toggle("on", on);
      b.setAttribute("aria-expanded", String(on));
      if (on) $("#panel-title").textContent = b.textContent!.trim();
    });
    if (id) {
      panel.querySelectorAll<HTMLElement>("[data-pane]").forEach((x) => (x.hidden = x.dataset.pane !== id));
      $("#panel-body").scrollTop = 0;
      if (id === "missions") updateScores();
    }
    if (!compactLayout.matches) sessionStorage.setItem(TAB_KEY, id ?? "");
  }
  document.querySelectorAll<HTMLButtonElement>("#dock [data-tab]").forEach((b) => b.addEventListener("click", () => {
    openTab(b.classList.contains("on") ? null : b.dataset.tab!);
  }));
  $("#panel-close").addEventListener("click", () => openTab(null));
  function closeMobilePanel(): void {
    if (compactLayout.matches) openTab(null);
  }
  // what has been achieved, on the mission tiles
  let scored = false;
  function updateScores(): void {
    award(() => earn(flown()), !scored);
    scored = true;
    const n = (k: string) => Number(localStorage.getItem(k) ?? 0);
    const text: Record<string, string> = {
      debris: n("removedTonnes") ? `убрано ${nf(1).format(n("removedTonnes"))} т` : "",
      defend: n("earthSaved") ? `Земля спасена: ${n("earthSaved")}` : "",
      moon: n("moonBest") ? `лучшая посадка: ${nf(1).format(n("moonBest"))} м/с` : "",
      mining: n("sampleGrams") ? `привезено ${nf(0).format(n("sampleGrams"))} г` : "",
      hubble: n("hubbleFixed") ? `починок: ${n("hubbleFixed")} из 5` : "",
      comet: (() => {
        const b = JSON.parse(localStorage.getItem("cometBest") ?? "null") as { touches: number; lit: boolean } | null;
        return b ? `касаний: ${b.touches}, ${b.lit ? "на солнце" : "в тени"}` : "";
      })(),
      hunt: found().length ? `планет найдено: ${found().length} из ${STARS.length}` : "",
      docking: localStorage.getItem("dockBest") ? `касание ${n("dockBest").toFixed(2).replace(".", ",")} м/с` : "",
      voyager: n("tourPlanets") ? (n("tourPlanets") > 3 ? "долетел до Нептуна" : `планет пройдено: ${n("tourPlanets")} из 4`) : "",
      mars: localStorage.getItem("marsBest") !== null ? `лучший промах: ${nf(1).format(n("marsBest"))} км` : "",
    };
    document.querySelectorAll<HTMLElement>("[data-score]").forEach((e) => (e.textContent = text[e.dataset.score!] ?? ""));
  }

  document.querySelectorAll<HTMLButtonElement>("[data-goto]").forEach((b) => {
    b.addEventListener("click", () => {
      const id = b.dataset.goto!;
      closeMobilePanel();
      const regions: Record<string, number> = { overview: 4.2, belt: 7, kuiper: 110, oort: 260_000 };
      if (regions[id]) {
        select(null);
        flyTo({ kind: "sun" }, regions[id]);
        return;
      }
      const named = bodies.find((b) => (b.sel.kind === "probe" && b.sel.id === id) || b.name === id);
      if (named && named.sel.kind !== "planet") {
        if (named.sel.kind === "orb") state.jd = jdFromDate(new Date()); // satellites are known only near today
        select(named.sel);
        flyTo(named.sel);
        return;
      }
      const sel: Selection = id === "sun" ? { kind: "sun" } : id === "moon" ? { kind: "moon" } : { kind: "planet", id };
      select(sel);
      flyTo(sel);
    });
  });

  // search
  const searchBox = $<HTMLInputElement>("#search");
  const results = $("#search-results");
  const lowerNames = data.info.name.map((n) => n.toLowerCase());
  searchBox.addEventListener("input", () => {
    const q = searchBox.value.trim().toLowerCase();
    results.innerHTML = "";
    if (q.length < 2) return;
    for (const b of bodies.filter((x) => x.name.toLowerCase().includes(q) || (x.label.element.textContent ?? "").toLowerCase().includes(q)).slice(0, 4)) {
      const btn = document.createElement("button");
      btn.className = "is-body";
      btn.textContent = b.name;
      btn.addEventListener("click", () => {
        select(b.sel);
        flyTo(b.sel);
        results.innerHTML = "";
        searchBox.value = "";
        closeMobilePanel();
      });
      results.appendChild(btn);
    }
    const hits: number[] = [];
    const alias = SEARCH_ALIASES[q];
    if (alias) {
      const k = data.info.pdes.indexOf(alias);
      if (k >= 0) hits.push(k);
    }
    for (let k = 0; k < lowerNames.length && hits.length < 8; k++) {
      if (!hits.includes(k) && lowerNames[k].includes(q)) hits.push(k);
    }
    for (const k of hits) {
      const b = document.createElement("button");
      b.textContent = data.info.name[k];
      b.addEventListener("click", () => {
        select({ kind: "asteroid", k });
        flyTo({ kind: "asteroid", k });
        results.innerHTML = "";
        searchBox.value = "";
        closeMobilePanel();
      });
      results.appendChild(b);
    }
    // the belt and the outer Solar System (Ceres, Pluto, Eris…)
    const farHits: { src: "outer" | "belt"; k: number }[] = [];
    for (const [src, names] of [["outer", far.outerNames], ["belt", far.beltNames]] as ["outer" | "belt", string[]][]) {
      for (let k = 0; k < names.length && hits.length + farHits.length < 8; k++) {
        if (names[k].toLowerCase().includes(q)) farHits.push({ src, k });
      }
    }
    for (const f of farHits) {
      const b = document.createElement("button");
      b.textContent = (f.src === "outer" ? far.outerNames : far.beltNames)[f.k];
      b.addEventListener("click", () => {
        const sel: Selection = { kind: "far", src: f.src, k: f.k };
        select(sel);
        flyTo(sel);
        results.innerHTML = "";
        searchBox.value = "";
        closeMobilePanel();
      });
      results.appendChild(b);
    }
    if (!results.children.length) results.innerHTML = '<div class="muted small">Ничего не найдено</div>';
  });

  // close approaches
  await breathe();
  const apList = $("#approaches");
  const ldPos = (ld: number) => Math.min(100, Math.sqrt(ld / 20) * 100).toFixed(1); // square root: room for the closest
  const pdesIndex = new Map(data.info.pdes.map((p, k) => [p, k]));
  for (const ap of data.approaches) {
    const li = document.createElement("li");
    const ld = ap.dist / LD_AU;
    li.className = ld < 1 ? "inside" : "";
    li.innerHTML = `<div class="ap-main"><div class="ap-name">${escapeHtml(ap.name)}</div>
      <div class="ap-sub">${fmtLocal(ap.jd)} · ${sizeText(ap.diameter, ap.h, true)} · ${nf(1).format(ap.vRel)} км/с</div></div>
      <div class="ap-ld"><b>${nf(1).format(ld)}</b><span>до Луны</span></div>
      <div class="ap-scale" aria-hidden="true"><i class="moon" style="left:${ldPos(1)}%"></i><i class="rock" style="left:${ldPos(ld)}%"></i></div>`;
    li.title = `${fmtDistance(ap.dist)}${ld < 1 ? " — ближе, чем Луна" : ""}`;
    li.addEventListener("click", () => {
      state.jd = ap.jd - 0.5;
      setSpeed(1 / 24);
      const k = pdesIndex.get(ap.des);
      select(k !== undefined ? { kind: "asteroid", k } : { kind: "approach", ap });
      flyTo({ kind: "approach", ap }, Math.max(0.008, ap.dist * 4));
      closeMobilePanel();
    });
    apList.appendChild(li);
  }
  if (!data.approaches.length) apList.innerHTML = '<li class="muted">Нет данных</li>';

  // spacecraft at other worlds
  const mcList = $("#mission-craft-list");
  const MC_GROUPS: [MissionCraft["center"], string][] = [["mars", "У Марса"], ["jupiter", "У Юпитера"], ["moon", "У Луны"], ["sun", "В полёте"]];
  for (const [center, title] of MC_GROUPS) {
    const list = data.missionCraft.filter((c) => c.center === center);
    if (!list.length) continue;
    const head = document.createElement("li");
    head.className = "mc-group";
    head.textContent = title;
    mcList.appendChild(head);
    for (const c of list) {
      const li = document.createElement("li");
      const info = MISSION_INFO[c.id];
      li.innerHTML = `<div>${escapeHtml(c.name)}</div><div class="t-sub">${info ? `${escapeHtml(info.agency)} · ${info.launch}` : ""}</div>`;
      li.addEventListener("click", () => {
        state.jd = jdFromDate(new Date()); // trajectories cover the weeks around today
        const sel: Selection = { kind: "mcraft", id: c.id };
        select(sel);
        flyTo(sel);
        closeMobilePanel();
      });
      mcList.appendChild(li);
    }
  }

  // telescopes
  const tList = $("#telescopes");
  for (const sc of data.spacecraft) {
    const li = document.createElement("li");
    const t = TELESCOPES[sc.id];
    li.innerHTML = `<div>${escapeHtml(sc.name)}${t && !t.active ? '<span class="t-off">выключен</span>' : ""}</div>
      <div class="t-sub">${t ? escapeHtml(t.orbit) : ""}</div>`;
    li.addEventListener("click", () => {
      const sel: Selection = { kind: "craft", id: sc.id };
      select(sel);
      flyTo(sel);
      closeMobilePanel();
    });
    tList.appendChild(li);
  }

  $("#credits").innerHTML = `Орбиты: MPC · физ. данные: NASA JPL SBDB · сближения и риск: NASA CNEOS · телескопы: JPL Horizons ·
    текстуры и 3D-модели: NASA (Blue Marble, LRO, GIBS, NASA 3D Resources, SVS Tycho). Снимки Хаббла: NASA, ESA, STScI. Рельеф Марса, Луны и Меркурия: MOLA, LOLA, MESSENGER. Карты планет: Solar System Scope (CC BY 4.0). Солнце, Уран и кольца нарисованы программно.
    Ориентация осей планет: IAU WGCCRE. Положения считаются в реальном времени по орбитам; вдали от сегодняшней даты точность снижается.`;

  // ---------- time controls ----------

  const speedSel = $<HTMLSelectElement>("#sel-speed");
  const playBtn = $("#btn-play");
  const revBtn = $("#btn-reverse");
  function setSpeed(rate: number): void {
    state.rate = rate;
    state.playing = true;
    const opt = [...speedSel.options].reduce((a, b) => (Math.abs(Number(b.value) - rate) < Math.abs(Number(a.value) - rate) ? b : a));
    speedSel.value = opt.value;
    updateTimeUi();
  }
  function updateTimeUi(): void {
    playBtn.innerHTML = state.playing
      ? '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>';
    revBtn.classList.toggle("active", state.reverse);
    $("#clock").classList.toggle("paused", !state.playing);
    $("#btn-time span").textContent = speedSel.selectedIndex === 0 && !state.reverse ? "" : `${state.reverse ? "−" : ""}${speedSel.options[speedSel.selectedIndex].text}`;
  }
  speedSel.addEventListener("change", () => setSpeed(Number(speedSel.value)));
  const stepSpeed = (d: number) => {
    const i = Math.min(speedSel.options.length - 1, Math.max(0, speedSel.selectedIndex + d));
    setSpeed(Number(speedSel.options[i].value));
  };
  $("#btn-time").addEventListener("click", () => {
    const open = $("#clock").classList.toggle("open");
    $("#btn-time").setAttribute("aria-expanded", String(open));
  });
  $("#btn-slower").addEventListener("click", () => stepSpeed(-1));
  $("#btn-faster").addEventListener("click", () => stepSpeed(1));
  $("#inp-date").addEventListener("click", (e) => (e.currentTarget as HTMLInputElement).showPicker?.());
  playBtn.addEventListener("click", () => {
    state.playing = !state.playing;
    updateTimeUi();
  });
  revBtn.addEventListener("click", () => {
    state.reverse = !state.reverse;
    updateTimeUi();
  });
  // the model's clock often leaves the present (scenarios, missions, approaches, fast playback):
  // say so plainly and light up "Сейчас"
  let offsetShown = "";
  function showTimeOffset(jd: number): void {
    const diff = jd - jdFromDate(new Date()); // days
    const live = Math.abs(diff) < 2 / 1440;
    let text = "";
    if (!live) {
      const a = Math.abs(diff);
      const span = a >= 365.25 * 2 ? `${(a / 365.25).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} г.`
        : a >= 2 ? `${Math.round(a).toLocaleString("ru-RU")} дн.`
        : a >= 2 / 24 ? `${Math.round(a * 24)} ч`
        : `${Math.round(a * 1440)} мин`;
      text = diff > 0 ? `на ${span} вперёд` : `на ${span} назад`;
    }
    if (text === offsetShown) return;
    offsetShown = text;
    const el = $("#time-offset");
    el.hidden = live;
    el.textContent = text;
    $("#btn-now").classList.toggle("attn", !live);
  }
  $("#btn-now").addEventListener("click", () => {
    state.jd = jdFromDate(new Date());
    state.reverse = false;
    setSpeed(1 / 86400);
  });
  $<HTMLInputElement>("#inp-date").addEventListener("change", (e) => {
    const v = (e.target as HTMLInputElement).value;
    if (v) state.jd = Math.min(JD_MAX, Math.max(JD_MIN, jdFromDate(new Date(`${v}T12:00:00Z`))));
  });
  updateTimeUi();

  const fitWindow = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    labels.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener("resize", fitWindow);
  // an iPhone reports the old size for a moment after it is turned
  window.addEventListener("orientationchange", () => { for (const ms of [120, 450]) setTimeout(() => window.dispatchEvent(new Event("resize")), ms); });

  // ---------- HUD: scale bar & readout ----------

  const NICE_KM = [0.0001, 0.0002, 0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6, 2e6, 5e6, 1e7, 2e7, 5e7];
  const NICE_AU = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000];
  function updateHud(): void {
    const dist = camera.position.distanceTo(controls.target);
    const auPerPx = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / window.innerHeight;
    const target = 140 * auPerPx;
    let au: number;
    let text: string;
    if (target * AU_KM < 0.6e8) {
      const km = NICE_KM.reduce((a, b) => (b <= target * AU_KM ? b : a), NICE_KM[0]);
      au = km / AU_KM;
      text = km >= 1e6 ? `${nf(0).format(km / 1e6)} млн км` : km >= 1 ? `${nf(0).format(km)} км` : `${nf(1).format(km * 1000)} м`;
    } else {
      const v = NICE_AU.reduce((a, b) => (b <= target ? b : a), NICE_AU[0]);
      au = v;
      text = v >= 63_241 ? `${nf(1).format(v / 63_241)} св. года` : `${nf(1).format(v)} а. е.`;
    }
    $("#scalebar-line").style.width = `${Math.round(au / auPerPx)}px`;
    $("#scalebar-text").textContent = text;
    const focus = state.selection ?? state.follow;
    const tgt = focus ? nameOf(focus) : "—";
    const speed = focus ? speedText(focus) : "";
    $("#readout").innerHTML = `${focus ? `«${escapeHtml(tgt)}»${speed ? ` летит <b>${speed}</b>` : ""} · ` : ""}камера в <b>${fmtDistance(dist)}</b>`
      + (state.exaggerated ? ` · <span class="important">${state.exaggerated}</span>` : "");
  }

  /** Speed relative to the body it circles (the Sun, Earth or its planet). */
  function speedText(sel: Selection): string {
    const dt = 1 / 1440; // one minute
    const rel = (jd: number): Vec3 | null => {
      const p = positionOf(sel, jd);
      if (!p) return null;
      if (sel.kind === "moon" || sel.kind === "craft" || sel.kind === "orb") return [p[0] - earthPos(jd)[0], p[1] - earthPos(jd)[1], p[2] - earthPos(jd)[2]];
      if (sel.kind === "mcraft") {
        const c = centerPos(mcraftByID.get(sel.id)!.center, jd);
        return [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      }
      if (sel.kind === "sat") return satOffset(moonByID.get(sel.id)!, jd);
      return p;
    };
    const a = rel(state.jd - dt), b = rel(state.jd + dt);
    if (!a || !b || sel.kind === "sun") return "";
    const v = (distance(a, b) * AU_KM) / (2 * dt * 86400);
    const mc = sel.kind === "mcraft" ? mcraftByID.get(sel.id)!.center : null;
    const around = sel.kind === "moon" || sel.kind === "craft" || sel.kind === "orb" ? "вокруг Земли"
      : mc === "moon" ? "вокруг Луны" : mc === "mars" || mc === "jupiter" ? `вокруг ${PLANET_GENITIVE[mc]}`
      : sel.kind === "sat" ? `вокруг ${PLANET_GENITIVE[moonByID.get(sel.id)!.parent] ?? "планеты"}` : "вокруг Солнца";
    return `${nf(v < 10 ? 2 : 1).format(v)} км/с ${around}`;
  }

  // ---------- motion trail of the selected object ----------

  const TRAIL_N = 300;
  const trailPos = new Float32Array(TRAIL_N * 3);
  const trailCol = new Float32Array(TRAIL_N * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute("color", new THREE.BufferAttribute(trailCol, 3));
  const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  trail.frustumCulled = false;
  scene.add(trail);
  let trailHist: { jd: number; p: Vec3 }[] = [];
  let trailKey = "";
  function updateTrail(jd: number, rateDaysPerSec: number): void {
    const sel = state.selection;
    const key = sel ? JSON.stringify(sel) : "";
    const p = sel ? positionOf(sel, jd) : null;
    if (key !== trailKey || !p) {
      trailHist = [];
      trailKey = key;
    }
    if (!p) {
      trail.visible = false;
      return;
    }
    const last = trailHist[trailHist.length - 1];
    const step = Math.max(rateDaysPerSec * 0.05, 1e-9); // one sample per 50 ms of animation
    if (last && Math.abs(jd - last.jd) > step * 60) trailHist = []; // a jump in time: start over
    if (!last || Math.abs(jd - last.jd) >= step) {
      trailHist.push({ jd, p });
      if (trailHist.length > TRAIL_N) trailHist.shift();
    }
    const n = trailHist.length;
    for (let k = 0; k < n; k++) {
      const q = trailHist[k].p;
      // offsets from the current position keep float32 precise near the object
      trailPos[k * 3] = q[0] - p[0];
      trailPos[k * 3 + 1] = q[2] - p[2];
      trailPos[k * 3 + 2] = -(q[1] - p[1]);
      const f = (k / Math.max(1, n - 1)) ** 1.5 * 0.9;
      trailCol.set([f, f * 0.95, f * 0.85], k * 3);
    }
    trailGeo.setDrawRange(0, n);
    trailGeo.attributes.position.needsUpdate = true;
    trailGeo.attributes.color.needsUpdate = true;
    toV3(p, trail.position);
    trail.visible = n > 1;
  }

  // ---------- keep the followed object in the free part of the screen ----------

  // Panels cover parts of the canvas; shift the projection so the screen centre of the
  // scene lands in the middle of what is still visible (eased, so opening a card glides).
  const viewShift = { x: 0, y: 0 };
  function updateViewShift(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    let left = 0, right = w, top = 0, bottom = h;
    const dockBox = $("#dock").getBoundingClientRect(), clockBox = $("#clock").getBoundingClientRect();
    const guide = document.getElementById("guide"); // the tour: everything else is put away
    if (guide && flatPhone.matches) right = guide.getBoundingClientRect().left;
    else if (guide) bottom = guide.getBoundingClientRect().top;
    else if (flatPhone.matches) left = dockBox.right;
    else if (compactLayout.matches) {
      top = clockBox.bottom;
      bottom = dockBox.top;
    } else {
      left = dockBox.right;
      bottom = clockBox.top;
    }
    if (!panel.hidden && !guide) {
      const r = panel.getBoundingClientRect();
      if (r.right > w - 20) bottom = Math.min(bottom, r.top); // a sheet across the screen
      else left = r.right;
    }
    if (!card.hidden && card.getClientRects().length) {
      const r = card.getBoundingClientRect();
      // a sheet across the bottom takes height; a card on the right takes width
      if (r.left < 20 && r.right > w - 20) bottom = Math.min(bottom, r.top);
      else right = Math.min(right, r.left);
    }
    const tx = w / 2 - (left + right) / 2;
    const ty = h / 2 - (top + bottom) / 2;
    viewShift.x += (tx - viewShift.x) * 0.15;
    viewShift.y += (ty - viewShift.y) * 0.15;
    if (Math.abs(viewShift.x) < 0.5 && Math.abs(viewShift.y) < 0.5 && tx === 0 && ty === 0) camera.clearViewOffset();
    else camera.setViewOffset(w, h, Math.round(viewShift.x), Math.round(viewShift.y), w, h);
  }

  // ---------- impact scenarios ----------

  type TargetId = "earth" | "moon" | "mars";
  const marsDef = PLANETS.find((p) => p.id === "mars")!;
  const TARGETS: Record<TargetId, { name: string; into: string; radiusKm: number; g: number; vEsc: number; airburstBelowM: number; pos: (jd: number) => Vec3; sel: Selection }> = {
    earth: { name: "Земля", into: "в Землю", radiusKm: 6371, g: 9.81, vEsc: 11.19, airburstBelowM: 60, pos: (jd) => earthPos(jd), sel: { kind: "planet", id: "earth" } },
    moon: { name: "Луна", into: "в Луну", radiusKm: 1737.4, g: 1.62, vEsc: 2.38, airburstBelowM: 0, pos: (jd) => add(earthPos(jd), moonGeocentric(jd)), sel: { kind: "moon" } },
    mars: { name: "Марс", into: "в Марс", radiusKm: 3389.5, g: 3.71, vEsc: 5.03, airburstBelowM: 8, pos: (jd) => planetPosition(marsDef, jd), sel: { kind: "planet", id: "mars" } },
  };

  // a real event: a Horizons track (des) or Chelyabinsk, rebuilt from its published orbit
  interface RealParams { key: string; name: string; track?: number[][]; fireball: Fireball | null; h: number | null }
  interface ScenarioParams {
    k: number; target: TargetId; vi?: VirtualImpactor; imp?: ImpactObject; jdAim?: number; real?: RealParams;
    deflect?: Deflection & { probes: number; years: number };
  }
  interface Playback {
    params: ScenarioParams;
    tr: Trajectory;
    contactKm: number; // radius of the contact sphere (surface plus burst altitude)
    name: string;
    diameterM: number;
    phase: "fly" | "boom" | "done";
    boomStart: number;
    rock: THREE.Mesh;
    path: THREE.Line;
    flash: THREE.Sprite;
    marker: THREE.Object3D | null;
    latLon: [number, number] | null;
  }
  let playback: Playback | null = null;
  let pbTextTimer = 0;
  const scenarioBar = $("#scenario-bar");

  function fmtMt(mt: number): string {
    if (mt < 0.001) return `${nf(1).format(mt * 1e6)} т`;
    if (mt < 1) return `${nf(0).format(mt * 1000)} кт`;
    return `${nf(mt < 10 ? 1 : 0).format(mt)} Мт`;
  }
  function fmtDay(jd: number): string {
    return dateFromJd(jd).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }
  function fmtCountdown(days: number): string {
    if (days > 2) return `${nf(0).format(Math.floor(days))} сут ${pad(Math.floor((days % 1) * 24))} ч`;
    const sec = Math.max(0, Math.round(days * 86400));
    return `${pad(Math.floor(sec / 3600))}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
  }
  function diameterM(k: number, imp?: ImpactObject): number {
    const d = imp?.diameter ?? data.info.diameter[k];
    if (d) return d * 1000;
    const [lo, hi] = diameterFromH(cloud.h(k));
    return Math.sqrt(lo * hi) * 1000;
  }

  function startWhatIf(k: number, target: TargetId): void {
    const t = TARGETS[target];
    const best = bestImpactDate(cloud.elements(k), t.pos, state.jd, 60);
    if (best.gapAu > 0.1) {
      cardBody.insertAdjacentHTML("beforeend", `<div class="note danger">Орбита этого астероида ни разу за 60 лет не подходит к цели ближе ${nf(2).format(best.gapAu)} а. е. Чтобы врезаться ${t.into}, ему нужен огромный толчок — такой сценарий нереален.</div>`);
      return;
    }
    startScenario({ k, target, jdAim: best.jd });
  }

  function buildTrajectory(params: ScenarioParams, contactKm: number): Trajectory {
    const t = TARGETS[params.target];
    const r = params.real;
    if (r?.track) return trackTrajectory(r.track, t.pos, contactKm / AU_KM);
    if (r && r.key === "chelyabinsk" && r.fireball) {
      // Borovička et al. 2013 (Nature 503): a = 1.72 AU, e = 0.571, i = 4.98°, ω = 107.67°, Ω = 326.459°
      const el = { a: 1.72, e: 0.571, i: 4.98 * (Math.PI / 180), node: 326.459 * (Math.PI / 180), peri: 107.67 * (Math.PI / 180), m0: 0, epoch: 0 };
      const jd = jdFromDate(new Date(`${r.fireball.date.replace(" ", "T")}Z`));
      const site = latLonToEcliptic(r.fireball.lat, r.fireball.lon, jd).map((x) => (x * contactKm) / AU_KM) as Vec3;
      return scenarioTrajectory(buildImpact(el, t.pos, jd, contactKm / AU_KM, 0, site), 20);
    }
    // a deflected asteroid passes the target at the computed miss distance instead of hitting it
    const ip = params.deflect?.saved ? (params.deflect.missKm + t.radiusKm) / contactKm : 0.7;
    const sc = buildImpact(cloud.elements(params.k), t.pos, params.vi?.jd ?? params.jdAim!, contactKm / AU_KM, ip);
    return scenarioTrajectory(sc, Math.max(30, Math.min(90, sc.blendDays)));
  }

  function startScenario(params: ScenarioParams): void {
    stopPlayback();
    const t = TARGETS[params.target];
    const contactKm = t.radiusKm + (params.real?.fireball?.alt ?? (params.real ? 30 : 0));
    const tr = buildTrajectory(params, contactKm);
    select(null);
    state.follow = null;
    state.flight = null;
    state.playing = false;
    state.reverse = false;
    state.jd = tr.jdStart;
    controls.enabled = true; // the camera rides along, and the user may turn it and zoom
    pbUser = new THREE.Quaternion();
    pbZoom = 1;

    const seed = params.k >= 0 ? params.k : [...(params.real?.key ?? "x")].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) % 100000;
    const rock = new THREE.Mesh(rockGeometry(seed), rockMat);
    scene.add(rock);
    const pts: Vec3[] = [];
    const span = tr.jdContact - tr.jdStart;
    for (let i = 0; i <= 600; i++) pts.push(tr.pos(tr.jdContact - span * 1.3 + (span * 1.3 * i) / 600));
    const path = orbitLine(pts, 0xef5b5b, 0.9);
    scene.add(path);
    const flash = marker(softGlow, 0xffffff, 0.001, true);
    flash.visible = false;
    scene.add(flash);
    const realD = params.real?.h != null ? (() => { const [lo, hi] = diameterFromH(params.real!.h!); return Math.sqrt(lo * hi) * 1000; })() : 19;
    playback = {
      params, tr, contactKm,
      name: params.real ? params.real.name : data.info.name[params.k],
      diameterM: params.real ? realD : diameterM(params.k, params.imp),
      phase: "fly", boomStart: 0, rock, path, flash, marker: null, latLon: null,
    };
    scenarioBar.hidden = false;
    renderScenarioCard();
    card.hidden = false;
    updateTimeUi();
  }

  function stopPlayback(): void {
    if (!playback) return;
    scene.remove(playback.rock, playback.path, playback.flash);
    playback.rock.geometry.dispose();
    playback.marker?.removeFromParent();
    playback = null;
    scenarioBar.hidden = true;
    controls.enabled = true;
    card.hidden = true;
    updateTimeUi();
  }

  function scenarioEffects(p: Playback) {
    const t = TARGETS[p.params.target];
    if (p.params.real) {
      // a real track already includes Earth's pull; the sensors give the measured speed and energy
      const vImp = p.params.real.fireball?.vel ?? (p.params.real.track ? p.tr.vRelKms : Math.hypot(p.tr.vRelKms, t.vEsc));
      const kt = p.params.real.fireball?.energyKt;
      return { vImp, fx: impactEffects(p.diameterM, vImp, p.tr.angleDeg, t.g, t.airburstBelowM, kt != null ? kt / 1000 : undefined) };
    }
    const vImp = p.params.vi && p.params.imp?.vImp ? p.params.imp.vImp : Math.hypot(p.tr.vRelKms, t.vEsc);
    return { vImp, fx: impactEffects(p.diameterM, vImp, p.tr.angleDeg, t.g, t.airburstBelowM, p.params.vi?.energy) };
  }

  function fmtLatLon(ll: [number, number]): string {
    return `${nf(1).format(Math.abs(ll[0]))}° ${ll[0] >= 0 ? "с. ш." : "ю. ш."}, ${nf(1).format(Math.abs(ll[1]))}° ${ll[1] >= 0 ? "в. д." : "з. д."}`;
  }

  let savedRun: unknown = null;
  function renderDefendResult(): void {
    const p = playback!;
    const d = p.params.deflect!;
    const done = p.phase === "done";
    let html = `<div class="kind">Миссия · Защити Землю</div><h2>${escapeHtml(p.name)}</h2>`;
    html += `<p>${d.probes} ${d.probes === 1 ? "зонд" : d.probes < 5 ? "зонда" : "зондов"} врезались в астероид за ${d.years} ${d.years === 1 ? "год" : d.years < 5 ? "года" : "лет"} до удара и замедлили его на ${nf(2).format(d.dvMs * 1000)} мм/с.</p>`;
    if (!done) {
      html += `<div class="m-result">Летим к дате удара… <span class="secondary">Сдвиг к этому моменту: ${fmtKm(d.missKm)}</span></div>`;
    } else if (d.saved) {
      if (savedRun !== p) { // the card is drawn many times, the Earth is saved once
        savedRun = p;
        localStorage.setItem("earthSaved", String(Number(localStorage.getItem("earthSaved") ?? 0) + 1));
        updateScores();
      }
      html += `<div class="m-result ok"><div class="big-num">Земля спасена!</div>Астероид прошёл в ${fmtKm(d.missKm)} от центра Земли — дальше, чем ${fmtKm(d.captureKm)}, на которых её притяжение затянуло бы его.</div>`;
    } else {
      html += `<div class="m-result bad"><div class="big-num">Не хватило</div>Сдвиг ${fmtKm(d.missKm)}, а нужно больше ${fmtKm(d.captureKm)}: притяжение Земли всё равно затянуло астероид. Отправь больше зондов или начни раньше.</div>`;
    }
    html += `<p class="secondary small">Сдвиг ≈ 3 × толчок × время — правило для толчка вдоль орбиты. Сила одного зонда — как у NASA DART (580 кг, 6,1 км/с), который в 2022 году изменил орбиту астероида Диморф.</p>`;
    html += `<div class="actions"><button data-mission="defend">Попробовать ещё</button><button data-pb="close" class="ghost">Закрыть</button></div>`;
    cardBody.innerHTML = html;
  }

  function renderRealCard(): void {
    const p = playback!;
    const r = p.params.real!;
    const info = REAL_EVENTS[r.key];
    const { vImp, fx } = scenarioEffects(p);
    let html = `<div class="kind">Реальное падение · ${fmtDay(p.tr.jdContact)}</div>`;
    html += `<h2>${escapeHtml(r.name)} → ${escapeHtml(info?.place ?? "Земля")}</h2>`;
    // sensor energy when recorded, otherwise an estimate from size and speed
    const energy = r.fireball?.energyKt != null ? fmtMt(r.fireball.energyKt / 1000) : `≈ ${fmtMt(fx.energyMt)}`;
    html += `<div class="tiles">${tile("Энергия", energy, "", "important")}${tile("Скорость", `${nf(1).format(vImp)} км/с`)}${tile("Размер", r.key === "chelyabinsk" ? "≈ 19 м" : `≈ ${fmtSize(p.diameterM / 1000)}`)}</div>`;
    if (info) html += `<p>${escapeHtml(info.text)}</p>`;
    html += "<table>";
    html += row("Время (UTC)", fmtUtc(p.tr.jdContact, false));
    if (p.latLon) html += row("Место по траектории", fmtLatLon(p.latLon));
    if (r.fireball) {
      html += row("Место по сенсорам NASA", fmtLatLon([r.fireball.lat, r.fireball.lon]));
      if (r.fireball.alt) html += row("Высота взрыва", `${nf(1).format(r.fireball.alt)} км`);
    }
    // Chelyabinsk: the published entry angle (Borovička et al. 2013); the rebuilt path is only approximate
    html += row("Угол входа", r.key === "chelyabinsk" ? "≈ 18° к горизонту (по наблюдениям)" : `${nf(0).format(p.tr.angleDeg)}° к горизонту`);
    html += row("Это как", `${nf(fx.hiroshimas < 10 ? 1 : 0).format(fx.hiroshimas)} бомб «Хиросима»${r.fireball?.energyKt != null ? "" : " (оценка)"}`);
    html += `<tbody id="pb-live"></tbody></table>`;
    html += `<div class="note">${r.track
      ? "Траектория настоящая, из NASA JPL Horizons, с учётом притяжения Земли. Место и энергия взрыва — по сенсорам NASA (база болидов CNEOS)."
      : "Этот астероид не заметили заранее, поэтому его траектории в NASA нет. Путь построен по орбите, восстановленной по видеозаписям (Боровичка и др., Nature, 2013); место и энергия — по сенсорам NASA."}</div>`;
    html += `<div class="actions"><button data-pb="again">Повторить</button><button data-pb="close" class="ghost">Закрыть</button></div>`;
    cardBody.innerHTML = html;
  }

  function renderScenarioCard(): void {
    const p = playback!;
    if (p.params.real) {
      renderRealCard();
      return;
    }
    if (p.params.deflect) {
      renderDefendResult();
      return;
    }
    const t = TARGETS[p.params.target];
    const { vImp, fx } = scenarioEffects(p);
    let html = `<div class="kind">${p.phase === "done" ? "Итог сценария" : "Сценарий удара"}</div>`;
    html += `<h2>${escapeHtml(p.name)} → ${t.name}</h2>`;
    html += `<div class="tiles">${tile("Энергия", fmtMt(fx.energyMt), "", "important")}${tile("Скорость", `${nf(1).format(vImp)} км/с`)}${tile("Угол", `${nf(0).format(p.tr.angleDeg)}°`)}</div>`;
    const hiro = fx.hiroshimas;
    const cmp = fx.energyMt >= 10 ? `как ${nf(0).format(fx.energyMt / 10)} Тунгусских взрывов` : fx.energyMt >= 0.3 ? `как ${nf(1).format(fx.energyMt / 0.45)} Челябинских метеорита` : `${nf(1).format(fx.energyMt / 0.45 * 100)} % от Челябинского метеорита`;
    html += `<p>Размер ≈ ${fmtSize(p.diameterM / 1000)}. Энергия как у ${nf(0).format(hiro)} бомб «Хиросима» — ${cmp}.</p>`;
    if (p.phase === "done") {
      if (fx.airburst) html += `<div class="note important">Взорвётся в атмосфере на высоте десятков километров, как Челябинский метеорит: кратера не будет, но ударная волна выбьет стёкла в радиусе десятков километров.</div>`;
      else html += `<div class="note danger">Кратер диаметром около ${fx.craterKm! < 1 ? `${nf(0).format(fx.craterKm! * 1000)} м` : `${nf(1).format(fx.craterKm!)} км`}.</div>`;
      if (p.latLon) html += `<table>${row("Место удара (условно)", `${nf(0).format(Math.abs(p.latLon[0]))}° ${p.latLon[0] >= 0 ? "с. ш." : "ю. ш."}, ${nf(0).format(Math.abs(p.latLon[1]))}° ${p.latLon[1] >= 0 ? "в. д." : "з. д."}`)}${row("Дата и время (UTC)", fmtUtc(p.tr.jdContact, false))}</table>`;
    } else {
      html += `<table>${row("Дата удара (UTC)", fmtUtc(p.tr.jdContact, false))}<tbody id="pb-live"></tbody></table>`;
    }
    if (p.params.vi) {
      html += `<div class="note">Это не прогноз. Самая вероятная орбита ${escapeHtml(p.name)} проходит мимо. Этот вариант — один из ${nf(0).format(p.params.imp?.nImp ?? 1)} возможных по данным NASA Sentry, его шанс 1 из ${nf(0).format(1 / p.params.vi.ip)}.</div>`;
    } else {
      html += `<div class="note">Это игра «что если»: реальных данных о таком ударе нет. Дата подобрана как ближайший момент, когда ${t.name.toLowerCase()} оказывается у орбиты астероида.</div>`;
    }
    const corrKm = p.tr.residualAu * AU_KM;
    html += `<p class="secondary small">Поправка к орбите, чтобы попасть точно: ${corrKm < 1e6 ? `${nf(0).format(corrKm)} км` : `${nf(1).format(corrKm / 1e6)} млн км`}${p.tr.residualAu > 0.05 ? " — большая, сценарий маловероятен" : ""}. Место удара на поверхности условное: NASA публикует только коридор риска.</p>`;
    html += `<div class="actions"><button data-pb="again">Повторить</button><button data-pb="close" class="ghost">Закрыть сценарий</button></div>`;
    cardBody.innerHTML = html;
  }

  function stepPlayback(dt: number, now: number): void {
    const p = playback!;
    if (p.phase === "fly") {
      const rem = p.tr.jdContact - state.jd;
      const rate = Math.max(rem / 1.8, 20 / 86400); // exponential slow-down: ~20 s from three months out
      state.rate = rate;
      state.jd = Math.min(p.tr.jdContact, state.jd + rate * dt);
      if (state.jd >= p.tr.jdContact && p.params.deflect?.saved) {
        // a miss: the asteroid flies on; time keeps running so it can be seen leaving
        p.phase = "done";
        controls.enabled = true;
        const t = TARGETS[p.params.target];
        state.follow = t.sel;
        flyTo(t.sel, (p.params.deflect.missKm * 3) / AU_KM);
        state.rate = 1 / 24;
        state.playing = true;
        renderScenarioCard();
      } else if (state.jd >= p.tr.jdContact) {
        p.phase = "boom";
        p.boomStart = now;
        p.rock.visible = false;
        const t = TARGETS[p.params.target];
        const hit = add(t.pos(state.jd), p.tr.hitDir.map((x) => x * (p.contactKm / AU_KM)) as Vec3);
        toV3(hit, p.flash.position);
        p.flash.visible = true;
        // louder and longer for bigger impacts (log scale: ~1 kt quiet, ~1000 Mt full)
        const mt = scenarioEffects(p).fx.energyMt;
        audio.impact((Math.log10(Math.max(mt, 1e-3)) + 3) / 6);
      }
    } else if (p.phase === "boom") {
      const t = (now - p.boomStart) / 1000;
      const mat = p.flash.material as THREE.SpriteMaterial;
      p.flash.scale.setScalar(0.02 + 0.9 * Math.min(1, t / 0.5));
      mat.opacity = Math.max(0, 1 - t / 2.2);
      if (t > 2.4) finishPlayback();
    }
  }

  function finishPlayback(): void {
    const p = playback!;
    p.phase = "done";
    p.flash.visible = false;
    const t = TARGETS[p.params.target];
    // mark the impact point on the rotating surface of the target
    const body: THREE.Object3D = p.params.target === "moon" ? moonMesh : planetVisuals.get(p.params.target)!.body;
    const dir = toV3(p.tr.hitDir);
    const local = dir.applyQuaternion(body.quaternion.clone().invert()).normalize();
    p.latLon = p.params.target === "earth" ? eclipticToLatLon(p.tr.hitDir, p.tr.jdContact)
      : [(Math.asin(local.y) * 180) / Math.PI, (Math.atan2(-local.z, local.x) * 180) / Math.PI];
    const ring = marker(bracketTex, 0xef5b5b, 0.03);
    ring.position.copy(local).multiplyScalar(((t.radiusKm / AU_KM) * 1.01) / (body.scale.x || 1));
    body.add(ring);
    p.marker = ring;
    controls.enabled = true;
    state.follow = t.sel;
    flyTo(t.sel, (t.radiusKm / AU_KM) * 4);
    renderScenarioCard();
    card.hidden = false;
  }

  // the user's turn and zoom on top of the playback camera
  let pbUser = new THREE.Quaternion();
  let pbZoom = 1;
  const pbDef = new THREE.Vector3();
  function rememberPlaybackView(): void {
    if (!playback || playback.phase !== "fly" || pbDef.lengthSq() === 0) return;
    const now = camera.position.clone().sub(controls.target);
    pbUser = new THREE.Quaternion().setFromUnitVectors(pbDef.clone().normalize(), now.clone().normalize());
    pbZoom = Math.min(20, Math.max(0.05, now.length() / pbDef.length()));
  }

  function placePlayback(now: number): void {
    const p = playback!;
    const t = TARGETS[p.params.target];
    const tp = t.pos(state.jd);
    const tp3 = toV3(tp);
    if (p.phase === "fly") {
      const a = p.tr.pos(state.jd);
      const a3 = toV3(a, p.rock.position);
      const u = tp3.clone().sub(a3);
      const d = u.length();
      u.normalize();
      const r = t.radiusKm / AU_KM;
      const c = Math.min(Math.max(d * 0.35, r * 2.2), 0.03);
      // offset the camera toward the Sun so we see the lit side of the rock, not its night side
      const toSun = a3.clone().negate().normalize();
      let side = toSun.clone().addScaledVector(u, -toSun.dot(u));
      if (side.lengthSq() < 1e-6) side = new THREE.Vector3(0, 1, 0).addScaledVector(u, -u.y);
      side.normalize();
      // aim a little ahead of the rock: the rock sits just off centre, the target beyond it
      controls.target.copy(a3).addScaledVector(u, Math.min(c, d * 0.5));
      // the default view, turned and zoomed the way the user dragged it
      pbDef.copy(a3).addScaledVector(u, -c).addScaledVector(side, c * 0.25).sub(controls.target);
      camera.position.copy(controls.target).add(pbDef.clone().applyQuaternion(pbUser).multiplyScalar(pbZoom));
      camera.lookAt(controls.target);
      const real = p.diameterM / 2000 / AU_KM;
      p.rock.scale.setScalar(Math.max(real, c * 0.06));
      p.rock.rotation.set(0.3, now / 900, 0.15);
      p.rock.visible = true;
      state.exaggerated = p.rock.scale.x > real * 2 ? `астероид увеличен в ${nf(0).format(p.rock.scale.x / real)} раз, иначе его не видно` : "";
    } else if (p.phase === "done" && p.params.deflect?.saved) {
      // the rock keeps flying past Earth
      toV3(p.tr.pos(state.jd), p.rock.position);
      const d = camera.position.distanceTo(p.rock.position);
      const real = p.diameterM / 2000 / AU_KM;
      p.rock.scale.setScalar(Math.max(real, d * 0.03));
      p.rock.rotation.set(0.3, now / 900, 0.15);
    }
    if (now - pbTextTimer < 150) return;
    pbTextTimer = now;
    const rem = p.tr.jdContact - state.jd;
    const dKm = Math.max(0, distance(p.tr.pos(state.jd), tp) * AU_KM - t.radiusKm);
    $("#sb-title").innerHTML = p.phase === "fly"
      ? `${escapeHtml(p.name)} → ${t.name} · <span class="count">${fmtCountdown(rem)}</span>`
      : p.params.deflect?.saved
        ? `${escapeHtml(p.name)} пролетел мимо: ${t.name} спасена`
        : `${escapeHtml(p.name)}: удар ${t.into.replace("в ", "по ")}`;
    $("#sb-sub").textContent = p.phase === "fly"
      ? `${dKm < 1e6 ? `${nf(0).format(dKm)} км` : `${nf(1).format(dKm / 1e6)} млн км`} до цели · время ускорено, у цели замедляется`
      : fmtUtc(p.tr.jdContact, false) + " UTC";
    const live = document.getElementById("pb-live");
    if (live) live.innerHTML = row("До удара", fmtCountdown(rem)) + row("Расстояние", fmtKm(dKm));
  }

  $("#sb-stop").addEventListener("click", stopPlayback);

  // real impacts list
  const realList = $("#real-list");
  const realItems: { params: ScenarioParams; jd: number; label: string; place: string }[] = [];
  for (const ev of data.realImpacts) {
    const jd = ev.track[ev.track.length - 1][0];
    realItems.push({ jd, label: ev.des, place: REAL_EVENTS[ev.des]?.place ?? "",
      params: { k: -1, target: "earth", real: { key: ev.des, name: ev.des, track: ev.track, fireball: ev.fireball, h: ev.h } } });
  }
  if (data.chelyabinsk) {
    realItems.push({ jd: jdFromDate(new Date(`${data.chelyabinsk.date.replace(" ", "T")}Z`)), label: "Челябинский метеорит", place: REAL_EVENTS.chelyabinsk.place,
      params: { k: -1, target: "earth", real: { key: "chelyabinsk", name: "Челябинский метеорит", fireball: data.chelyabinsk, h: null } } });
  }
  realItems.sort((a, b) => b.jd - a.jd);
  for (const it of realItems) {
    const li = document.createElement("li");
    li.innerHTML = `<div>${escapeHtml(it.label)} · ${escapeHtml(it.place)}</div><div class="rl-sub">${fmtDay(it.jd)}</div>`;
    li.addEventListener("click", () => {
      closeMobilePanel();
      startScenario(it.params);
    });
    realList.appendChild(li);
  }
  if (!realItems.length) realList.innerHTML = '<li class="secondary">Нет данных: запусти npm run data</li>';

  // list of scenario objects in the panel
  const impactByDes = new Map(data.impacts.map((o) => [o.des, o]));
  const impactList = $("#impact-list");
  for (const o of data.impacts.slice(0, 15)) {
    const k = data.info.pdes.indexOf(o.des);
    if (k < 0 || !o.vis.length) continue;
    const top = o.vis[0];
    const li = document.createElement("li");
    li.innerHTML = `<div class="im-main"><div>${escapeHtml(o.name)}</div>
      <div class="im-sub">${o.diameter ? fmtSize(o.diameter) : sizeText(null, cloud.h(k), true)} · ${nf(0).format(o.nImp)} вариант(ов) удара</div></div>
      <div class="im-odds"><b>${dateFromJd(top.jd).getUTCFullYear()}</b>1 из ${nf(0).format(1 / top.ip)}</div>`;
    li.addEventListener("click", () => {
      stopPlayback();
      const sel: Selection = { kind: "asteroid", k };
      select(sel);
      flyTo(sel);
      closeMobilePanel();
    });
    impactList.appendChild(li);
  }
  if (!impactList.children.length) impactList.innerHTML = '<li class="secondary">Нет данных</li>';

  // ---------- help: what you can do here ----------

  const help = $("#help");
  const openHelp = () => (help.hidden = false);
  const closeHelp = () => {
    help.hidden = true;
    localStorage.setItem("helpSeen", "1");
  };
  $("#help-open").addEventListener("click", openHelp);
  $("#help-close").addEventListener("click", closeHelp);
  $("#help-done").addEventListener("click", closeHelp);
  // a tap on the dimmed backdrop closes it too
  $("#help").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeHelp(); });
  help.addEventListener("click", (e) => {
    if (e.target === help) closeHelp();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !help.hidden) closeHelp();
  });
  help.querySelectorAll<HTMLButtonElement>("[data-help]").forEach((b) => {
    b.addEventListener("click", () => {
      closeHelp();
      closeMobilePanel();
      stopPlayback();
      const what = b.dataset.help!;
      if (what === "speed") {
        overviewView();
        setSpeed(1);
      } else if (what === "earth") {
        const sel: Selection = { kind: "planet", id: "earth" };
        select(sel);
        flyTo(sel);
      } else if (what === "apophis") {
        const k = data.info.pdes.indexOf("99942");
        if (k >= 0) {
          select({ kind: "asteroid", k });
          flyTo({ kind: "asteroid", k });
        }
      } else if (what === "approach") {
        const items = [...document.querySelectorAll<HTMLElement>("#approaches li")];
        const ap = [...data.approaches].sort((a, b2) => a.dist - b2.dist)[0];
        const idx = ap ? data.approaches.indexOf(ap) : -1;
        if (idx >= 0) items[idx]?.click();
      } else if (what === "bennu") {
        const k = data.info.pdes.indexOf("101955");
        const imp = impactByDes.get("101955");
        if (k >= 0 && imp?.vis.length) startScenario({ k, target: "earth", vi: imp.vis[0], imp });
      } else if (what === "oort") {
        select(null);
        flyTo({ kind: "sun" }, 260_000);
      } else if (what === "defend") {
        openMission("defend");
      } else if (what === "hubble") {
        const sel: Selection = { kind: "craft", id: "hubble" };
        select(sel);
        flyTo(sel);
      } else if (what === "io") {
        const sel: Selection = { kind: "sat", id: "io" };
        select(sel);
        flyTo(sel);
      }
    });
  });
  function overviewView(): void {
    select(null);
    flyTo({ kind: "sun" }, 4.2);
  }
  // out of the galaxy straight into the Solar System: the same glide goes on toward the Sun
  stage.onReveal = () => {
    const offset = camera.position.clone().sub(controls.target);
    state.follow = { kind: "sun" };
    state.flight = { t0: performance.now(), dur: 3800, fromTarget: controls.target.clone(), dir: offset.clone().normalize(), fromLen: offset.length() * 16, toLen: offset.length() };
  };
  // after the start screen: the guide on request, or on the first visit
  void introDone.then((choice) => {
    if (choice === "help" || !localStorage.getItem("helpSeen")) openHelp();
  });

  // music and sounds
  const soundBtn = $("#btn-sound");
  const speakerOn = '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2 6h3l4-3v10L5 10H2z" fill="currentColor"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.5a6 6 0 0 1 0 9" stroke="currentColor" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>';
  const speakerOff = '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2 6h3l4-3v10L5 10H2z" fill="currentColor"/><path d="m11 6 4 4m0-4-4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
  const syncSound = () => (soundBtn.innerHTML = audio.enabled ? speakerOn : speakerOff);
  syncSound();
  soundBtn.addEventListener("click", () => {
    audio.toggle();
    audio.start();
    syncSound();
  });

  // ---------- missions ----------

  type MissionKind = "defend" | "hubble" | "moon" | "mining" | "debris" | "mars" | "voyager" | "docking" | "hunt" | "comet" | "passport";
  const missionState = { moonManual: false, rock: "bennu", cleanTarget: 27386, cleanMethod: "arms" as CaptureMethod, hubble: "sm1", hubbleDone: new Set<string>(JSON.parse(localStorage.getItem("hubbleMissions") ?? "[]") as string[]), landing: "" as string, defendTarget: 0, probes: 5, years: 10, comp: false };
  const defendTargets = data.impacts.filter((o) => data.info.pdes.includes(o.des) && o.vis.length && (o.mass || o.diameter)).slice(0, 10);
  // start with a mid-size threat (100-400 m): big ones need too many probes for a first try
  missionState.defendTarget = Math.max(0, defendTargets.findIndex((o) => (o.diameter ?? 0) >= 0.1 && (o.diameter ?? 0) <= 0.4));

  function openMission(kind: MissionKind): void {
    stopPlayback();
    stopCleanup();
    select(null);
    card.hidden = false;
    closeMobilePanel();
    if (kind === "defend") renderDefend();
    if (kind === "hubble") renderHubble();
    if (kind === "moon") renderMoon();
    if (kind === "mining") renderMining();
    if (kind === "debris") renderDebris();
    if (kind === "mars") renderMars();
    if (kind === "voyager") renderVoyager();
    if (kind === "docking") renderDocking();
    if (kind === "hunt") renderHunt();
    if (kind === "comet") renderComet();
    if (kind === "passport") { cardBody.innerHTML = passportHtml(); bindPassport(cardBody); }
  }

  let satLayerOn = true;
  let focusOn = localStorage.getItem("focusOn") !== "0";
  const focusChk = $<HTMLInputElement>("#chk-focus");
  focusChk.checked = focusOn;
  focusChk.addEventListener("change", () => {
    focusOn = focusChk.checked;
    localStorage.setItem("focusOn", focusOn ? "1" : "0");
  });
  $<HTMLInputElement>("#chk-sats").addEventListener("change", (e) => {
    satLayerOn = (e.target as HTMLInputElement).checked;
  });

  function renderDebris(): void {
    const n = [0, 0, 0, 0];
    sats?.cloud.sources.forEach((x) => n[x.group]++);
    // the game part: catch a real dead object and bring it down
    const removed = Number(localStorage.getItem("removedTonnes") ?? 0);
    let html = `<div class="kind">Миссия · Космический мусор</div><h2>Убери мусор с орбиты</h2>`;
    html += `<p>Выбери настоящий «мёртвый» объект и способ, которым уборщик его поймает. Он догонит цель по её настоящей орбите, схватит и утащит вниз, в атмосферу, где оба сгорят.</p>`;
    html += `<div class="m-field"><label>Цель</label><div class="chip-row">${derelicts.map((o) => {
      const inf = DERELICT_INFO[o.NORAD_CAT_ID];
      return `<button data-clean-target="${o.NORAD_CAT_ID}" class="${o.NORAD_CAT_ID === missionState.cleanTarget ? "on" : ""}">${escapeHtml(inf.name)}</button>`;
    }).join("")}</div></div>`;
    const ti = DERELICT_INFO[missionState.cleanTarget];
    const to = derelicts.find((o) => o.NORAD_CAT_ID === missionState.cleanTarget)!;
    const altKm = Math.round(Math.cbrt(398600.4418 / ((to.MEAN_MOTION * 2 * Math.PI) / 86400) ** 2) - 6378);
    html += `<p class="small">${escapeHtml(ti.story)}<br><span class="secondary">${nf(1).format(ti.massT)} т · ${escapeHtml(ti.size)} · высота около ${altKm} км</span></p>`;
    html += `<div class="m-field"><label>Чем ловить</label><div class="chip-row">${(Object.keys(METHODS) as CaptureMethod[]).map((k) =>
      `<button data-clean-method="${k}" class="${k === missionState.cleanMethod ? "on" : ""}">${METHODS[k].name}</button>`).join("")}</div></div>`;
    html += `<p class="small">${escapeHtml(METHODS[missionState.cleanMethod].story)}</p>`;
    html += `<div class="actions"><button data-clean="go">Запустить уборщика</button></div>`;
    if (removed > 0) html += `<p class="secondary small">Ты уже убрал с орбиты ${nf(1).format(removed)} т мусора.</p>`;
    html += `<h2 style="margin-top:18px">Что летает вокруг Земли</h2>`;
    html += `<p>Вокруг Земли летают десятки тысяч предметов, которые видят радары: работающие спутники, отработавшие, ступени ракет и обломки. По оценке ESA, обломков крупнее 1 см — больше миллиона. На скорости 7–8 км/с даже такой кусочек пробивает обшивку.</p>`;
    const groups: [string, string, number][] = [
      ["#bfcce6", "Спутники Starlink", n[0]], ["#66bfff", "Другие работающие спутники", n[1]],
      ["#ffd94d", "Космические станции (МКС, Тяньгун)", n[2]], ["#ff6654", "Обломки трёх крупных катастроф", n[3]],
    ];
    html += groups.map(([c, name, cnt], i) => `<label class="comp-row" style="cursor:pointer"><input type="checkbox" data-satg="${i}" ${satGroupOn[i] ? "checked" : ""} /><span class="dot" style="--c:${c}"></span><div><b>${name}</b> · ${nf(0).format(cnt)}</div></label>`).join("");
    if (!sats) html += `<div class="note">Данные о спутниках ещё не загрузились или сегодня недоступны (CelesTrak).</div>`;
    html += `<div class="note danger"><b>Синдром Кесслера.</b> Если обломков станет слишком много, каждое столкновение будет порождать новые, и цепная реакция сделает некоторые орбиты непригодными на десятилетия.</div>`;
    html += `<p class="secondary small">Две катастрофы на карте: в 2007 году Китай сбил ракетой свой метеоспутник «Фэнъюнь-1C»; в 2009 году американский Iridium 33 столкнулся с отработавшим «Космосом-2251». МКС несколько раз в год уклоняется от обломков. Данные: NORAD через CelesTrak.</p>`;
    html += `<div class="actions"><button data-debris="show" class="ghost">Показать вокруг Земли</button><button data-debris="iss" class="ghost">Найти МКС</button></div>`;
    cardBody.innerHTML = html;
  }

  // ---------- hands-on missions: they take the whole screen while they run ----------
  let game: Game | null = null;
  function play(make: (host: GameHost) => Game, back: () => void): void {
    endGame();
    stopCleanup();
    stopPlayback();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.classList.add("in-game");
    game = make({
      renderer, env: (craftEnv ??= studioEnvironment(renderer)), root: document.body,
      rumble: (x) => audio.rumble(x), thud: (x) => audio.impact(x),
      exit: () => { endGame(); back(); },
    });
    fitGame();
  }
  function endGame(): void {
    if (!game) return;
    game.dispose();
    game.scene.traverse((o) => { // give the graphics memory back; shared models simply upload again
      if (o instanceof THREE.DirectionalLight) o.shadow.dispose();
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Line)) return;
      o.geometry.dispose();
      for (const m of [o.material].flat() as THREE.Material[]) {
        if (m instanceof THREE.ShaderMaterial) for (const u of Object.values(m.uniforms)) if (u.value instanceof THREE.Texture) u.value.dispose();
        m.dispose();
      }
    });
    game = null;
    audio.rumble(0);
    document.body.classList.remove("in-game");
    updateScores();
  }
  function fitGame(): void {
    if (!game) return;
    const a = window.innerWidth / window.innerHeight;
    game.camera.aspect = a;
    game.camera.fov = a < 1 ? 62 : 50; // upright phones need a taller view
    game.camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", fitGame);

  function launchMoon(): void {
    const site = SITES.find((x) => x.id === missionState.landing) ?? SITES[0];
    play((host) => new MoonLanding(host, site, missionState.moonManual, (speed) => {
      const best = Number(localStorage.getItem("moonBest") ?? 99);
      if (speed < best) localStorage.setItem("moonBest", String(Math.max(0.1, speed)));
    }, launchMoon), () => openMission("moon"));
  }

  // ---------- the sky over the user's city ----------
  function openSky(): void {
    award(() => earn(["s-sky"]));
    let then = () => tellSky();
    play((host) => new SkyTonight(host, data.stars, issOmm, savedPlace(guessCity), (id) => {
      then = () => { tellSky(); document.querySelector<HTMLElement>(`[data-goto="${id}"]`)?.click(); };
      host.exit();
    }), () => then());
  }
  /** One line about tonight on the button. */
  function tellSky(): void {
    const place = savedPlace(guessCity), now = jdFromDate(new Date()), n = night(place, now);
    const names = n ? sights(place, n).filter((x) => x.mag < 2 && x.when === "вечером").map((x) => SKY_NAMES[x.id]) : [];
    const f = issOmm && n ? passes(issOmm, place, Math.max(now, n.set - 0.02), 5, 1)[0] : undefined;
    $("#sky-line").textContent = `${place.name}. ${names.length ? `Вечером: ${names.join(", ")}` : "Какие планеты видно и где их искать"}${f ? `. МКС ${n && f.from < n.rise ? "в" : `${day(f.from, place)} в`} ${clock(f.from, place)}` : ""}`;
  }
  $("#sky-open").addEventListener("click", openSky);
  $("#sizes-open").addEventListener("click", () => play((host) => new Sizes(host, () => award(() => earn(["s-sizes"]))), () => {}));
  // the tour with a narrator
  $("#tour-open").addEventListener("click", () => {
    stopCleanup();
    stopPlayback();
    $("#btn-now").click();
    closeMobilePanel();
    document.body.classList.add("in-tour");
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.55;
    startGuide(document.body, {
      go: (id) => {
        if (id === "end") { select(null); flyTo({ kind: "sun" }, 4.2); return; }
        const sel: Selection = id === "sun" || id === "moon" ? { kind: id } : { kind: "planet", id };
        select(sel);
        flyTo(sel);
      },
      say: (url) => audio.narrate(url), hush: () => audio.hush(), preload: (url) => audio.preload(url),
      done: (whole) => {
        controls.autoRotate = false;
        document.body.classList.remove("in-tour");
        select(null);
        if (whole) award(() => earn(["s-tour"]));
      },
    });
  });
  // great events of the coming years
  const seen = () => award(() => earn(["s-events"]));
  $("#eclipse-open").addEventListener("click", () => play((host) => new Eclipse(host, savedPlace(guessCity), seen), () => {}));
  $("#apophis-open").addEventListener("click", () => play((host) => new Apophis(host, savedPlace(guessCity), seen), () => {}));
  tellSky();

  /** Buttons with data-launch start these. */
  const launchers: Record<string, () => void> = {
    mars: () => play((host) => new MarsLanding(host, (r) => {
      const best = localStorage.getItem("marsBest");
      if (best === null || r.missKm < Number(best)) localStorage.setItem("marsBest", r.missKm.toFixed(2));
    }, launchers.mars), () => openMission("mars")),
    ...Object.fromEntries(STARS.map((_, i) => [`hunt${i}`, () => hunt(i)])),
    comet: () => play((host) => new CometLanding(host, (touches, lit) => {
      const best = JSON.parse(localStorage.getItem("cometBest") ?? "null") as { touches: number; lit: boolean } | null;
      if (!best || Number(lit) > Number(best.lit) || (lit === best.lit && touches < best.touches)) localStorage.setItem("cometBest", JSON.stringify({ touches, lit }));
    }, launchers.comet), () => openMission("comet")),
    docking: () => play((host) => dock(host, false), () => openMission("docking")),
    dockingManual: () => play((host) => dock(host, true), () => openMission("docking")),
    voyager: () => play((host) => new VoyagerTour(host, (n) => {
      if (n > Number(localStorage.getItem("tourPlanets") ?? 0)) localStorage.setItem("tourPlanets", String(n));
    }, launchers.voyager), () => openMission("voyager")),
  };

  function launchSample(): void {
    const rock = ROCKS.find((x) => x.id === missionState.rock) ?? ROCKS[0];
    play((host) => new AsteroidSample(host, rock, (g) => {
      if (g > Number(localStorage.getItem("sampleGrams") ?? 0)) localStorage.setItem("sampleGrams", String(g));
    }, launchSample), () => openMission("mining"));
  }

  function launchHubble(): void {
    const id = missionState.hubble;
    play((host) => new HubbleRepair(host, id, () => {
      missionState.hubbleDone.add(id);
      localStorage.setItem("hubbleMissions", JSON.stringify([...missionState.hubbleDone]));
      localStorage.setItem("hubbleFixed", String(missionState.hubbleDone.size));
    }, launchHubble), () => openMission("hubble"));
  }

  // ---------- the clean-up mission ----------
  let cleanup: CleanupMission | null = null;
  let cleanupFrame: CleanupFrame | null = null;
  let cleanupCardAt = 0;
  let cleanupFinished = false;

  function launchCleanup(): void {
    stopCleanup();
    stopPlayback();
    select(null);
    const omm = derelicts.find((o) => o.NORAD_CAT_ID === missionState.cleanTarget)!;
    state.playing = false;
    state.follow = null;
    state.flight = null;
    state.jd = jdFromDate(new Date());
    cleanup = new CleanupMission(omm, missionState.cleanMethod, state.jd,
      (jd) => toV3(earthPos(jd)), (v, out) => toV3(v, out), softGlow, (craftEnv ??= studioEnvironment(renderer)));
    scene.add(cleanup.group);
    state.jd = cleanup.jd;
    cleanupFinished = false;
    cleanupPhase = "";
    const f = cleanup.step(0);
    // beside and a little behind, on the sunlit side, with the horizon in the background
    const sunZ = f.look.clone().negate().applyQuaternion(f.frame.clone().invert()).z;
    missionCam.start(Math.sign(sunZ || 1) * 1.15, 0.28);
    controls.enabled = false;
    cleanupFrame = f;
    updateTimeUi();
    renderCleanupCard(f);
  }

  /** Close the mission: back to the present and to a view of the Earth. */
  function leaveCleanup(): void {
    stopCleanup();
    card.hidden = true;
    state.jd = jdFromDate(new Date());
    setSpeed(1 / 86400);
    flyTo({ kind: "planet", id: "earth" });
  }

  function stopCleanup(): void {
    if (!cleanup) return;
    cleanup.dispose();
    cleanup = null;
    cleanupFrame = null;
    missionCam.stop();
    controls.enabled = true;
  }

  // The card is built once per phase; in between only its numbers change. Rebuilding it on a timer
  // swapped the buttons under the finger, and phones then never delivered the tap.
  let cleanupPhase = "";
  function renderCleanupCard(f: CleanupFrame): void {
    if (!cleanup) return;
    if (f.phase !== cleanupPhase) {
      cleanupPhase = f.phase;
      const inf = cleanup.info;
      const steps: [CleanupFrame["phase"], string][] = [["approach", "Сближение"], ["capture", "Захват"], ["deorbit", "Торможение"], ["reentry", "Вход"]];
      const now = steps.findIndex(([id]) => id === f.phase);
      let html = `<div class="kind">Миссия · Убери мусор</div><h2>${escapeHtml(inf.name)}</h2><div class="sub">${METHODS[cleanup.method].name}</div>`;
      html += `<ol class="steps">${steps.map(([, name], i) => `<li class="${now < 0 || i < now ? "done" : i === now ? "now" : ""}">${name}</li>`).join("")}</ol>`;
      if (f.phase === "done") {
        if (cleanup.works) {
          html += `<div class="m-result ok">Убрано с орбиты: <b>${nf(1).format(inf.massT)} т</b>. Этот объект больше никогда ни во что не врежется.</div>`;
          html += `<p class="small">В жизни такая миссия занимает месяцы: запуск, неделями сближение, осмотр с нескольких метров, захват и торможение. Первая настоящая уборка — ClearSpace-1 — готовится к концу 2020-х.</p>`;
        } else {
          html += `<div class="m-result bad">Магнит не сработал: у старого мусора нет стыковочной пластины. Поэтому новые спутники уже начинают делать с такими пластинами — чтобы потом их было легко убрать.</div>`;
        }
        html += `<div class="actions"><button data-mission="debris">Ещё одну цель</button><button data-clean="close" class="ghost">Закрыть</button></div>`;
      } else {
        html += `<p id="cl-text"></p><div class="tiles">${tile("Высота", "—", "cl-alt")}${tile("До цели", "—", "cl-sep")}${tile("Время", "—", "cl-rate")}</div>`;
        html += `<div class="actions"><button data-clean="close" class="ghost">Прервать</button></div>`;
      }
      cardBody.innerHTML = html;
      card.hidden = false;
    }
    const put = (id: string, v: string) => { const el = document.getElementById(id); if (el && el.textContent !== v) el.textContent = v; };
    put("cl-text", f.text);
    put("cl-alt", `${Math.round(f.altKm)} км`);
    put("cl-sep", f.phase !== "approach" ? "рядом" : f.sepM >= 1000 ? `${nf(1).format(f.sepM / 1000)} км` : `${Math.round(f.sepM)} м`);
    put("cl-rate", f.rate < 1.5 ? "как в жизни" : `×${Math.round(f.rate)}`);
  }

  function defendPrediction(): Deflection & { o: ImpactObject } {
    const o = defendTargets[missionState.defendTarget];
    const mass = o.mass ?? asteroidMassKg((o.diameter ?? 0.1) * 1000);
    return { o, ...deflect(mass, missionState.probes, missionState.years, o.vInf ?? 10) };
  }

  function renderDefend(): void {
    if (!defendTargets.length) {
      cardBody.innerHTML = `<div class="kind">Миссия · Защити Землю</div><p>Нет данных о целях: запусти npm run data.</p>`;
      return;
    }
    let html = `<div class="kind">Миссия · Защити Землю</div><h2>Отведи астероид от Земли</h2>`;
    html += `<p>В 2022 году зонд NASA DART врезался в астероид Диморф и изменил его орбиту — первая проверка защиты Земли. Теперь твоя очередь: выбери угрозу, сколько таких зондов отправить и за сколько лет до удара.</p>`;
    html += `<div class="m-field"><label>Астероид</label><select id="def-target">${defendTargets.map((o, i) =>
      `<option value="${i}" ${i === missionState.defendTarget ? "selected" : ""}>${escapeHtml(o.name)} · ${o.diameter ? fmtSize(o.diameter) : "?"} · ${dateFromJd(o.vis[0].jd).getUTCFullYear()}</option>`).join("")}</select></div>`;
    html += `<div class="m-field"><label>Зондов <b id="def-probes-v">${missionState.probes}</b></label><input id="def-probes" type="range" min="1" max="100" step="1" value="${missionState.probes}" /></div>`;
    html += `<div class="m-field"><label>За сколько лет до удара <b id="def-years-v">${missionState.years}</b></label><input id="def-years" type="range" min="1" max="50" step="1" value="${missionState.years}" /></div>`;
    html += `<div id="def-result" class="m-result"></div>`;
    html += `<div class="actions"><button data-def="go">Запустить миссию</button></div>`;
    cardBody.innerHTML = html;
    updateDefend();
  }

  function updateDefend(): void {
    const r = defendPrediction();
    const el = document.getElementById("def-result");
    if (!el) return;
    el.className = `m-result ${r.saved ? "ok" : "bad"}`;
    el.innerHTML = `Толчок: <b>${nf(r.dvMs * 1000 < 1 ? 3 : 2).format(r.dvMs * 1000)} мм/с</b> · сдвиг к дате удара: <b>${fmtKm(r.missKm)}</b><br>`
      + `Нужно больше ${fmtKm(r.captureKm)} (радиус Земли с учётом её притяжения).<br>`
      + (r.saved ? "Прогноз: промахнётся." : "Прогноз: всё равно попадёт.");
  }

  function launchDefend(): void {
    const r = defendPrediction();
    const k = data.info.pdes.indexOf(r.o.des);
    startScenario({ k, target: "earth", vi: r.o.vis[0], imp: r.o, deflect: { ...r, probes: missionState.probes, years: missionState.years } });
  }

  function renderHubble(): void {
    const m = HUBBLE_MISSIONS.find((x) => x.id === missionState.hubble)!;
    let html = `<div class="kind">Миссия · Ремонт Хаббла</div><h2>${escapeHtml(m.name)}</h2>`;
    html += `<div class="chip-row">${HUBBLE_MISSIONS.map((x, i) => `<button data-hm="${x.id}" class="${x.id === m.id ? "on" : ""}">${i === 2 ? "3A" : i === 3 ? "3B" : i < 2 ? i + 1 : 4}</button>`).join("")}</div>`;
    html += `<div class="secondary small">${escapeHtml(m.flight)} · ${escapeHtml(m.dates)}</div><p>${escapeHtml(m.story)}</p>`;
    const fixed = missionState.hubbleDone.has(m.id);
    if (fixed) html += `<div class="m-result ok">Этот ремонт ты уже сделал. Всего починок: ${missionState.hubbleDone.size} из 5.</div>`;
    html += `<div class="actions"><button data-hubble="go">${fixed ? "Повторить ремонт" : "Выйти в космос"}</button></div>`;
    html += `<ul class="jobs">${m.tasks.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>`;
    html += `<div class="actions"><button data-hubble="model" class="ghost">Рассмотреть в 3D</button><button data-hubble="fly" class="ghost">Где он сейчас</button></div>`;
    cardBody.innerHTML = html;
  }

  function renderMoon(): void {
    const sel = MOON_LANDINGS.find((l) => l.id === missionState.landing);
    const site = SITES.find((x) => x.id === missionState.landing);
    let html = `<div class="kind">Миссия · Высадка на Луну</div><h2>${sel ? escapeHtml(sel.name) : "Посади корабль на Луну"}</h2>`;
    if (sel) {
      html += `<div class="secondary small">${escapeHtml(sel.who)} · ${escapeHtml(sel.date)}${sel.crew ? ` · ${escapeHtml(sel.crew)}` : ""}</div><p>${escapeHtml(sel.text)}</p>`;
      if (sel.farSide) html += `<div class="note">Это обратная сторона Луны — с Земли её никогда не видно, связь шла через спутник-ретранслятор.</div>`;
    } else {
      html += `<p>Последние 150 метров спуска — на тебе. Лунное притяжение в шесть раз слабее земного, воздуха нет, топлива на полторы минуты. Выбери место.</p>`;
    }
    html += `<div class="chip-row">${SITES.map((x) => `<button data-landing="${x.id}" class="${x.id === missionState.landing ? "on" : ""}">${escapeHtml(x.name.split(" · ")[0].replace("Аполлон-", "Аполлон "))}</button>`).join("")}</div>`;
    if (!sel || site) {
      html += `<div class="chip-row"><button data-moon-mode="0" class="${missionState.moonManual ? "" : "on"}">С компьютером</button><button data-moon-mode="1" class="${missionState.moonManual ? "on" : ""}">Как Армстронг</button></div>`;
      html += `<p class="secondary small">${missionState.moonManual ? "Джойстик наклоняет корабль: он разгоняется в сторону наклона, и тормозить нужно самому." : "Джойстик задаёт, куда лететь, а компьютер сам держит корабль ровно."}</p>`;
      html += `<div class="actions"><button data-moon-go="1">Начать посадку</button></div>`;
    }
    html += `<h3 class="sec">Где уже садились</h3>`;
    html += MOON_LANDINGS.map((l) => `<div class="land-row ${l.id === missionState.landing ? "on" : ""}" data-landing="${l.id}"><div class="lr-main">${escapeHtml(l.name)}<div class="lr-sub">${escapeHtml(l.who)} · ${escapeHtml(l.date)}</div></div></div>`).join("");
    html += `<p class="secondary small">Люди ходили по Луне только в 1969–1972 годах — 12 человек на «Аполлонах». Программа NASA Artemis готовит возвращение людей к южному полюсу Луны.</p>`;
    cardBody.innerHTML = html;
  }

  function renderMars(): void {
    let html = `<div class="kind">Миссия · Посадка на Марс</div><h2>Семь минут ужаса</h2>`;
    html += `<p>Капсула с марсоходом влетает в атмосферу Марса на скорости 19 тысяч км/ч. Через семь минут она должна стоять на месте. В игре это около трёх минут, и всё нужно сделать вовремя.</p>`;
    html += [
      ["Вход", "Наклоняй раскалённую капсулу и веди её к цели."],
      ["Парашют", "Раскрой его, когда скорость станет зелёной. Раньше порвётся, позже не хватит высоты."],
      ["Щит и двигатели", "Сбрось тепловой щит, отцепись от парашюта и найди место без камней."],
      ["Небесный кран", "Опусти марсоход на тросах и отрежь их, как только колёса коснутся грунта."],
    ].map(([a, b], i) => `<div class="comp-row"><span class="step-n">${i + 1}</span><div><b>${a}</b><div class="secondary small">${b}</div></div></div>`).join("");
    html += `<div class="actions"><button data-launch="mars">Начать посадку</button></div>`;
    html += `<p class="secondary small">Так сели Curiosity в 2012 году и Perseverance в 2021-м. Парашюта на Марсе мало: воздух там в сто раз реже земного. А двигатели слишком близко к грунту подняли бы камни, поэтому марсоход опускают на тросах.</p>`;
    cardBody.innerHTML = html;
  }

  const found = (): string[] => JSON.parse(localStorage.getItem("huntFound") ?? "[]");
  const hunt = (i: number) => play((host) => new PlanetHunt(host, i, (id) => {
    localStorage.setItem("huntFound", JSON.stringify([...new Set([...found(), id])]));
  }, hunt), () => openMission("hunt"));
  function renderHunt(): void {
    let html = `<div class="kind">Миссия · Охота за чужими планетами</div><h2>Поймай тень планеты</h2>`;
    html += `<p>Планеты у других звёзд почти никогда не видно. Но если планета проходит перед своей звездой, та на пару часов чуть тускнеет. Так нашли тысячи миров.</p>`;
    html += STARS.map((t, i) => {
      const done = found().includes(t.id);
      return `<div class="comp-row"><span class="step-n">${done ? "✓" : i + 1}</span><div><b>${done ? t.name : `Звезда ${i + 1}`}</b><div class="secondary small">${done ? `${t.size}` : t.star}</div></div><button data-launch="hunt${i}"${i === Math.max(0, STARS.findIndex((x) => !found().includes(x.id))) ? "" : ' class="ghost"'}>Смотреть</button></div>`;
    }).join("");
    html += `<p class="secondary small">Звёзды и планеты настоящие. Чем дальше по списку, тем слабее сигнал.</p>`;
    cardBody.innerHTML = html;
  }

  function renderComet(): void {
    cardBody.innerHTML = `<div class="kind">Миссия · Посадка на комету</div><h2>Зацепись за комету</h2>
      <p>Комета Чурюмова — Герасименко похожа на резиновую уточку длиной четыре километра. Притяжения на ней почти нет: подпрыгнешь — и улетишь в космос.</p>
      <div class="comp-row"><span class="step-n">1</span><div><b>Сбрось зонд с «Розетты»</b><div class="secondary small">Падать долго, комета вращается: целься туда, где место посадки окажется потом.</div></div></div>
      <div class="comp-row"><span class="step-n">2</span><div><b>Подправь путь газом</b><div class="secondary small">Нужны ровный грунт и солнечный свет.</div></div></div>
      <div class="comp-row"><span class="step-n">3</span><div><b>Выстрели гарпуном у самого грунта</b><div class="secondary small">Опоздаешь — зонд отскочит, как мячик.</div></div></div>
      <div class="actions"><button data-launch="comet">Начать спуск</button></div>
      <p class="secondary small">Так в 2014 году садился «Филы», первый аппарат на поверхности кометы. Общая форма кометы как на снимках, мелкие детали и скалы придуманы, время ускорено.</p>`;
  }

  const dock = (host: GameHost, manual: boolean) => new Docking(host, manual, (speed) => {
    if (speed < Number(localStorage.getItem("dockBest") ?? 9)) localStorage.setItem("dockBest", String(Math.max(0.01, speed)));
  }, manual ? launchers.dockingManual : launchers.docking);
  function renderDocking(): void {
    let html = `<div class="kind">Миссия · Стыковка с МКС</div><h2>Причалить на орбите</h2>`;
    html += `<p>Ты в корабле, до станции 90 метров. В невесомости ничего не тормозит само: толкнул корабль, и он летит, пока не толкнёшь обратно.</p>`;
    html += [
      ["Выровняйся", "Джойстиком сдвинь корабль так, чтобы он оказался напротив стыковочного узла."],
      ["Подойди на 20 метров и остановись", "Станция должна дать разрешение."],
      ["Коснись мягко", "Скорость около 0,2 м/с и точно в центр. Кнопка «Камера» включает прицел."],
    ].map(([a, b], i) => `<div class="comp-row"><span class="step-n">${i + 1}</span><div><b>${a}</b><div class="secondary small">${b}</div></div></div>`).join("");
    html += `<div class="actions"><button data-launch="docking">Стыковаться</button><button data-launch="dockingManual" class="ghost">Без помощника</button></div>`;
    html += `<p class="secondary small">Помощник сам гасит снос вбок, когда отпускаешь джойстик. Без него всё нужно гасить самому.</p>`;
    cardBody.innerHTML = html;
  }

  function renderVoyager(): void {
    let html = `<div class="kind">Миссия · Полёт «Вояджера»</div><h2>К четырём гигантам</h2>`;
    html += `<p>1977 год. Планеты выстроились так, как бывает раз в 175 лет. Если пролететь мимо Юпитера на верном расстоянии, его притяжение согнёт путь и бросит зонд к Сатурну, оттуда к Урану и к Нептуну.</p>`;
    html += [
      ["Наведи", "Джойстиком двигай прицел, пока линия полёта не станет зелёной."],
      ["Лети", "Планета разгонит зонд сама, без топлива."],
      ["Сними", "У каждой планеты сделай снимок и узнай, что нашёл настоящий «Вояджер»."],
    ].map(([a, b], i) => `<div class="comp-row"><span class="step-n">${i + 1}</span><div><b>${a}</b><div class="secondary small">${b}</div></div></div>`).join("");
    html += `<div class="actions"><button data-launch="voyager">К старту</button><button data-goto-probe="voyager2" class="ghost">Где он сейчас</button></div>`;
    html += `<p class="secondary small">Положения планет настоящие, на даты полёта. «Вояджер-2» прошёл этот маршрут за 12 лет и до сих пор остаётся единственным аппаратом, побывавшим у Урана и Нептуна.</p>`;
    cardBody.innerHTML = html;
  }

  function flyToLanding(l: Landing): void {
    missionState.landing = l.id;
    renderMoon();
    const m = landingMarks.get(l.id)!;
    const dir = m.local.clone().applyQuaternion(moonMesh.quaternion);
    state.follow = { kind: "moon" };
    flyTo({ kind: "moon" }, MOON_RADIUS * 3.2, dir);
  }

  function renderMining(): void {
    const counts: Record<string, number> = { C: 0, S: 0, X: 0, V: 0 };
    (data.info.spec ?? []).forEach((sp) => { const g = compGroup(sp); if (g) counts[g]++; });
    const rock = ROCKS.find((x) => x.id === missionState.rock) ?? ROCKS[0];
    let html = `<div class="kind">Миссия · Грунт с астероида</div><h2>Привези образец домой</h2>`;
    html += `<p>Притяжения на астероиде почти нет, сесть нельзя: коснись его рукой на секунды, пусти газ и улетай с камешками.</p>`;
    html += `<div class="chip-row">${ROCKS.map((x) => `<button data-rock="${x.id}" class="${x.id === rock.id ? "on" : ""}">${x.name}</button>`).join("")}</div>`;
    html += `<p class="secondary small">${rock.about} ${rock.real}</p><div class="actions"><button data-rock-go="1">Лететь за грунтом</button></div>`;
    html += `<h3 class="sec">Из чего сделаны астероиды</h3>`;
    html += `<p>Состав узнают по цвету отражённого света — спектру. У ${nf(0).format(Object.values(counts).reduce((a, b) => a + b, 0))} околоземных астероидов он измерен:</p>`;
    html += (Object.keys(COMPOSITION) as (keyof typeof COMPOSITION)[]).map((g) => {
      const c = COMPOSITION[g];
      const col = `rgb(${c.color.map((x) => Math.round(x * 255)).join(",")})`;
      return `<div class="comp-row"><span class="dot" style="--c:${col}"></span><div><b>${c.name}</b> · ${counts[g]} шт.<div class="secondary small">${c.text}</div></div></div>`;
    }).join("");
    html += `<div class="actions"><button data-mining="toggle">${missionState.comp ? "Вернуть обычные цвета" : "Раскрасить астероиды по составу"}</button></div>`;
    html += `<h3 class="sec">Кто уже летал за грунтом</h3>`;
    html += SAMPLE_MISSIONS.map((m) => `<div class="land-row" ${m.pdes ? `data-sample="${m.pdes}"` : ""}><div class="lr-main">${escapeHtml(m.name)} → ${escapeHtml(m.target)}<div class="lr-sub">${escapeHtml(m.text)}</div></div></div>`).join("");
    html += `<p class="secondary small">Добывать что-то на астероидах пока никто не умеет: это задача будущего. Самое ценное рядом с Землёй — вода для топлива и металлы.</p>`;
    cardBody.innerHTML = html;
  }

  // the on-screen legend follows the colour mode
  const compLegend = `<div class="lg-title">Цвет точки — состав астероида</div>${(Object.keys(COMPOSITION) as (keyof typeof COMPOSITION)[]).map((g) =>
    `<div class="lg-row"><span class="dot" style="--c:rgb(${COMPOSITION[g].color.map((x) => Math.round(x * 255)).join(",")})"></span>${COMPOSITION[g].name}</div>`).join("")}
    <div class="lg-row"><span class="dot" style="--c:#383838"></span>Состав не измерен</div>
    <div class="lg-row"><span class="dot star"></span>Звёзды · мелкие белые, не двигаются</div>`;
  function syncLegendMode(): void {
    $("#legend-body").innerHTML = missionState.comp ? compLegend : "";
    $("#legend").hidden = !missionState.comp;
    $("#legend-open").hidden = missionState.comp;
  }

  document.querySelectorAll<HTMLButtonElement>("#panel [data-mission]").forEach((b) => b.addEventListener("click", () => openMission(b.dataset.mission as MissionKind)));

  cardBody.addEventListener("input", (ev) => {
    const el = ev.target as HTMLInputElement;
    if (el.id === "def-probes") { missionState.probes = Number(el.value); $("#def-probes-v").textContent = el.value; updateDefend(); }
    if (el.id === "def-years") { missionState.years = Number(el.value); $("#def-years-v").textContent = el.value; updateDefend(); }
  });
  cardBody.addEventListener("change", (ev) => {
    const el = ev.target as HTMLSelectElement;
    if (el.id === "def-target") { missionState.defendTarget = Number(el.value); updateDefend(); }
  });
  cardBody.addEventListener("click", (ev) => {
    const tgt = ev.target as HTMLElement;
    const pick = (sel: string) => tgt.closest(sel) as HTMLElement | null;
    if (pick("[data-def]")) launchDefend();
    const mission = pick("[data-mission]");
    if (mission) openMission(mission.dataset.mission as MissionKind);
    const hm = pick("[data-hm]");
    if (hm) { missionState.hubble = hm.dataset.hm!; renderHubble(); }
    const hb = pick("[data-hubble]");
    if (hb?.dataset.hubble === "go") launchHubble();
    if (hb?.dataset.hubble === "model") {
      $("#mo-title").textContent = "Хаббл (Hubble)";
      $("#model-overlay").hidden = false;
      void overlayViewer.show($("#mo-stage"), "hubble", true);
    }
    if (hb?.dataset.hubble === "fly") {
      const sel: Selection = { kind: "craft", id: "hubble" };
      select(sel);
      flyTo(sel);
    }
    const mm = pick("[data-moon-mode]");
    if (mm) { missionState.moonManual = mm.dataset.moonMode === "1"; renderMoon(); }
    if (pick("[data-moon-go]")) launchMoon();
    const probe = pick("[data-goto-probe]");
    if (probe) {
      const sel: Selection = { kind: "probe", id: probe.dataset.gotoProbe! };
      select(sel);
      flyTo(sel);
    }
    const go = pick("[data-launch]");
    if (go) launchers[go.dataset.launch!]();
    const rk = pick("[data-rock]");
    if (rk) { missionState.rock = rk.dataset.rock!; renderMining(); }
    if (pick("[data-rock-go]")) launchSample();
    const land = pick("[data-landing]");
    if (land) flyToLanding(MOON_LANDINGS.find((l) => l.id === land.dataset.landing)!);
    const satg = pick("[data-satg]") as HTMLInputElement | null;
    if (satg) {
      satGroupOn[Number(satg.dataset.satg)] = satg.checked;
      updateSatFilter();
    }
    const ct = pick("[data-clean-target]");
    if (ct) { missionState.cleanTarget = Number(ct.dataset.cleanTarget); renderDebris(); }
    const cm = pick("[data-clean-method]");
    if (cm) { missionState.cleanMethod = cm.dataset.cleanMethod as CaptureMethod; renderDebris(); }
    const cl = pick("[data-clean]");
    if (cl?.dataset.clean === "go") launchCleanup();
    if (cl?.dataset.clean === "close") leaveCleanup();
    const deb = pick("[data-debris]");
    if (deb?.dataset.debris === "show") {
      state.jd = jdFromDate(new Date()); // satellites are known only near today
      state.follow = { kind: "planet", id: "earth" };
      flyTo({ kind: "planet", id: "earth" }, 0.0007);
    }
    if (deb?.dataset.debris === "iss" && sats) {
      const k = sats.cloud.sources.findIndex((x) => x.omm.OBJECT_NAME.startsWith("ISS"));
      if (k >= 0) {
        state.jd = jdFromDate(new Date());
        const sel: Selection = { kind: "orb", k };
        select(sel);
        flyTo(sel);
      }
    }
    const mining = pick("[data-mining]");
    if (mining) {
      missionState.comp = !missionState.comp;
      cloud.material.uniforms.uCompMode.value = missionState.comp ? 1 : 0;
      syncLegendMode();
      renderMining();
    }
    const sample = pick("[data-sample]");
    if (sample) {
      const k = data.info.pdes.indexOf(sample.dataset.sample!);
      if (k >= 0) {
        select({ kind: "asteroid", k });
        flyTo({ kind: "asteroid", k });
      }
    }
  });

  // ---------- label decluttering ----------

  const hiddenLabels = new Set<CSS2DObject>();
  let declutterTimer = 0;
  function labelPriority(sel: Selection): number {
    switch (sel.kind) {
      case "sun": return 95;
      case "planet": return 90;
      case "moon": return 80;
      case "probe": return 60;
      case "craft": case "mcraft": case "orb": return 50;
      case "sat": return 45;
      default: return 30;
    }
  }
  function declutterLabels(): void {
    for (const l of hiddenLabels) l.visible = true;
    hiddenLabels.clear();
    const w = window.innerWidth, h = window.innerHeight;
    const items: { l: CSS2DObject; pr: number }[] = [];
    if (selGroup.visible && selLabel.visible && selLabel.element.textContent) items.push({ l: selLabel, pr: 100 });
    for (const b of bodies) if (b.group.visible && b.label.visible) items.push({ l: b.label, pr: labelPriority(b.sel) });
    for (const r of regionLabels) if (r.l.visible) items.push({ l: r.l, pr: 70 });
    for (const m of landingMarks.values()) if (m.label.visible) items.push({ l: m.label, pr: 35 });
    items.sort((a, b) => b.pr - a.pr);
    const placed: [number, number, number, number][] = [];
    const v = new THREE.Vector3();
    for (const it of items) {
      it.l.getWorldPosition(v).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) continue;
      const sx = ((v.x + 1) / 2) * w, sy = ((1 - v.y) / 2) * h;
      const tw = (it.l.element.textContent?.length ?? 4) * 7 + 8;
      const rect: [number, number, number, number] = [sx + 6, sy - 9, sx + 10 + tw, sy + 9];
      const hit = placed.some((r) => rect[0] < r[2] && rect[2] > r[0] && rect[1] < r[3] && rect[3] > r[1]);
      if (hit) hiddenLabels.add(it.l);
      else placed.push(rect);
    }
  }

  // ---------- frame loop ----------

  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const sunDir = new THREE.Vector3();
  let last = performance.now();
  let hudTimer = 0;

  let warm = 0;
  function frame(now: number): void {
    // under the start screen draw a few frames, so every shader is ready, then wait for the reveal
    if (!stage.revealed && warm++ >= 3) {
      stage.ready = true;
      last = now;
      requestAnimationFrame(frame);
      return;
    }
    const wall = (now - last) / 1000;
    const dt = Math.min(0.25, wall);
    last = now;
    if (game) { // a mission has the screen; the Solar System waits
      game.step(Math.min(dt, 0.05), now);
      renderer.render(game.scene, game.camera);
      requestAnimationFrame(frame);
      return;
    }
    if (playback) stepPlayback(dt, now);
    if (cleanup) {
      cleanupFrame = cleanup.step(dt);
      state.jd = cleanup.jd;
      if (now - cleanupCardAt > 120 || (cleanupFrame.phase === "done" && !cleanupFinished)) {
        cleanupCardAt = now;
        if (cleanupFrame.phase === "done" && !cleanupFinished) {
          cleanupFinished = true;
          if (cleanup.works) {
            localStorage.setItem("removedTonnes", String(Number(localStorage.getItem("removedTonnes") ?? 0) + cleanup.info.massT));
          }
        }
        renderCleanupCard(cleanupFrame);
      }
    }
    if (state.playing && (!playback || playback.phase === "done")) {
      // at real-life speed keep up with the wall clock even over slow frames and a sleeping tab
      state.jd += state.rate * (state.rate < 2 / 86400 ? wall : dt) * (state.reverse ? -1 : 1);
      if (state.jd < JD_MIN || state.jd > JD_MAX) {
        state.jd = Math.min(JD_MAX, Math.max(JD_MIN, state.jd));
        state.playing = false;
        updateTimeUi();
      }
    }
    const jd = state.jd;
    cloud.setTime(jd);
    far.outer?.setTime(jd);
    far.belt?.setTime(jd);
    if (sats) {
      const e0 = earthPos(jd);
      toV3(e0, sats.cloud.points.position);
      sats.cloud.setTime(jd);
      const nearEarth = camera.position.distanceTo(sats.cloud.points.position) < 0.02;
      const nearToday = Math.abs(jd - sats.cloud.refJd) < 30;
      sats.cloud.points.visible = satLayerOn && nearEarth && nearToday;
    }
    // dense clouds and dust fade with distance, so belts stay belts instead of a white blur
    {
      const cd = camera.position.length();
      const fade = (k: number, lo: number, hi = 1) => Math.min(hi, Math.max(lo, k / cd));
      // focus: close to the followed object, the background dots step back
      let focus = 0;
      if (focusOn && state.follow) {
        const vd = viewDistance(state.follow);
        focus = Math.min(1, Math.max(0, (6 * vd - camera.position.distanceTo(controls.target)) / (4 * vd)));
      }
      if (focusOn && cleanup) focus = 1;
      const keep = 1 - 0.92 * focus;
      cloud.material.uniforms.uAlpha.value = fade(2.5, 0.05) * keep;
      cloud.material.uniforms.uSizeScale.value = Number($<HTMLInputElement>("#rng-size").value) * fade(6, 0.55);
      if (far.belt) {
        far.belt.material.uniforms.uAlpha.value = fade(far.beltFull ? 0.6 : 1.6, 0.015, 0.9) * keep;
        far.belt.material.uniforms.uSizeScale.value = (far.beltFull ? 0.45 : 0.6) * fade(5, 0.5);
      }
      if (far.outer) far.outer.material.uniforms.uAlpha.value = fade(12, 0.4) * keep;
      (beltDust.material as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.22 * fade(3, 0.12) * keep;
      (kuiperDust.material as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.18 * fade(80, 0.25) * keep;
      // satellites too, when the focus is a spacecraft or the clean-up (not Earth itself)
      const craftFocus = cleanup || (state.follow && ["orb", "craft", "mcraft"].includes(state.follow.kind));
      if (sats && craftFocus && focus > 0.5) sats.cloud.points.visible = false;
    }
    const yearsFromJ2000 = (jd - 2_451_545) / 365.25;
    beltDust.rotation.y = (yearsFromJ2000 / 4.6) * Math.PI * 2;
    {
      const camFromSun = camera.position.length();
      for (const r of regionLabels) r.l.visible = camFromSun > r.min && camFromSun < r.max;
    }
    kuiperDust.rotation.y = (yearsFromJ2000 / 280) * Math.PI * 2;

    // bodies
    const e = earthPos(jd);
    for (const b of bodies) {
      const p = positionOf(b.sel, jd);
      b.group.visible = p !== null;
      if (!p) continue;
      toV3(p, b.group.position);
      if (b.sel.kind === "planet") {
        sunDir.copy(b.group.position).negate().normalize();
        planetVisuals.get(b.sel.id)!.update(jd, sunDir, now / 1000);
      }
    }
    // Moon: near side faces Earth, pole roughly to ecliptic north
    {
      const toEarth = toV3(e, tmpV).sub(moonGroup.position).normalize();
      const up = new THREE.Vector3(0, 1, 0);
      const z = new THREE.Vector3().crossVectors(toEarth, up).normalize();
      const y = new THREE.Vector3().crossVectors(z, toEarth);
      moonMesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(toEarth, y, z));
    }
    toV3(e, moonOrbit.position);
    for (const so of satOrbits) so.group.position.copy(planetBody.get(so.parent)!.group.position);
    // moons are tidally locked: the same side faces the planet
    for (const b of bodies) {
      if (b.sel.kind !== "sat" || !b.group.visible) continue;
      const surf = b.group.getObjectByName("surface")!;
      const toP = tmpV.copy(planetBody.get(b.parent!)!.group.position).sub(b.group.position).normalize();
      const zz = new THREE.Vector3().crossVectors(toP, new THREE.Vector3(0, 1, 0)).normalize();
      surf.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(toP, new THREE.Vector3().crossVectors(zz, toP), zz));
    }
    if (selOrbit && selOrbitFollowsEarth) toV3(e, selOrbit.position);
    if (selOrbit && selOrbitAnchor) toV3(selOrbitAnchor(jd), selOrbit.position);

    // camera flight / follow
    if (state.follow) {
      const p = positionOf(state.follow, jd);
      if (p) {
        const target = toV3(p, tmpV2);
        if (state.flight) {
          const f = state.flight;
          const t = Math.min(1, (now - f.t0) / f.dur);
          const ease = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
          controls.target.lerpVectors(f.fromTarget, target, ease);
          const len = Math.exp(Math.log(f.fromLen) + (Math.log(f.toLen) - Math.log(f.fromLen)) * ease);
          camera.position.copy(controls.target).addScaledVector(f.dir, len);
          if (t >= 1) {
            state.flight = null;
            if (state.camMode === "fixed") state.follow = null;
          }
        } else {
          const delta = tmpV.copy(target).sub(controls.target);
          controls.target.add(delta);
          camera.position.add(delta);
        }
      }
    }
    if (cleanup && cleanupFrame && !state.follow) {
      controls.target.copy(cleanupFrame.look);
      missionCam.place(cleanupFrame.look, cleanupFrame.frame, cleanupFrame.dist);
    }
    updateTrail(jd, state.playing ? state.rate : 0);
    $("#accuracy-note").hidden = jd > JD_GOOD_FROM && jd < JD_GOOD_TO;
    showTimeOffset(jd);
    if (!missionCam.active) controls.update();
    rememberPlaybackView();
    updateViewShift();
    sky.position.copy(camera.position);

    const w = window.innerWidth;
    const h = window.innerHeight;
    state.exaggerated = "";
    let modelShown = false;

    for (const b of bodies) {
      if (!b.group.visible) continue;
      // markers make far bodies findable; hide them once the real sphere is big enough to see
      const rPx = screenRadius(b.radius, b.group.position);
      let show = b.radius === 0 || rPx < 5;
      b.label.visible = true;
      const parentBody = b.parent ? planetBody.get(b.parent) : undefined;
      if (parentBody && screenRadius(parentBody.radius, parentBody.group.position) < 4) {
        tmpV.copy(b.group.position).project(camera);
        tmpV2.copy(parentBody.group.position).project(camera);
        const px = Math.hypot(((tmpV.x - tmpV2.x) * w) / 2, ((tmpV.y - tmpV2.y) * h) / 2);
        if (px < 14) {
          show = false;
          b.label.visible = false;
        }
      }
      b.marker.visible = show;
      if (b === bodies[0]) {
        // from afar the Sun is a glare; close up its own corona takes over
        const glare = 1 - THREE.MathUtils.smoothstep(rPx, 3, 14);
        b.marker.visible = glare > 0.01;
        b.marker.material.opacity = glare;
      }
    }

    // spacecraft 3D models: shown when the camera is close, enlarged so they can be seen
    for (const b of bodies) {
      const mid = modelIdOf(b.sel);
      if (!mid || !b.group.visible) continue;
      const d = camera.position.distanceTo(b.group.position);
      // only the spacecraft the camera follows gets its (enlarged) model, so it never hides a planet
      const near = d < 0.004 && sameSel(state.follow, b.sel);
      // crewed stations also show a small model whenever the camera is near Earth (< 30,000 km),
      // enlarged at most to 400 km so it never covers the planet
      const station = !near && (mid === "iss" || mid === "tiangong") && d < 2e-4;
      const key = `${mid}@${JSON.stringify(b.sel)}`;
      const mdl = near || station ? craftModel(key, b.group, mid) : (craftModels.get(key) ?? null);
      if (mdl && mdl !== "loading") {
        mdl.holder.visible = near || station;
        const toSun = SUNWARD[mid];
        if (toSun) mdl.holder.quaternion.setFromUnitVectors(tmpV2.set(...toSun).normalize(), tmpV.copy(b.group.position).negate().normalize());
        if (station) {
          const realSize = (REAL_SIZE_M[mid] ?? 20) / (AU_KM * 1000);
          const shown = Math.min(Math.max(realSize, d * 0.03), 400 / AU_KM);
          mdl.holder.scale.setScalar(shown / mdl.size);
          b.marker.visible = false;
        }
        if (near) {
          const realSize = (REAL_SIZE_M[mid] ?? 20) / (AU_KM * 1000);
          // never bigger than 8% of the distance to the nearest planet or the Moon:
          // an enlarged Hubble must not dwarf the Earth it circles
          const cap = 0.08 * nearestWorldDist(b.group.position);
          const shown = Math.min(enlargedSize(realSize, d, 0.45, 0.0004, 0.004), Math.max(realSize, cap));
          mdl.holder.visible = shown > 0;
          mdl.holder.scale.setScalar(Math.max(shown, 1e-12) / mdl.size);
          if (shown > realSize * 2 && sameSel(state.follow, b.sel)) {
            state.exaggerated = `модель увеличена в ${nf(0).format(shown / realSize)} раз, иначе её не видно`;
          }
          // a model only a few pixels big (often on the dark night side) keeps its marker and label
          const px = (shown / d) * (h / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
          if (shown > 0 && px > 24) {
            b.marker.visible = false;
            b.label.visible = false;
            modelShown = true;
          }
        }
      }
    }

    // selected asteroid as a 3D rock
    const sel = state.selection;
    if (rock && sel?.kind === "asteroid") {
      const p = positionOf(sel, jd)!;
      toV3(p, rock.position);
      const d = camera.position.distanceTo(rock.position);
      // the enlarged rock only when the camera follows this asteroid, so it never covers Earth
      const real = asteroidRadiusAu(sel.k);
      const shown = enlargedSize(real, d, 0.12, 0.0006, 0.006);
      rock.visible = shown > 0 && sameSel(state.follow, sel);
      rock.scale.setScalar(Math.max(shown, 1e-12));
      // spin with a typical 6 h period; fall back to wall-clock time when time runs fast
      const spinT = state.rate > 0.01 ? now / 1000 / 86400 * 4000 : jd;
      rock.rotation.set(0.4, (spinT * Math.PI * 2) / 0.25, 0.2);
      if (rock.visible && shown > real * 1.5) state.exaggerated = `астероид увеличен в ${nf(0).format(shown / real)} раз, форма условная`;
    }

    if (playback) placePlayback(now);
    {
      const nearMoon = camera.position.distanceTo(moonGroup.position) < MOON_RADIUS * 25;
      for (const [id, m] of landingMarks) {
        m.mark.visible = nearMoon;
        m.label.visible = nearMoon;
        (m.mark.material as THREE.SpriteMaterial).color.set(id === missionState.landing ? 0xffffff : 0xf5a524);
      }
    }

    // selection bracket
    const sp = sel ? positionOf(sel, jd) : null;
    selGroup.visible = sp !== null;
    if (sel && sp) {
      toV3(sp, selGroup.position);
      selLabel.element.textContent = nameOf(sel);
      const b = bodies.find((x) => sameSel(x.sel, sel));
      const rPx = b ? screenRadius(b.radius, b.group.position) : 0;
      selBracket.visible = rPx < 40 && !(rock?.visible) && !modelShown;
      selLabel.visible = selBracket.visible;
    }

    const now_ = dateFromJd(jd);
    $("#utc-time").textContent = `${pad(now_.getUTCHours())}:${pad(now_.getUTCMinutes())}:${pad(now_.getUTCSeconds())}`;
    if (now - hudTimer > 200) {
      hudTimer = now;
      $("#utc-date").textContent = window.innerWidth < 700 || flatPhone.matches
        ? dateFromJd(jd).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).replace(" г.", "")
        : `${dateFromJd(jd).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })} · UTC`;
      $("#local").textContent = `У тебя ${dateFromJd(jd).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
      updateHud();
      if (sel && now - cardTimer > 250) {
        cardTimer = now;
        const live = document.getElementById("live");
        if (live) live.innerHTML = liveRows(sel, false);
        const tileEarth = document.getElementById("tile-earth");
        if (tileEarth) tileEarth.textContent = shortDistance(sel);
      }
    }

    sun.update(jd, camera, now / 1000);
    updateDetailedMaps(camera, renderer.domElement.clientHeight);
    renderer.render(scene, camera);
    // labels must not pile up: keep the most important one where they overlap
    if (now - declutterTimer > 120) {
      declutterTimer = now;
      declutterLabels();
    }
    for (const l of hiddenLabels) l.visible = false;
    labels.render(scene, camera);
    requestAnimationFrame(frame);
  }

  // development only (stripped from the site build): jump to any object from the console
  if (import.meta.env.DEV) {
    Object.assign(window, {
      __go: (what: Selection | string) => {
        const sel = typeof what === "string" ? bodies.find((b) => b.name === what)!.sel : what;
        select(sel);
        flyTo(sel);
      },
      __view: { camera, controls, state, game: () => game },
    });
  }
  openTab(compactLayout.matches ? null : (sessionStorage.getItem(TAB_KEY) ?? "places") || null);
  // the graphics card builds the shaders in the background; do not wait for it forever
  await Promise.race([renderer.compileAsync(scene, camera).catch(() => undefined), new Promise((go) => { window.setTimeout(go, 5000); })]);
  $("#loading").remove();
  requestAnimationFrame(frame);
}

// "make it an app": on a phone or tablet in a browser tab, once, say how to put it on the home
// screen, where it opens full screen and does not get lost among the tabs
let installPrompt: (Event & { prompt: () => Promise<void> }) | null = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e as Event & { prompt: () => Promise<void> };
});
function offerInstall(): void {
  const standalone = window.matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (standalone || !touch || localStorage.getItem("installTipClosed")) return;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  $("#install-how").textContent = ios
    ? "В Safari нажми «Поделиться» (квадрат со стрелкой) → «На экран „Домой“». Откроется на весь экран, как приложение."
    : installPrompt ? "Откроется на весь экран и будет на главном экране, как приложение."
    : "В меню браузера (⋮) выбери «Добавить на главный экран» или «Установить приложение».";
  $("#install-go").hidden = !installPrompt || ios;
  $("#install-tip").hidden = false;
}
$("#install-go").addEventListener("click", () => {
  void installPrompt?.prompt();
  $("#install-tip").hidden = true;
});
$("#install-close").addEventListener("click", () => {
  localStorage.setItem("installTipClosed", "1");
  $("#install-tip").hidden = true;
});

// installable app with offline textures and models (production builds only)
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
}

// the catalogue downloads while the start screen shows; the app is built once the show comes to rest
const dataSoon = new Promise<void>((go) => { window.setTimeout(go, 900); }).then(loadData);
dataSoon.catch(() => undefined); // main() tries again and reports
const stage = { ready: false, revealed: false, onReveal: () => {} };
const audio = new SpaceAudio();
// sound may start only inside a tap on phones: the intro calls back from its buttons and the skip tap
const introDone: Promise<IntroChoice> = showIntro(document.body, {
  onGesture: () => audio.start(),
  narrate: (url) => audio.narrate(url),
  preload: (url) => audio.preload(url),
  bang: () => audio.bang(),
  ready: () => stage.ready,
  reveal: () => {
    stage.revealed = true;
    stage.onReveal();
  },
});
void introDone.then(() => window.setTimeout(offerInstall, 4000));
// and if the intro was left some other way, the first tap anywhere starts it
document.addEventListener("pointerdown", () => audio.start(), { once: true, capture: true });

main().catch((err: unknown) => {
  stage.ready = true; // let the start screen go, the message is underneath
  $("#loading").classList.add("error");
  $("#loading-text").textContent = `Не удалось загрузить данные: ${err instanceof Error ? err.message : String(err)}. Запусти "npm run data".`;
  console.error(err);
});
