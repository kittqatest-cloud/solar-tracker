// Parts for the hand-built spacecraft (src/procModels.ts): materials, dishes, solar wings, booms,
// nozzles, instruments. Everything is in metres; textures repeat once per metre.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mulberry32 } from "./noise";

// ---------- textures ----------

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Crumpled insulation foil: flat facets, each tilted its own way, at two scales. */
function crinkleNormals(): THREE.CanvasTexture {
  const N = 512;
  const rnd = mulberry32(77);
  const layer = (cells: number, tilt: number) => {
    const px = new Float32Array(cells * cells * 4);
    for (let i = 0; i < cells * cells; i++) px.set([rnd(), rnd(), (rnd() - 0.5) * tilt, (rnd() - 0.5) * tilt], i * 4);
    return (x: number, y: number): [number, number] => {
      const gx = x * cells, gy = y * cells, cx = Math.floor(gx), cy = Math.floor(gy);
      let best = 9, bi = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const i = (((cy + dy + cells) % cells) * cells + ((cx + dx + cells) % cells)) * 4;
        const d = (cx + dx + px[i] - gx) ** 2 + (cy + dy + px[i + 1] - gy) ** 2;
        if (d < best) { best = d; bi = i; }
      }
      return [px[bi + 2], px[bi + 3]];
    };
  };
  const big = layer(6, 0.5), small = layer(21, 0.26);
  return canvas(N, N, (g) => {
    const img = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const a = big(x / N, y / N), b = small(x / N, y / N);
      const nx = a[0] + b[0], ny = a[1] + b[1], l = Math.hypot(nx, ny, 1);
      img.data.set([(nx / l) * 127 + 128, (ny / l) * 127 + 128, (1 / l) * 127 + 128, 255], (y * N + x) * 4);
    }
    g.putImageData(img, 0, 0);
  }, false);
}

/** Triple-junction cells, 6 x 12 to a metre, with clipped corners, grid fingers and a bus bar. */
const cellMap = () => canvas(1024, 1024, (g) => {
  g.fillStyle = "#23262d";
  g.fillRect(0, 0, 1024, 1024);
  const nx = 6, ny = 12, w = 1024 / nx, h = 1024 / ny, rnd = mulberry32(5);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = i * w + 3, y = j * h + 3, cw = w - 6, ch = h - 6, k = 16, v = rnd() * 10;
    g.fillStyle = `rgb(${12 + v},${20 + v},${58 + v * 2})`;
    g.beginPath();
    g.moveTo(x + k, y);
    g.lineTo(x + cw, y);
    g.lineTo(x + cw, y + ch);
    g.lineTo(x + k, y + ch);
    g.lineTo(x, y + ch - k);
    g.lineTo(x, y + k);
    g.closePath();
    g.fill();
    g.fillStyle = "rgba(150,165,205,0.16)";
    for (let f = 1; f < 11; f++) g.fillRect(x + (f * cw) / 11, y, 1, ch);
    g.fillStyle = "rgba(205,212,228,0.55)";
    g.fillRect(x + k, y + 2, cw - k - 2, 2.5);
  }
});

const radiatorMap = () => canvas(512, 512, (g) => {
  g.fillStyle = "#eef0f2";
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = "#c3c8cf";
  g.lineWidth = 2;
  for (let k = 0; k <= 8; k++) {
    g.strokeRect(k * 64, 0, 64, 512);
    g.strokeRect(0, k * 64, 512, 64);
  }
});

// ---------- materials ----------

