// Small 3D viewer for spacecraft models, shown inside the info card.
import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { framingBox } from "./modelKit";
import { buildProcedural, PROCEDURAL_IDS } from "./procModels";

export const MODEL_FILES: Record<string, string> = {
  jwst: "jwst.glb",
  hubble: "hubble.glb",
  chandra: "chandra.glb",
  tess: "tess.glb",
  spitzer: "spitzer.glb",
  kepler: "kepler.glb",
  roman: "roman.glb",
  juno: "juno.glb",
  mro: "mro.glb",
  odyssey: "odyssey.glb",
  lro: "lro.glb",
  parker: "parker.glb",
  iss: "iss.glb",
  voyager: "voyager.glb",
  newhorizons: "newhorizons.glb",
  clipper: "clipper.glb",
  lm: "lm.glb",
  astronaut: "astronaut.glb",
  osirisrex: "osirisrex.glb",
  perseverance: "perseverance.glb",
  rosetta: "rosetta.glb",
  // drawn in code (src/procModels.ts) after the real spacecraft
  ...Object.fromEntries(PROCEDURAL_IDS.map((id) => [id, `proc:${id}`])),
};

/** Models drawn in code rather than taken from NASA 3D Resources. */
export const isProcedural = (id: string) => MODEL_FILES[id]?.startsWith("proc:") ?? false;

const cache = new Map<string, Promise<THREE.Group>>();
// NASA models use Draco mesh compression; the decoder is copied from three.js on npm install
const draco = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
const loader = new GLTFLoader().setDRACOLoader(draco);

export function loadModel(id: string): Promise<THREE.Group> {
  let p = cache.get(id);
  if (!p) {
    const file = MODEL_FILES[id];
    if (file.startsWith("proc:")) {
      p = Promise.resolve(buildProcedural(id)!);
    } else {
      const url = `${import.meta.env.BASE_URL}models/${file}`;
      p = loader.loadAsync(url).then((g) => g.scene);
    }
    cache.set(id, p);
  }
  return p;
}

/** A soft studio surrounding for metal and foil to reflect; without one they render black. */
export function studioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pm = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const t = pm.fromScene(room, 0.03).texture;
  room.dispose();
  pm.dispose();
  return t;
}

export class ModelViewer {
  private renderer: THREE.WebGLRenderer | null = null;
  private controls: OrbitControls | null = null;
  private frame = 0;

  /**
   * Mount a viewer for a spacecraft model into a container; replaces any previous one.
   * interactive=false: a small auto-rotating preview that ignores the pointer (a click opens the big view).
   */
  async show(container: HTMLElement, id: string, interactive = true): Promise<void> {
    this.dispose();
    if (!MODEL_FILES[id]) return;
    container.innerHTML = '<div class="model-loading">Загружаю 3D-модель…</div>';
    const width = container.clientWidth || 300;
    const height = container.clientHeight > 40 ? container.clientHeight : Math.round(width * 0.75);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    this.renderer = renderer;
    let model: THREE.Group;
    try {
      model = (await loadModel(id)).clone();
    } catch (err) {
      console.error(`model ${id}:`, err);
      container.innerHTML = '<div class="model-loading">Модель не загрузилась</div>';
      return;
    }
    if (this.renderer !== renderer) return; // another object was selected meanwhile
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.environment = studioEnvironment(renderer);
    scene.environmentIntensity = 0.75;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const sun = new THREE.DirectionalLight(0xfff4e2, 2.6);
    sun.position.set(3, 4, 5);
    scene.add(sun);
    const box = framingBox(model);
    const size = box.getSize(new THREE.Vector3()).length();
    model.position.sub(box.getCenter(new THREE.Vector3()));
    scene.add(model);

    const camera = new THREE.PerspectiveCamera(40, width / height, size / 100, size * 100);
    // fit the whole model: the narrower of the two view angles decides the distance
    const vHalf = (camera.fov * Math.PI) / 360;
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    const dim = box.getSize(new THREE.Vector3());
    const across = Math.hypot(dim.x, dim.z) / 2, elev = 0.3; // it turns, so allow for its widest side
    const dist = Math.max((dim.y / 2) * Math.cos(elev) / Math.tan(vHalf) + across * Math.sin(elev) / Math.tan(vHalf), across / Math.tan(hHalf)) * 1.02 + across * 0.35;
    camera.position.set(0.7, 0.35, 0.9).normalize().multiplyScalar(dist);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.5;
    controls.enableDamping = true;
    controls.enabled = interactive;
    if (!interactive) renderer.domElement.style.pointerEvents = "none";
    this.controls = controls;

    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      this.frame = requestAnimationFrame(loop);
    };
    loop();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.controls?.dispose();
    this.renderer?.dispose();
    this.renderer?.forceContextLoss(); // browsers allow only a few live WebGL contexts
    this.renderer?.domElement.remove();
    this.renderer = null;
    this.controls = null;
  }
}
