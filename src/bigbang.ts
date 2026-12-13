// The first seconds of the start screen: a point of light, a blinding flash, and hot matter flying
// apart and cooling from blue-white through yellow and orange to a dull red glow. An illustration of
// the idea, not a physical simulation.
import * as THREE from "three";
import { mulberry32 } from "./noise";

/** Length of the whole sequence, seconds; the last FADE seconds hand over to the galaxy scene. */
export const BANG_S = 6;
export const BANG_FADE_S = 1.5;
const FLASH_AT = 1.3;

export interface BigBang {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Moves the sequence to time t (seconds); returns the white-flash strength (0..1). */
  update(t: number): number;
  /** How much of the bang layer is still visible over the galaxy scene (0..1). */
  visibility(t: number): number;
  dispose(): void;
}

function softDot(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.6)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// colour of the cooling matter: temperature 1 (just after the flash) down to 0
const STOPS: [number, THREE.Color][] = [
  [1.0, new THREE.Color(0xdfe9ff)],
  [0.75, new THREE.Color(0xfff2c8)],
  [0.5, new THREE.Color(0xffc070)],
  [0.25, new THREE.Color(0xff7a3a)],
  [0.0, new THREE.Color(0x8a2a1a)],
];
function heat(temp: number, out: THREE.Color): THREE.Color {
  for (let k = 0; k < STOPS.length - 1; k++) {
    const [ta, ca] = STOPS[k];
    const [tb, cb] = STOPS[k + 1];
    if (temp <= ta && temp >= tb) return out.copy(cb).lerp(ca, (temp - tb) / (ta - tb));
  }
  return out.copy(temp > 1 ? STOPS[0][1] : STOPS[STOPS.length - 1][1]);
}

export function createBigBang(aspect: number): BigBang {
  const rand = mulberry32(1380);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, aspect, 0.01, 1000);
  camera.position.set(0, 0, 8);
  const dot = softDot();

  // the singularity, then the fireball
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(core);

  // matter: directions on a sphere, speeds weighted toward the middle so there is a dense core
  // and fast outliers that rush past the camera
  const makeShell = (n: number, size: number, spread: number) => {
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const u = rand() * 2 - 1, a = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const speed = spread * (0.15 + rand() ** 2.2);
      pos.set([s * Math.cos(a) * speed, u * speed, s * Math.sin(a) * speed], k * 3);
      const tint = 0.75 + rand() * 0.25;
      col.set([tint, tint, tint], k * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({ size, map: dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(geo, mat);
    pts.scale.setScalar(0.0001);
    scene.add(pts);
    return { pts, mat };
  };
  const shells = [makeShell(9000, 0.14, 1), makeShell(2500, 0.45, 0.8), makeShell(600, 1.6, 0.5)];
  const c = new THREE.Color();

  return {
    scene,
    camera,
    update(t: number): number {
      // before the flash: a tiny point that pulses and slowly brightens
      if (t < FLASH_AT) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 14);
        const grow = t / FLASH_AT;
        const s = 0.08 + 0.05 * pulse * grow + 0.25 * grow ** 6;
        core.scale.set(s, s, 1);
        core.material.opacity = 0.6 + 0.4 * grow;
        core.material.color.set(0xffffff);
        for (const sh of shells) sh.mat.opacity = 0;
        return 0;
      }
      const e = t - FLASH_AT; // seconds since the flash
      // the fireball: swells and cools
      const fs = 0.4 + 26 * (1 - Math.exp(-e * 3));
      core.scale.set(fs, fs, 1);
      core.material.opacity = Math.max(0, 1 - e / 2.2);
      core.material.color.copy(heat(Math.max(0, 1 - e / 2.5), c));
      // the matter flies apart, slowing down, and cools from white to red
      const r = 90 * (1 - Math.exp(-e * 0.55));
      const temp = Math.max(0, 1 - e / 3.6);
      for (const sh of shells) {
        sh.pts.scale.setScalar(r);
        sh.mat.color.copy(heat(temp, c));
        sh.mat.opacity = Math.min(1, e * 6) * (0.35 + 0.65 * temp);
      }
      camera.position.z = 8 - 3 * (1 - Math.exp(-e * 0.4)); // drift into it
      // the flash itself: blinding at once, then fading
      return e < 0.12 ? e / 0.12 : Math.max(0, 1 - (e - 0.12) / 1.1);
    },
    visibility(t: number): number {
      return Math.max(0, Math.min(1, (BANG_S - t) / BANG_FADE_S));
    },
    dispose() {
      scene.traverse((o) => {
        if (o instanceof THREE.Points || o instanceof THREE.Sprite) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      dot.dispose();
    },
  };
}