export type MatName = "gold" | "amber" | "silver" | "black" | "white" | "grey" | "metal" | "radiator" | "solar" | "carbon" | "glass" | "copper";
let mats: Record<MatName, THREE.MeshStandardMaterial> | null = null;
export function M(name: MatName): THREE.MeshStandardMaterial {
  if (!mats) {
    const n = crinkleNormals();
    const foil = (color: number, roughness: number, s = 1) =>
      new THREE.MeshStandardMaterial({ color, metalness: 1, roughness, normalMap: n, normalScale: new THREE.Vector2(s, s), side: THREE.DoubleSide });
    const std = (color: number, metalness: number, roughness: number) =>
      new THREE.MeshStandardMaterial({ color, metalness, roughness, side: THREE.DoubleSide });
    mats = {
      gold: foil(0xffc65a, 0.3),
      amber: foil(0xd98a3a, 0.33),
      silver: foil(0xe6eaf0, 0.28, 0.9),
      black: foil(0x4a4d55, 0.42, 0.8),
      white: std(0xeceef0, 0, 0.55),
      grey: std(0x9ba1aa, 0.6, 0.45),
      metal: std(0xc9ced6, 1, 0.28),
      radiator: new THREE.MeshStandardMaterial({ map: radiatorMap(), metalness: 0.25, roughness: 0.25 }),
      solar: new THREE.MeshStandardMaterial({ map: cellMap(), metalness: 0.55, roughness: 0.22 }),
      carbon: std(0x2a2d33, 0.35, 0.5),
      glass: std(0x07090d, 0.9, 0.08),
      copper: std(0xc77a3c, 1, 0.35),
    };
  }
  return mats[name];
}

// ---------- parts ----------

type P3 = [number, number, number];

export const at = <T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0): T => {
  o.position.set(x, y, z);
  return o;
};
export const group = (...o: THREE.Object3D[]) => new THREE.Group().add(...o);
export const mirrorX = (o: THREE.Object3D) => {
  const c = o.clone();
  c.scale.x *= -1;
  c.position.x *= -1;
  return c;
};

/** A slightly rounded box whose texture runs in metres on every face. */
export function box(w: number, h: number, d: number, m: THREE.Material, r = 0.03): THREE.Mesh {
  const geo = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 3, h / 3, d / 3));
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const size: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (const g of geo.groups) {
    const [u, v] = size[g.materialIndex ?? 0];
    for (let i = g.start; i < g.start + g.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  }
  geo.clearGroups();
  return new THREE.Mesh(geo, m);
}

export function tube(r1: number, r2: number, h: number, m: THREE.Material, sides = 32, open = false): THREE.Mesh {
  let geo: THREE.BufferGeometry = new THREE.CylinderGeometry(r1, r2, h, sides, 1, open);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(2 * Math.PI * r2)), uv.getY(i) * Math.max(h, 0.3));
  geo.clearGroups();
  if (sides < 13) { // flat faces for hexagonal and twelve-sided bodies
    geo = geo.toNonIndexed();
    geo.computeVertexNormals();
  }
  return new THREE.Mesh(geo, m);
}
export const cyl = (r: number, h: number, m: THREE.Material, sides = 32) => tube(r, r, h, m, sides);

/** A thin rod between two points. */
export function bar(a: P3, b: P3, r = 0.025, m: THREE.Material = M("metal")): THREE.Mesh {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A);
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), m);
  o.position.copy(A).addScaledVector(d, 0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return o;
}

/** Long thin antennas: drawn, but not counted when a viewer frames the model. */
export function antenna(a: P3, b: P3, r = 0.03, m: THREE.Material = M("white")): THREE.Mesh {
  const o = bar(a, b, r, m);
  o.userData.thin = true;
  return o;
}

/** Three-sided lattice boom. */
export function truss(a: P3, b: P3, w = 0.16): THREE.Group {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), len = d.length();
  const g = new THREE.Group();
  const p = (k: number, y: number): P3 => [Math.cos((k * 2 * Math.PI) / 3) * w, y, Math.sin((k * 2 * Math.PI) / 3) * w];
  const n = Math.max(2, Math.round(len / (w * 3)));
  for (let k = 0; k < 3; k++) {
    g.add(bar(p(k, 0), p(k, len), w * 0.09));
    for (let i = 0; i < n; i++) g.add(bar(p(k, (i * len) / n), p((k + 1) % 3, ((i + 1) * len) / n), w * 0.05));
  }
  g.position.copy(A);
  g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return g;
}

