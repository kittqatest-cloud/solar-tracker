// Hand-built 3D models for spacecraft without a NASA model, after their published designs.
// Sizes are in metres and follow the real proportions; details are simplified.
import * as THREE from "three";

// ---------- materials ----------

function cellTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#0b1a3a";
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const grad = g.createLinearGradient(x * 32, y * 32, x * 32 + 32, y * 32 + 32);
      grad.addColorStop(0, "#1f3f86");
      grad.addColorStop(1, "#13285a");
      g.fillStyle = grad;
      g.fillRect(x * 32 + 2, y * 32 + 2, 28, 28);
    }
  }
  g.strokeStyle = "#8a93a6";
  g.lineWidth = 3;
  g.strokeRect(1, 1, 254, 254);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

let mats: Record<string, THREE.Material> | null = null;
function M(name: "gold" | "silver" | "white" | "dark" | "solar" | "grey" | "black" | "copper"): THREE.Material {
  if (!mats) {
    const solar = cellTexture();
    mats = {
      gold: new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.85, roughness: 0.35 }),
      silver: new THREE.MeshStandardMaterial({ color: 0xc9cdd4, metalness: 0.9, roughness: 0.25 }),
      white: new THREE.MeshStandardMaterial({ color: 0xe9eaec, metalness: 0.05, roughness: 0.6 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.3, roughness: 0.6 }),
      solar: new THREE.MeshStandardMaterial({ map: solar, metalness: 0.4, roughness: 0.3, side: THREE.DoubleSide }),
      grey: new THREE.MeshStandardMaterial({ color: 0x8c919b, metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide }),
      black: new THREE.MeshStandardMaterial({ color: 0x111215, metalness: 0.2, roughness: 0.8, side: THREE.DoubleSide }),
      copper: new THREE.MeshStandardMaterial({ color: 0xb87333, metalness: 0.8, roughness: 0.4 }),
    };
  }
  return mats[name];
}

// ---------- parts ----------

const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  return o;
};
const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z);
const cyl = (r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, sides = 24) => mesh(new THREE.CylinderGeometry(r, r, h, sides), m, x, y, z);
const rod = (len: number, r: number, m: THREE.Material) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), m);

/** Parabolic dish facing +y, with a feed horn. */
function dish(d: number, m: THREE.Material = M("white")): THREE.Group {
  const g = new THREE.Group();
  const pts: THREE.Vector2[] = [];
  for (let k = 0; k <= 12; k++) {
    const r = (k / 12) * (d / 2);
    pts.push(new THREE.Vector2(r, (r * r) / (d * 1.2)));
  }
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), m);
  (bowl.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  g.add(bowl);
  const feed = rod(d * 0.4, d * 0.02, M("grey"));
  feed.position.y = d * 0.2;
  g.add(feed);
  return g;
}

/** Solar wing along +x: n panels of w×h with a short yoke, cells facing +z. */
function wing(n: number, w: number, h: number, gap = 0.1): THREE.Group {
  const g = new THREE.Group();
  const yoke = rod(0.8, 0.04, M("silver"));
  yoke.rotation.z = Math.PI / 2;
  yoke.position.x = 0.4;
  g.add(yoke);
  for (let k = 0; k < n; k++) {
    const p = box(w, h, 0.04, M("solar"), 0.8 + w / 2 + k * (w + gap), 0, 0);
    const tex = (p.material as THREE.MeshStandardMaterial).map!;
    tex.repeat.set(w / 1.2, h / 1.2);
    g.add(p);
  }
  return g;
}

/** Round solar array (Lucy's UltraFlex), facing +z. */
function roundArray(d: number): THREE.Group {
  const g = new THREE.Group();
  const disk = new THREE.Mesh(new THREE.CircleGeometry(d / 2, 10), M("solar"));
  g.add(disk);
  const back = new THREE.Mesh(new THREE.CircleGeometry(d / 2, 10), M("grey"));
  back.rotation.y = Math.PI;
  back.position.z = -0.03;
  g.add(back);
  return g;
}

const mirrorX = (o: THREE.Object3D) => {
  const c = o.clone();
  c.scale.x *= -1;
  return c;
};

// ---------- spacecraft ----------

type Builder = () => THREE.Group;

