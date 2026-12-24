// Hand-built 3D models for spacecraft without a freely usable official model, after their published
// designs. Sizes are in metres and follow the real proportions; details are simplified.
import * as THREE from "three";
import { antenna, at, bar, barrel, box, bus, clutter, cyl, dish, group, M, mirrorX, nozzle, panel, radiator, roundArray, tracker, truss, tube, wing } from "./modelKit";
import { mulberry32 } from "./noise";

type Builder = () => THREE.Group;

const BUILDERS: Record<string, Builder> = {
  // ESA Gaia: the "top hat" - a 10.2 m sunshield of twelve deployed frames, a conical service module
  // with solar cells underneath, and the thermal tent with two openings 106.5° apart, one per telescope
  gaia: () => {
    const g = new THREE.Group();
    const R = 5.1, r = 1.75, n = 12, half = Math.PI / n;
    const P = (rad: number, ang: number, y = 0) => new THREE.Vector3(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
    const sheet = (pts: THREE.Vector3[]) => {
      const tri = pts.length === 3 ? pts : [pts[0], pts[1], pts[2], pts[0], pts[2], pts[3]];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(tri.flatMap((v) => [v.x, v.y, v.z]), 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(tri.flatMap((v) => [v.x * 0.8, v.z * 0.8]), 2));
      geo.computeVertexNormals();
      // shiny silver toward the cold telescope side, amber foil toward the Sun
      g.add(at(new THREE.Mesh(geo, M("silver")), 0, 0.02, 0), at(new THREE.Mesh(geo, M("amber")), 0, -0.02, 0));
    };
    const wIn = r * Math.tan(half);
    for (let k = 0; k < n; k++) {
      const a = k * 2 * half, an = a + 2 * half;
      const T = (ang: number) => new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang));
      // the rigid rectangular frame, and the folded membrane that opens between it and the next one
      const c1 = P(r, a).addScaledVector(T(a), -wIn), c2 = P(r, a).addScaledVector(T(a), wIn);
      const c3 = P(R, a).addScaledVector(T(a), wIn), c4 = P(R, a).addScaledVector(T(a), -wIn);
      const next = P(R, an).addScaledVector(T(an), -wIn), fold = P(R * 0.985, a + half, -0.14);
      sheet([c1, c2, c3, c4]);
      sheet([c2, c3, fold]);
      sheet([c2, fold, next]);
      const v = (p: THREE.Vector3): [number, number, number] => [p.x, 0.05, p.z];
      g.add(bar(v(c1), v(c4), 0.028, M("carbon")), bar(v(c2), v(c3), 0.028, M("carbon")), bar(v(c4), v(c3), 0.028, M("carbon")));
      for (const f of [0.36, 0.7]) g.add(bar(v(c1.clone().lerp(c4, f)), v(c2.clone().lerp(c3, f)), 0.018, M("carbon")));
      if (k % 2 === 0) { // six of the frames carry a solar panel on their sunny (lower) side
        const h = group(panel(2.9, wIn * 1.9).rotateX(Math.PI / 2));
        h.rotation.y = -a;
        g.add(at(h, Math.cos(a) * (r + 1.7), -0.07, Math.sin(a) * (r + 1.7)));
      }
    }
    g.add(at(tube(1.45, 1.75, 0.95, M("gold"), 12), 0, 0.5, 0));
    g.add(at(cyl(1.7, 0.04, M("solar"), 12), 0, -0.06, 0), at(cyl(0.42, 0.12, M("white"), 24), 0, -0.13, 0)); // phased-array antenna
    g.add(at(tube(1.5, 1.5, 0.09, M("metal"), 48, true), 0, 1.0, 0));
    // the thermal tent, slightly tapered, twelve-sided
    g.add(at(tube(1.12, 1.42, 1.95, M("black"), 12), 0, 2.02, 0), at(tube(0.96, 1.12, 0.18, M("black"), 12), 0, 3.08, 0));
    for (const y of [1.08, 2.98]) g.add(at(tube(y < 2 ? 1.44 : 1.15, y < 2 ? 1.44 : 1.15, 0.05, M("metal"), 12, true), 0, y, 0));
    for (const deg of [60, 60 + 106.5]) {
      const a = (deg * Math.PI) / 180;
      const w = group(box(0.86, 0.62, 0.1, M("glass"), 0.02));
      for (const s of [-1, 1]) w.add(at(box(0.98, 0.07, 0.18, M("metal"), 0.015), 0, s * 0.34, 0), at(box(0.07, 0.62, 0.18, M("metal"), 0.015), s * 0.46, 0, 0));
      w.rotation.y = Math.PI / 2 - a;
      g.add(at(w, Math.cos(a) * 1.2, 2.3, Math.sin(a) * 1.2));
    }
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + 0.3;
      g.add(at(box(0.28, 0.2, 0.14, M(k % 2 ? "grey" : "white"), 0.02).rotateY(Math.PI / 2 - a), Math.cos(a) * 1.62, 0.62, Math.sin(a) * 1.62));
    }
    return g;
  },
  // ESA Euclid: 1.2 m telescope in a tall baffle, a flat sunshield carrying the solar panels, a hexagonal bus
  euclid: () => {
    const g = new THREE.Group();
    g.add(at(tube(1.5, 1.5, 1.0, M("black"), 6), 0, 0.5, 0), at(tube(1.52, 1.52, 0.05, M("metal"), 6, true), 0, 1.02, 0));
    g.add(at(clutter(1.9, 0.8, 2.4, 12, 12), 0, 0.5, 0));
    g.add(at(box(2.0, 0.9, 1.8, M("silver"), 0.05), 0, 1.65, 0.1));
    g.add(at(cyl(0.95, 1.9, M("silver")), 0, 2.95, 0.15), at(tube(1.02, 0.95, 0.5, M("black"), 48, true), 0, 4.1, 0.15));
    g.add(at(cyl(0.9, 0.02, M("glass")), 0, 3.95, 0.15));
    g.add(at(group(bar([-0.93, 0, 0], [0.93, 0, 0], 0.018, M("carbon")), bar([0, 0, -0.93], [0, 0, 0.93], 0.018, M("carbon")), cyl(0.2, 0.18, M("carbon"))), 0, 4.12, 0.15));
    for (const x of [-1.08, 0, 1.08]) for (const y of [0.95, 2.25, 3.55]) g.add(at(panel(1.04, 1.26).rotateY(Math.PI), x, y, -1.42));
    g.add(at(box(3.3, 4.5, 0.05, M("gold"), 0.01), 0, 2.4, -1.36));
    for (const x of [-1.3, 1.3]) for (const y of [1.2, 3.4]) g.add(bar([x, y, -1.34], [x * 0.62, y - 0.3, -0.5], 0.03, M("carbon")));
    g.add(at(radiator(1.4, 1.5), 0, 2.7, 1.12));
    g.add(at(dish(0.7).rotateX(0.9), 1.25, 0.1, 1.0), at(tracker(1.1).rotateX(0.5), -0.75, 2.2, 0.95));
    return g;
  },
  // ESA Mars Express: 1.5 x 1.8 x 1.4 m, 12 m of wings, a fixed 1.6 m dish, the 40 m MARSIS radar dipole
  mex: () => {
    const g = bus(1.5, 1.4, 1.8, "black", 31);
    const w = at(wing(4, 1.2, 1.75, { yoke: 0.7 }), 0.75, 0, 0);
    g.add(w, mirrorX(w), at(dish(1.6).rotateX(Math.PI / 2), 0, 0.05, 1.15));
    g.add(at(box(0.62, 0.36, 0.5, M("gold")), -0.35, 0.86, 0.2), at(barrel(0.14, 0.4), 0.35, 0.9, -0.35), at(barrel(0.1, 0.3, M("gold")), 0.05, 0.84, -0.6));
    g.add(at(nozzle(0.24, 0.44), 0, -0.95, 0), at(tracker(), 0.5, 0.78, 0.5));
    for (const s of [-1, 1]) g.add(antenna([s * 0.3, -0.6, -0.9], [s * 20, -0.6, -0.9], 0.02));
    return g;
  },
  // ESA/Roscosmos Trace Gas Orbiter: 3.2 x 2.2 x 2 m, 17.5 m span, 2.2 m dish
  tgo: () => {
    const g = bus(2.2, 3.2, 2.0, "black", 42);
    const w = at(wing(3, 2.05, 2.1, { yoke: 1.1 }), 1.1, 0.2, 0);
    g.add(w, mirrorX(w), at(dish(2.2).rotateX(Math.PI / 2), 0, -0.35, 1.45));
    g.add(at(box(1.9, 0.12, 1.7, M("gold")), 0, 1.66, 0));
    g.add(at(box(0.7, 0.5, 0.6, M("gold")), -0.55, 1.95, 0.35), at(barrel(0.24, 0.7, M("silver")), 0.45, 2.05, 0.3), at(box(0.6, 0.4, 0.55, M("silver")), 0.4, 1.9, -0.45), at(barrel(0.12, 0.4), -0.5, 1.95, -0.5));
    g.add(at(nozzle(0.3, 0.6), 0, -1.95, 0), at(radiator(1.6, 1.3), 0, 0.5, -1.04));
    return g;
  },
  // UAE Hope: hexagonal 2.4 m bus, 2.9 m tall, three solar wings spread like petals, 1.85 m dish on top
  hope: () => {
    const g = group(tube(1.12, 1.12, 1.9, M("gold"), 6), at(tube(0.8, 1.12, 0.35, M("gold"), 6), 0, 1.12, 0), at(dish(1.85), 0, 1.5, 0));
    for (const y of [-0.93, 0.93]) g.add(at(tube(1.14, 1.14, 0.06, M("metal"), 6, true), 0, y, 0));
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3 + 0.52;
      const p = group(wing(2, 1.05, 1.5, { yoke: 0.6 }).rotateX(-Math.PI / 2));
      p.rotation.y = -a;
      g.add(at(p, Math.cos(a) * 1.0, -0.85, Math.sin(a) * 1.0));
    }
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + Math.PI / 6;
      if (k === 0 || k === 2) { // the camera and the infrared spectrometer look out of the side
        const h = group((k ? barrel(0.12, 0.42, M("silver")) : barrel(0.16, 0.5)).rotateZ(-Math.PI / 2));
        h.rotation.y = -a;
        g.add(at(h, Math.cos(a) * 1.15, 0.2, Math.sin(a) * 1.15));
      } else g.add(at(box(0.34, 0.3, 0.14, M(k % 2 ? "grey" : "white"), 0.02).rotateY(Math.PI / 2 - a), Math.cos(a) * 1.04, 0.35 - (k % 3) * 0.35, Math.sin(a) * 1.04));
      g.add(at(nozzle(0.09, 0.18), Math.cos(a) * 0.7, -1.05, Math.sin(a) * 0.7));
    }
    return g;
  },
  // ISRO Chandrayaan-2 orbiter: gold cuboid with one solar wing
  chandrayaan2: () => {
    const g = bus(2.2, 2.2, 2.0, "gold", 53);
    g.add(at(wing(2, 2.3, 1.7), 1.1, 0.1, 0), at(dish(1.0).rotateZ(Math.PI / 2), -1.35, 0.2, 0.2));
    g.add(at(box(0.8, 0.35, 0.7, M("silver")), 0.4, 1.28, 0.3), at(barrel(0.2, 0.7), -0.55, 1.4, 0.3), at(barrel(0.12, 0.4, M("gold")), -0.2, 1.3, -0.5), at(tracker(1.1), 0.7, 1.2, -0.5));
    g.add(at(nozzle(0.26, 0.5), 0, -1.38, 0), at(radiator(1.2, 1.1), 0, 0.1, -1.05));
    return g;
  },
  // KARI Danuri: compact orbiter, two short wings, a dish on a boom, NASA's ShadowCam
  danuri: () => {
    const g = bus(1.4, 1.7, 1.4, "gold", 64);
    const w = at(wing(2, 1.15, 1.4, { yoke: 0.6 }), 0.7, 0.1, 0);
    g.add(w, mirrorX(w), bar([0, 0.85, 0.3], [0, 1.35, 0.75], 0.04), at(dish(0.9).rotateX(0.7), 0, 1.45, 0.85));
    g.add(at(barrel(0.15, 0.6, M("silver")), -0.4, 1.1, -0.3), at(barrel(0.1, 0.35), 0.35, 1.0, -0.35), at(nozzle(0.16, 0.3), 0, -1.0, 0));
    g.add(antenna([0.4, 0.85, 0.5], [0.4, 2.05, 0.9], 0.025));
    return g;
  },
  // ESA BepiColombo's Mercury Planetary Orbiter: white high-temperature blankets, one long narrow wing
  // that only ever leans toward the Sun, and a radiator with louvred fins
  bepi: () => {
    const g = group(box(2.4, 2.2, 1.7, M("white"), 0.05), clutter(2.4, 2.2, 1.7, 75, 10));
    const rad = group(box(2.5, 3.7, 0.06, M("silver"), 0.02));
    for (let k = 0; k < 26; k++) rad.add(at(box(2.42, 0.015, 0.12, M("metal"), 0.004).rotateX(0.7), 0, -1.75 + k * 0.14, -0.08));
    g.add(at(rad, 0, 0.6, -0.95), at(wing(3, 2.2, 1.7, { yoke: 1.0 }).rotateX(0.7), 1.2, 0, 0.1));
    g.add(bar([-0.5, 1.1, 0.5], [-0.5, 1.7, 0.9], 0.045), at(dish(1.0, M("metal"), M("metal")).rotateX(1.1), -0.5, 1.75, 1.0));
    g.add(truss([-1.2, 0.6, 0.6], [-3.9, 1.2, 1.4], 0.06), at(barrel(0.16, 0.45, M("white")), 0.5, 1.3, 0.2), at(barrel(0.1, 0.35), 0.9, 1.25, 0.4), at(box(0.5, 0.3, 0.5, M("white")), 0.05, 1.25, 0.35));
    return g;
  },
  // ESA JUICE: 85 m² of solar arrays in two crosses (27 m tip to tip), 2.5 m dish, black conductive
  // blankets, a 10.6 m magnetometer boom and the 16 m RIME ice-radar antenna
  juice: () => {
    const g = bus(2.2, 3.6, 2.3, "black", 86);
    const w = at(wing(3, 2.45, 3.45, { yoke: 2.6, cross: 1 }), 1.1, 0.4, 0);
    g.add(w, mirrorX(w), at(dish(2.5, M("white"), M("silver")).rotateX(Math.PI / 2), 0, -0.2, 1.65));
    g.add(at(box(1.9, 0.6, 1.8, M("black")), 0, 2.1, 0), at(barrel(0.22, 0.8), -0.5, 2.75, 0.4), at(barrel(0.16, 0.6, M("gold")), 0.1, 2.65, 0.5), at(barrel(0.18, 0.55), 0.6, 2.65, 0.3), at(box(0.5, 0.35, 0.5, M("silver")), 0.4, 2.55, -0.4));
    g.add(truss([0, 1.7, -1.1], [0, 5.2, -9.8], 0.09), antenna([-8, 2.0, -1.2], [8, 2.0, -1.2], 0.03));
    for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(antenna([x, 1.8, z], [x * 2.6, 3.4, z * 2.4], 0.018));
    g.add(at(nozzle(0.3, 0.55), 0, -2.15, 0), at(radiator(1.7, 2.2), 0, 0.2, -1.2));
    return g;
  },
  // NASA Lucy: two 7.3 m fan-folded round arrays, a 2 m dish, the pointing platform with its telescopes
  lucy: () => {
    const g = bus(1.8, 2.4, 1.8, "gold", 97);
    for (const s of [1, -1]) {
      g.add(bar([s * 0.9, 0.2, 0], [s * 1.75, 0.2, 0], 0.07), bar([s * 0.9, 0.7, 0], [s * 1.75, 0.2, 0], 0.035));
      g.add(at(roundArray(7.3), s * (1.7 + 3.65), 0.2, 0));
    }
    const ipp = group(box(1.0, 0.12, 0.6, M("grey")), at(barrel(0.2, 0.75, M("white")), -0.28, 0.42, 0), at(barrel(0.12, 0.45), 0.08, 0.3, 0.1), at(box(0.32, 0.4, 0.36, M("silver")), 0.35, 0.28, 0));
    g.add(at(dish(2.0), 0, 1.5, 0), at(ipp.rotateX(Math.PI / 2), 0, -0.5, 1.15), at(nozzle(0.2, 0.38), 0, -1.45, 0), at(tracker(1.1).rotateX(-Math.PI / 2), 0.55, 0.7, -0.95));
    return g;
  },
  // NASA Psyche: two cross-shaped five-panel arrays (25 m tip to tip), Hall thrusters, 2 m dish, two 2 m booms
  psyche: () => {
    const g = bus(2.2, 2.9, 2.1, "black", 108);
    const w = at(wing(3, 2.35, 2.5, { yoke: 1.9, cross: 1 }), 1.1, 0, 0);
    g.add(w, mirrorX(w), at(dish(2.0).rotateX(Math.PI / 2), 0, 0.1, 1.5));
    g.add(truss([0.4, 1.45, 0], [0.4, 3.6, 0.5], 0.06), truss([-0.4, 1.45, 0], [-0.4, 3.4, -0.5], 0.06));
    g.add(at(barrel(0.16, 0.6, M("gold")), -0.75, 1.75, 0.5), at(barrel(0.16, 0.6, M("gold")), -0.35, 1.75, 0.7), at(box(0.45, 0.4, 0.45, M("gold")), 0.75, 1.65, 0.5));
    for (const x of [-0.6, 0.6]) g.add(at(group(cyl(0.24, 0.12, M("grey")), at(tube(0.2, 0.2, 0.1, M("white"), 32, true), 0, -0.06, 0), at(cyl(0.12, 0.13, M("carbon")), 0, -0.02, 0)), x, -1.62, 0));
    return g;
  },
  // ESA Hera: 1.6 m cube, 11.5 m of wings, 1.13 m dish, the asteroid deck with cameras and two CubeSat dispensers
  hera: () => {
    const g = bus(1.6, 1.7, 1.6, "black", 119);
    const w = at(wing(3, 1.45, 1.25, { yoke: 0.7 }), 0.8, 0, 0);
    g.add(w, mirrorX(w), at(dish(1.13).rotateX(Math.PI / 2), 0, 0, 1.0), at(box(1.5, 0.06, 1.5, M("gold")), 0, 0.89, 0));
    for (const s of [-1, 1]) g.add(at(box(0.36, 0.42, 0.5, M("metal")), s * 0.42, 1.12, -0.35), at(nozzle(0.12, 0.24), s * 0.3, -1.0, 0));
    g.add(at(barrel(0.09, 0.3), -0.2, 1.05, 0.35), at(barrel(0.09, 0.3), 0.08, 1.05, 0.35), at(barrel(0.14, 0.4, M("gold")), 0.45, 1.1, 0.35));
    return g;
  },
  // ESA/NASA Solar Orbiter: black titanium heat shield with instrument doors, high-temperature wings,
  // three 6.5 m radio antennas and a 4.4 m instrument boom kept in the shade
  solo: () => {
    const g = bus(2.4, 2.4, 2.5, "silver", 130);
    const hs = group(box(3.1, 2.5, 0.2, M("carbon"), 0.03), at(box(3.0, 2.4, 0.04, M("black"), 0.01), 0, 0, 0.13));
    for (const [x, y, r] of [[-0.9, 0.6, 0.16], [-0.3, 0.65, 0.12], [0.35, 0.55, 0.18], [0.95, 0.6, 0.1], [-0.6, -0.3, 0.14], [0.5, -0.4, 0.12]]) hs.add(at(cyl(r, 0.03, M("metal")).rotateX(Math.PI / 2), x, y, 0.16));
    g.add(at(hs, 0, 0, 1.6));
    for (const x of [-1, 1]) for (const y of [-0.9, 0.9]) g.add(bar([x, y, 1.2], [x * 1.2, y, 1.5], 0.035));
    const w = at(wing(3, 2.1, 1.25, { yoke: 1.4 }), 1.2, 0, -0.2);
    g.add(w, mirrorX(w));
    g.add(truss([0, 0.8, -1.25], [0, 0.8, -5.6], 0.07), at(box(0.25, 0.25, 0.25, M("black")), 0, 0.8, -3.4), at(box(0.25, 0.25, 0.3, M("black")), 0, 0.8, -5.6));
    g.add(antenna([0, 1.2, 1.2], [0, 7.7, 1.2], 0.025), antenna([1.1, -1.1, 1.2], [5.6, -5.7, 1.2], 0.025), antenna([-1.1, -1.1, 1.2], [-5.6, -5.7, 1.2], 0.025));
    g.add(bar([0, -1.2, -0.8], [0, -1.75, -1.1], 0.05), at(dish(1.1, M("carbon"), M("carbon")).rotateX(-Math.PI / 2), 0, -1.9, -1.35));
    return g;
  },
  // China's Tiangong: Tianhe core, Wentian and Mengtian labs making a T at the node, a docked cargo
  // ship behind and a crewed Shenzhou in front, flexible solar wings (the labs' reach 27 m)
  tiangong: () => {
    const g = new THREE.Group();
    const X = <T extends THREE.Object3D>(o: T) => o.rotateZ(Math.PI / 2);
    const hull = (r: number, l: number) => {
      const h = group(cyl(r, l, M("white"), 48)), n = Math.round(l / 1.6);
      for (let k = 0; k <= n; k++) h.add(at(tube(r + 0.03, r + 0.03, 0.09, M("grey"), 48, true), 0, -l / 2 + (k * l) / n, 0));
      for (const a of [0.8, 2.3, 3.9, 5.4]) h.add(at(box(0.35, l * 0.7, 0.12, M("radiator"), 0.02).rotateY(Math.PI / 2 - a), Math.cos(a) * (r + 0.05), 0, Math.sin(a) * (r + 0.05)));
      return h;
    };
    const flex = (l: number, wd: number) => { // roll-out blanket on both sides of a mast
      const f = group(bar([0, 0, -0.08], [l + 1, 0, -0.08], 0.09)), n = Math.round(l / 2.2);
      for (const s of [-1, 1]) for (let k = 0; k < n; k++) f.add(at(panel(l / n - 0.05, wd / 2 - 0.25), 1 + (k + 0.5) * (l / n), s * (wd / 4 + 0.05), 0));
      return f;
    };
    // Tianhe along x: wide work section, narrower living section, spherical node at the front
    g.add(at(X(hull(2.1, 8.5)), -8.2, 0, 0), at(X(tube(1.4, 2.1, 1.2, M("white"), 48)), -3.35, 0, 0), at(X(hull(1.4, 5.2)), -0.2, 0, 0));
    g.add(at(new THREE.Mesh(new THREE.SphereGeometry(1.4, 48, 32), M("white")), 3.6, 0, 0));
    for (const s of [1, -1]) {
      const lab = group(hull(2.1, 9.5), at(hull(1.4, 5.2), 0, 7.4, 0), at(tube(1.4, 2.1, 0.8, M("white"), 48), 0, 5.0, 0));
      lab.rotation.x = (s * Math.PI) / 2;
      g.add(at(lab, 3.6, 0, s * 6.3), truss([3.6, 0, s * 13.6], [3.6, 0, s * 17.4], 0.45));
      g.add(at(flex(12.5, 4.6), 4.0, 0, s * 17.2), at(flex(12.5, 4.6).rotateZ(Math.PI), 3.2, 0, s * 17.2));
      g.add(at(flex(6.5, 3.4).rotateZ((s * Math.PI) / 2), -1.2, s * 1.4, 0)); // Tianhe's own wings
      g.add(at(wing(3, 2.0, 1.9, { yoke: 0.8 }).rotateZ((s * Math.PI) / 2), -16.6, s * 1.6, 0));
      g.add(at(wing(3, 2.0, 1.9, { yoke: 0.8 }).rotateZ((s * Math.PI) / 2), 11.6, s * 1.35, 0));
    }
    // Tianzhou cargo ship aft, Shenzhou crew ship at the forward port, and the 10 m robotic arm
    g.add(at(X(hull(1.67, 6)), -16.0, 0, 0), at(X(cyl(1.4, 1.2, M("grey"), 48)), -12.8, 0, 0));
    g.add(at(X(tube(1.1, 1.3, 2.6, M("grey"), 48)), 6.4, 0, 0), at(X(cyl(1.25, 2.2, M("white"))), 9.0, 0, 0), at(X(cyl(1.4, 2.6, M("silver"), 48)), 11.5, 0, 0));
    g.add(bar([-6, 2.1, 1.0], [-3, 4.6, 1.6], 0.16, M("white")), bar([-3, 4.6, 1.6], [1.4, 1.6, 1.2], 0.16, M("white")), at(new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), M("grey")), -3, 4.6, 1.6));
    return g;
  },
  // GuaraniSat-2 (Paraguay, 2026): a 10 x 10 x 34 cm CubeSat with two wings of three fold-out panels,
  // its electronics boards showing on one side, after the published pictures
  guaranisat2: () => {
    const g = new THREE.Group();
    const S = 0.1, H = 0.34, rail = M("metal");
    const std = (color: number, metalness: number, roughness: number) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
    const pcb = std(0x14573a, 0.2, 0.45), cell = std(0x1d2542, 0.7, 0.24), kapton = std(0xc98a1e, 0.45, 0.35);
    // aluminium frame
    for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(at(box(0.0085, H, 0.0085, rail, 0.001), x * (S / 2 - 0.004), 0, z * (S / 2 - 0.004)));
    for (const y of [-H / 2 + 0.01, -0.057, 0.057, H / 2 - 0.01]) for (const s of [-1, 1]) {
      g.add(at(box(S, 0.007, 0.006, rail, 0.001), 0, y, s * (S / 2 - 0.004)), at(box(0.006, 0.007, S, rail, 0.001), s * (S / 2 - 0.004), y, 0));
    }
    // the boards: one along each open side with its chips, and the stack inside
    for (const s of [-1, 1]) g.add(at(box(S - 0.018, H - 0.02, 0.003, pcb, 0.0008), 0, 0, s * (S / 2 - 0.006)));
    for (let k = 0; k < 9; k++) g.add(at(box(S - 0.02, 0.0016, S - 0.02, pcb, 0.0004), 0, -0.14 + k * 0.035, 0));
    const rnd = mulberry32(2026);
    for (let k = 0; k < 46; k++) {
      g.add(at(box(0.004 + rnd() * 0.012, 0.004 + rnd() * 0.012, 0.0022, rnd() < 0.6 ? M("carbon") : rail, 0.0004), (rnd() - 0.5) * 0.066, (rnd() - 0.5) * 0.29, S / 2 - 0.0035));
    }
    g.add(at(box(0.026, 0.026, 0.004, rail, 0.001), 0, -0.115, S / 2 - 0.003), at(box(0.03, 0.03, 0.004, M("carbon"), 0.001), 0.012, 0.075, S / 2 - 0.003));
    // top deck with cells, the camera underneath
    g.add(at(box(S - 0.012, 0.003, S - 0.012, kapton, 0.0008), 0, H / 2 - 0.002, 0), at(barrel(0.017, 0.03).rotateX(Math.PI), 0, -H / 2 - 0.004, 0));
    for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(at(box(0.036, 0.0012, 0.036, cell, 0.0004), x * 0.0205, H / 2 + 0.0002, z * 0.0205));
    // wings: three panels a side; the inner two have a silver window in the middle row
    const w = 0.086, hP = 0.322, n = 5, ch = (hP - 0.02) / n;
    const makeWing = () => {
      const q = new THREE.Group();
      for (let k = 0; k < 3; k++) {
        const x = 0.006 + w / 2 + k * (w + 0.005);
        for (let j = 0; j < n; j++) {
          const y = (j - 2) * ch;
          if (k < 2 && j === 2) q.add(at(box(w - 0.012, ch - 0.012, 0.0016, M("silver"), 0.0004), x, y, 0));
          else for (const s of [1, -1]) q.add(at(box(w - 0.014, ch - 0.006, 0.0012, cell, 0.0004), x, y, s * 0.0014));
        }
        for (const s of [-1, 1]) {
          q.add(at(box(0.007, hP, 0.002, kapton, 0.0005), x + s * (w / 2 - 0.0035), 0, 0));
          q.add(at(box(0.012, 0.014, 0.005, rail, 0.001), x - w / 2 - 0.002, s * 0.11, 0));
        }
        for (let j = 0; j <= n; j++) q.add(at(box(w, 0.0062, 0.002, kapton, 0.0005), x, (j - 2.5) * ch, 0));
      }
      return q;
    };
    g.add(at(makeWing().rotateY(-0.12), S / 2, 0, 0.02), at(makeWing().rotateY(Math.PI + 0.12), -S / 2, 0, 0.02));
    for (const s of [-1, 1]) g.add(antenna([s * 0.03, -H / 2, 0.03], [s * 0.2, -H / 2 - 0.02, 0.1], 0.0012, rail));
    return g;
  },
};

export const PROCEDURAL_IDS = Object.keys(BUILDERS);

export function buildProcedural(id: string): THREE.Group | null {
  const b = BUILDERS[id];
  return b ? b() : null;
}