/** High-gain antenna facing +y: reflector with a rim and back ribs, tripod, subreflector, gimbal. */
export function dish(d: number, face: THREE.Material = M("white"), back: THREE.Material = M("grey")): THREE.Group {
  const R = d / 2, f = d * 0.42;
  const y = (r: number) => (r * r) / (4 * f);
  const prof = (off: number) => Array.from({ length: 25 }, (_, k) => new THREE.Vector2((k / 24) * R, y((k / 24) * R) + off));
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.LatheGeometry(prof(0), 64), face));
  g.add(new THREE.Mesh(new THREE.LatheGeometry(prof(-d * 0.012), 64), back));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, d * 0.008, 8, 64), M("metal"));
  rim.rotation.x = Math.PI / 2;
  g.add(at(rim, 0, y(R), 0));
  const top = f * 0.86;
  for (let k = 0; k < 3; k++) {
    const a = (k * 2 * Math.PI) / 3 + 0.4, r = R * 0.72;
    g.add(bar([Math.cos(a) * r, y(r), Math.sin(a) * r], [Math.cos(a) * d * 0.05, top, Math.sin(a) * d * 0.05], d * 0.007));
  }
  g.add(at(tube(d * 0.075, d * 0.045, d * 0.03, M("metal")), 0, top, 0));
  g.add(at(tube(d * 0.03, d * 0.055, d * 0.16, M("grey")), 0, d * 0.08, 0));
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    g.add(bar([0, -d * 0.09, 0], [Math.cos(a) * R * 0.7, y(R * 0.7) - d * 0.02, Math.sin(a) * R * 0.7], d * 0.007));
  }
  g.add(at(cyl(d * 0.07, d * 0.1, M("grey")), 0, -d * 0.1, 0));
  return g;
}

/** One solar panel in the xy plane: cells on +z, carbon back with stiffeners, a light frame. */
export function panel(w: number, h: number): THREE.Group {
  const g = group(box(w, h, 0.035, M("carbon"), 0.008));
  const cells = new THREE.PlaneGeometry(w - 0.06, h - 0.06);
  const uv = cells.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w - 0.06), uv.getY(i) * (h - 0.06));
  g.add(at(new THREE.Mesh(cells, M("solar")), 0, 0, 0.0195));
  for (const s of [-1, 1]) {
    g.add(at(box(w, 0.022, 0.05, M("metal"), 0.005), 0, (s * h) / 2, 0));
    g.add(at(box(w * 0.94, 0.05, 0.03, M("grey"), 0.005), 0, (s * h) / 4, -0.03));
  }
  return g;
}

/** Solar wing along +x: a V-shaped yoke and n hinged panels of w × h; `cross` adds two more beside that panel. */
export function wing(n: number, w: number, h: number, opt: { gap?: number; yoke?: number; cross?: number } = {}): THREE.Group {
  const gap = opt.gap ?? 0.06, y0 = opt.yoke ?? 0.9;
  const g = group(at(cyl(0.09, 0.22, M("grey"), 16).rotateZ(Math.PI / 2), 0.08, 0, 0));
  for (const s of [-1, 1]) g.add(bar([0.1, 0, 0], [y0, s * h * 0.38, 0], 0.028));
  g.add(bar([y0, -h * 0.42, 0], [y0, h * 0.42, 0], 0.022));
  for (let k = 0; k < n; k++) {
    const x = y0 + w / 2 + k * (w + gap);
    g.add(at(panel(w, h), x, 0, 0));
    if (k) for (const s of [-0.3, 0.3]) g.add(at(box(gap + 0.08, 0.07, 0.07, M("metal"), 0.01), x - w / 2 - gap / 2, s * h, 0));
    if (opt.cross === k) for (const s of [-1, 1]) g.add(at(panel(w, h), x, s * (h + gap), 0));
  }
  return g;
}

/** Fan-fold round array (UltraFlex) facing +z. */
export function roundArray(d: number): THREE.Group {
  const g = new THREE.Group();
  const n = 14, R = d / 2;
  for (let k = 0; k < n; k++) {
    const a0 = (k * 2 * Math.PI) / n + 0.012, a1 = ((k + 1) * 2 * Math.PI) / n - 0.012;
    const v = (a: number, r: number) => new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
    const geo = new THREE.ShapeGeometry(new THREE.Shape([v(a0, 0.35), v(a0, R), v(a1, R), v(a1, 0.35)])); // texture coordinates are metres
    const back = new THREE.Mesh(geo, M("amber"));
    back.position.z = -0.02;
    g.add(new THREE.Mesh(geo, M("solar")), back);
    g.add(bar([0, 0, -0.03], [Math.cos(a0) * R, Math.sin(a0) * R, 0], 0.022, M("grey")));
  }
  g.add(new THREE.Mesh(new THREE.TorusGeometry(R, 0.02, 6, n), M("metal")), cyl(0.38, 0.12, M("metal")).rotateX(Math.PI / 2));
  return g;
}