const BUILDERS: Record<string, Builder> = {
  // NASA New Horizons: a flat triangular gold body (~2.1 m), the 2.1 m dish on top, the RTG power
  // source on a short strut at one corner, LORRI's tube and the small instrument boxes
  newhorizons: () => {
    const g = new THREE.Group();
    const tri = new THREE.Shape();
    tri.moveTo(-1.05, -0.75); tri.lineTo(1.05, -0.75); tri.lineTo(0, 1.05); tri.closePath();
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.7, bevelEnabled: false }), M("gold"));
    body.rotation.x = -Math.PI / 2;
    body.position.y = -0.35;
    g.add(body);
    g.add(dish(2.1).translateY(0.75));
    // RTG: a finned cylinder on a strut
    const rtg = new THREE.Group();
    rtg.add(cyl(0.21, 1.1, M("dark")));
    for (let k = 0; k < 8; k++) {
      const fin = box(0.02, 1.05, 0.22, M("dark"));
      fin.rotation.y = (k * Math.PI) / 4;
      fin.translateZ(0.24);
      rtg.add(fin);
    }
    rtg.rotation.z = Math.PI / 2;
    rtg.position.set(1.65, 0, -0.65);
    g.add(rtg);
    const strut = rod(0.7, 0.03, M("grey"));
    strut.rotation.z = Math.PI / 2;
    strut.position.set(1.0, 0, -0.65);
    g.add(strut);
    g.add(cyl(0.11, 0.6, M("black"), -0.4, 0.1, 0.55)); // LORRI telescope
    g.add(box(0.35, 0.3, 0.3, M("silver"), 0.35, 0.05, 0.6));
    g.add(box(0.3, 0.25, 0.25, M("white"), -0.75, 0.05, -0.2));
    return g;
  },
  // NASA Voyager 1 and 2: the 3.7 m dish over a ten-sided bus, the 13 m magnetometer boom, the
  // science boom with its scan platform, and three RTGs on their own boom
  voyager: () => {
    const g = new THREE.Group();
    g.add(cyl(0.95, 0.47, M("silver"), 0, 0, 0, 10));
    g.add(dish(3.7).translateY(0.45));
    const mag = rod(13, 0.02, M("grey"));
    mag.rotation.z = Math.PI / 2;
    mag.position.set(-7.4, -0.1, 0.4);
    g.add(mag);
    const sci = rod(2.5, 0.05, M("grey"));
    sci.rotation.z = Math.PI / 2;
    sci.position.set(-2.1, 0, -0.5);
    g.add(sci);
    g.add(box(0.5, 0.45, 0.45, M("white"), -3.3, 0.1, -0.5)); // scan platform: cameras
    g.add(cyl(0.12, 0.35, M("black"), -3.3, 0.45, -0.5));
    const rtgBoom = rod(2.3, 0.04, M("grey"));
    rtgBoom.rotation.z = Math.PI / 2;
    rtgBoom.position.set(2.1, -0.1, 0.3);
    g.add(rtgBoom);
    for (let k = 0; k < 3; k++) {
      const r = cyl(0.2, 0.55, M("dark"));
      r.rotation.z = Math.PI / 2;
      r.position.set(1.6 + k * 0.6, -0.1, 0.3);
      g.add(r);
    }
    return g;
  },
  // ESA Gaia: 10 m sunshield skirt with solar cells underneath, hexagonal body and payload tent
  gaia: () => {
    const g = new THREE.Group();
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(5.1, 5.1, 0.05, 12), M("grey"));
    g.add(shield);
    const cells = new THREE.Mesh(new THREE.RingGeometry(1.5, 5.05, 12, 1), M("solar"));
    cells.rotation.x = Math.PI / 2;
    cells.position.y = -0.03;
    g.add(cells);
    g.add(cyl(1.6, 1.2, M("gold"), 0, 0.65, 0, 6));
    const tent = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.6, 1.8, 12), M("black"));
    tent.position.y = 2.15;
    g.add(tent);
    const ant = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.3, 16), M("white"));
    ant.position.y = -0.25;
    ant.rotation.x = Math.PI;
    g.add(ant);
    return g;
  },
  // ESA Euclid: 1.2 m telescope in a tall tube, a flat sunshield covered with cells, hexagonal service module
  euclid: () => {
    const g = new THREE.Group();
    g.add(cyl(1.55, 1.0, M("gold"), 0, 0.5, 0, 6));
    g.add(box(2.4, 3.0, 2.2, M("black"), 0, 2.5, 0));
    g.add(cyl(0.7, 0.3, M("dark"), 0, 4.1, 0.2));
    const shield = box(3.4, 4.4, 0.08, M("solar"), 0, 2.2, -1.35);
    (shield.material as THREE.MeshStandardMaterial).map!.repeat.set(3, 4);
    g.add(shield);
    g.add(dish(0.7).translateX(1.4).translateY(0.2));
    return g;
  },
  // ESA Mars Express: gold box, two wings, 1.6 m dish, MARSIS radar dipoles (20 m tip to tip)
  mex: () => {
    const g = new THREE.Group();
    g.add(box(1.5, 1.4, 1.8, M("gold")));
    const w = wing(2, 2.4, 1.6);
    w.position.x = 0.75;
    g.add(w, mirrorX(w));
    const d = dish(1.6);
    d.rotation.x = -Math.PI / 2;
    d.position.z = 0.9;
    g.add(d);
    const dip = rod(20, 0.015, M("silver"));
    dip.rotation.z = Math.PI / 2;
    dip.position.set(0, -0.7, -0.5);
    g.add(dip);
    return g;
  },
  // ESA/Roscosmos ExoMars TGO: large gold box, 17.5 m solar span, 2.2 m dish
  tgo: () => {
    const g = new THREE.Group();
    g.add(box(3.2, 2.0, 2.0, M("gold")));
    const w = wing(3, 2.2, 1.9);
    w.position.x = 1.6;
    g.add(w, mirrorX(w));
    const d = dish(2.2);
    d.rotation.x = -Math.PI / 2;
    d.position.z = 1.05;
    g.add(d);
    return g;
  },
  // UAE Hope: hexagonal body, three panels to one side, 1.85 m dish
  hope: () => {
    const g = new THREE.Group();
    g.add(cyl(1.2, 2.9, M("gold"), 0, 0, 0, 6));
    for (const a of [0, 2.1, 4.2]) {
      const p = box(2.0, 1.2, 0.04, M("solar"));
      p.position.set(Math.cos(a) * 2.2, -1.2, Math.sin(a) * 2.2);
      p.lookAt(0, -1.2, 0);
      g.add(p);
    }
    const d = dish(1.85);
    d.position.y = 1.5;
    g.add(d);
    return g;
  },
  // ISRO Chandrayaan-2 orbiter: gold cuboid, one solar wing, dish
  chandrayaan2: () => {
    const g = new THREE.Group();
    g.add(box(2.2, 2.0, 2.2, M("gold")));
    const w = wing(2, 2.2, 1.6);
    w.position.x = 1.1;
    g.add(w);
    const d = dish(1.0);
    d.rotation.z = Math.PI / 2;
    d.position.x = -1.2;
    g.add(d);
    return g;
  },
  // KARI Danuri (KPLO): box with two wings and a dish
  danuri: () => {
    const g = new THREE.Group();
    g.add(box(1.6, 2.0, 1.6, M("gold")));
    const w = wing(1, 2.0, 1.4);
    w.position.x = 0.8;
    g.add(w, mirrorX(w));
    const d = dish(1.0);
    d.position.y = 1.1;
    g.add(d);
    return g;
  },
  // ESA/JAXA BepiColombo MPO: box with a long single solar wing angled away from the Sun and a big radiator
  bepi: () => {
    const g = new THREE.Group();
    g.add(box(2.4, 2.2, 1.7, M("silver")));
    g.add(box(2.4, 3.8, 0.05, M("white"), 0, 0.8, -0.9));
    const w = wing(3, 2.5, 1.7);
    w.position.x = 1.2;
    w.rotation.x = 0.6;
    g.add(w);
    const d = dish(1.0);
    d.rotation.x = -Math.PI / 2;
    d.position.z = 0.9;
    g.add(d);
    return g;
  },
  // ESA JUICE: 85 m² cross of solar arrays (two wings of five), 2.5 m dish, 10.6 m magnetometer boom
  juice: () => {
    const g = new THREE.Group();
    g.add(box(2.4, 4.1, 2.4, M("gold")));
    const w = wing(5, 2.5, 3.2, 0.12);
    w.position.x = 1.2;
    g.add(w, mirrorX(w));
    const d = dish(2.5);
    d.position.y = 2.1;
    g.add(d);
    const boom = rod(10.6, 0.05, M("white"));
    boom.position.set(0, -1.4, 5.3);
    boom.rotation.x = Math.PI / 2;
    g.add(boom);
    return g;
  },
  // NASA Europa Clipper: 30.5 m of solar arrays, 3 m dish, radiation vault, 8.5 m magnetometer boom
  clipper: () => {
    const g = new THREE.Group();
    g.add(cyl(0.9, 3.0, M("silver"), 0, 0, 0, 16));
    g.add(box(1.6, 1.0, 1.6, M("gold"), 0, 1.0, 0));
    const w = wing(5, 2.0, 4.1, 0.1);
    w.position.x = 1.0;
    g.add(w, mirrorX(w));
    const d = dish(3.0);
    d.position.y = 2.0;
    g.add(d);
    const boom = rod(8.5, 0.04, M("white"));
    boom.position.set(0, -1.5, 4.25);
    boom.rotation.x = Math.PI / 2;
    g.add(boom);
    return g;
  },
  // NASA Lucy: two round 7.3 m solar arrays, a 2 m dish
  lucy: () => {
    const g = new THREE.Group();
    g.add(box(2.0, 2.6, 2.0, M("gold")));
    const a = roundArray(7.3);
    a.position.set(5.0, 0, 0);
    g.add(a, mirrorX(a));
    for (const s of [1, -1]) {
      const arm = rod(1.4, 0.06, M("silver"));
      arm.rotation.z = Math.PI / 2;
      arm.position.x = s * 1.6;
      g.add(arm);
    }
    const d = dish(2.0);
    d.position.y = 1.5;
    g.add(d);
    return g;
  },
  // NASA Psyche: box with two X-shaped five-panel arrays
  psyche: () => {
    const g = new THREE.Group();
    g.add(box(2.4, 2.8, 2.4, M("gold")));
    const w = wing(5, 2.0, 2.5, 0.1);
    w.position.x = 1.2;
    g.add(w, mirrorX(w));
    const d = dish(2.0);
    d.position.y = 1.6;
    g.add(d);
    return g;
  },
  // ESA Hera: compact box, two wings, 1.13 m dish
  hera: () => {
    const g = new THREE.Group();
    g.add(box(1.6, 1.7, 1.6, M("gold")));
    const w = wing(2, 2.0, 1.5);
    w.position.x = 0.8;
    g.add(w, mirrorX(w));
    const d = dish(1.13);
    d.position.y = 0.95;
    g.add(d);
    return g;
  },
  // China's Tiangong station: Tianhe core with Wentian and Mengtian modules in a T, big solar wings
  tiangong: () => {
    const g = new THREE.Group();
    const core = cyl(2.1, 16.6, M("white"));
    core.rotation.z = Math.PI / 2;
    g.add(core);
    for (const s of [1, -1]) {
      const mod = cyl(2.1, 17.9, M("white"));
      mod.position.set(9.5, 0, s * 9);
      mod.rotation.x = Math.PI / 2;
      g.add(mod);
      const w = wing(3, 9, 4.2, 0.2);
      w.position.set(9.5, 0, s * 17);
      w.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2;
      g.add(w);
    }
    return g;
  },
  // ESA/NASA Solar Orbiter: titanium heat shield in front, two wings, long instrument boom
  solo: () => {
    const g = new THREE.Group();
    g.add(box(2.5, 2.5, 3.0, M("silver")));
    g.add(box(3.1, 2.4, 0.15, M("black"), 0, 0, 1.6));
    const w = wing(3, 2.1, 1.2);
    w.position.x = 1.25;
    g.add(w, mirrorX(w));
    const boom = rod(4.4, 0.05, M("white"));
    boom.rotation.x = Math.PI / 2;
    boom.position.set(0, 1.0, -3.7);
    g.add(boom);
    const d = dish(1.1);
    d.rotation.z = Math.PI / 2;
    d.position.x = -1.3;
    g.add(d);
    return g;
  },
};

export const PROCEDURAL_IDS = Object.keys(BUILDERS);

export function buildProcedural(id: string): THREE.Group | null {
  const b = BUILDERS[id];
  return b ? b() : null;
}