/** Engine bell opening toward -y. */
export const nozzle = (r: number, h = r * 2): THREE.Group =>
  group(tube(r * 0.32, r, h, M("copper"), 32, true), at(tube(r * 0.42, r * 0.36, h * 0.3, M("metal")), 0, h * 0.62, 0));

/** Star tracker: a baffled tube looking along +y. */
export const tracker = (s = 1): THREE.Group =>
  group(box(0.2 * s, 0.16 * s, 0.2 * s, M("grey"), 0.02), at(tube(0.13 * s, 0.07 * s, 0.26 * s, M("carbon"), 24, true), 0, 0.2 * s, 0), at(cyl(0.065 * s, 0.01, M("glass")), 0, 0.1 * s, 0));

/** A telescope or camera barrel looking along +y. */
export const barrel = (r: number, h: number, m: THREE.Material = M("black")): THREE.Group =>
  group(cyl(r, h, m), at(tube(r * 1.08, r * 1.08, h * 0.12, M("metal"), 32, true), 0, h / 2, 0), at(cyl(r * 0.92, h * 0.02, M("glass")), 0, h / 2, 0));

/**
 * The everyday clutter that makes a bus look real, spread over the sides of a w × h × d body:
 * electronics boxes, vents, sun sensors, small thrusters at the corners.
 */
export function clutter(w: number, h: number, d: number, seed: number, n = 14): THREE.Group {
  const g = new THREE.Group(), rnd = mulberry32(seed);
  const pick: MatName[] = ["grey", "white", "carbon", "metal", "silver"];
  for (let k = 0; k < n; k++) {
    const bw = 0.08 + rnd() * 0.22, bh = 0.06 + rnd() * 0.22, t = 0.03 + rnd() * 0.09;
    const b = box(bw, bh, t, M(pick[Math.floor(rnd() * pick.length)]), 0.012);
    const face = Math.floor(rnd() * 4), y = (rnd() - 0.5) * (h - bh - 0.1);
    const off = (rnd() - 0.5) * Math.max(0, (face < 2 ? w : d) - bw - 0.1);
    if (face < 2) at(b, off, y, (face ? 1 : -1) * (d / 2 + t / 2));
    else {
      at(b, (face === 2 ? 1 : -1) * (w / 2 + t / 2), y, off);
      b.rotation.y = Math.PI / 2;
    }
    g.add(b);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(at(nozzle(0.035, 0.08), sx * (w / 2 - 0.05), -h / 2 - 0.04, sz * (d / 2 - 0.05)));
  return g;
}

/** Bus: foil-wrapped body with a launch ring underneath and clutter. */
export function bus(w: number, h: number, d: number, m: MatName, seed: number, ring = Math.min(w, d) * 0.32): THREE.Group {
  return group(box(w, h, d, M(m), 0.04), clutter(w, h, d, seed), at(tube(ring, ring, 0.09, M("metal"), 48, true), 0, -h / 2 - 0.045, 0));
}

/** Radiator plate in the xy plane. */
export const radiator = (w: number, h: number): THREE.Group =>
  group(box(w, h, 0.03, M("radiator"), 0.008), at(box(w + 0.04, 0.03, 0.05, M("metal"), 0.008), 0, h / 2, 0), at(box(w + 0.04, 0.03, 0.05, M("metal"), 0.008), 0, -h / 2, 0));

/** Bounding box for framing a model: long antennas (userData.thin) do not count. */
export function framingBox(model: THREE.Object3D): THREE.Box3 {
  const all = new THREE.Box3(), part = new THREE.Box3();
  model.updateWorldMatrix(true, true);
  model.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.userData.thin) all.union(part.setFromObject(o));
  });
  return all.isEmpty() ? all.setFromObject(model) : all;
}
