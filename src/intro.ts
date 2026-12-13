// Start screen: the Milky Way turning slowly, with "You are here" at the Solar System.
// The galaxy is a schematic after the published structure (a barred spiral about 100,000
// light-years across, the Sun ~26,000 ly from the centre in the Orion Spur), not a photo.
import * as THREE from "three";
import { mulberry32 } from "./noise";

export type IntroChoice = "start" | "help";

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

function buildGalaxy(): { group: THREE.Group; sun: THREE.Vector3 } {
  const rand = mulberry32(2026);
  const group = new THREE.Group();
  // the painted disc (data/make_galaxy.py): 110,000 ly edge to edge, units here are 1,000 ly
  const tex = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/galaxy.jpg`);
  tex.colorSpace = THREE.SRGBColorSpace;
  const disc = new THREE.Mesh(
    new THREE.PlaneGeometry(110, 110),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  disc.rotation.x = -Math.PI / 2;
  group.add(disc);
  // a thin layer of stars above and below the disc gives it depth and sparkle
  const pos: number[] = [], col: number[] = [];
  for (let k = 0; k < 14000; k++) {
    const r = Math.sqrt(rand()) * 50;
    const a = rand() * Math.PI * 2;
    pos.push(r * Math.cos(a), (rand() - 0.5) * 2.2 * Math.exp(-r / 25), r * Math.sin(a));
    const warm = rand();
    col.push(1.0, 0.85 + 0.1 * warm, 0.7 + 0.25 * warm);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  group.add(new THREE.Points(geo, new THREE.PointsMaterial({
    size: 0.18, map: glowTexture(), vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
  })));
  // a soft glow over the bar and bulge
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffdcae, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  core.scale.set(22, 22, 1);
  group.add(core);
  // the Sun: ~26,000 ly from the centre, in the Orion Spur between two arms
  const sunAngle = 4.1;
  const sun = new THREE.Vector3(26 * Math.cos(sunAngle), 0, 26 * Math.sin(sunAngle));
  return { group, sun };
}

/** Shows the start screen; resolves when the user starts the simulation. */
export function showIntro(root: HTMLElement): Promise<IntroChoice> {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.id = "intro";
    wrap.innerHTML = `
      <div class="intro-text">
        <div class="intro-title">Our Solar System</div>
        <div class="intro-sub">Живая модель по данным NASA: планеты, 1,6 млн астероидов, кометы, телескопы и зонды — в реальном времени</div>
        <div class="intro-actions">
          <button id="intro-start">Начать симуляцию</button>
          <button id="intro-help" class="ghost">Как пользоваться</button>
        </div>
        <div class="intro-note">Галактика нарисована схематично: мы видим её изнутри и знаем форму по наблюдениям.</div>
      </div>
      <div id="intro-dist"><b id="intro-ly">—</b><span>light-years from the Sun</span></div>
      <div id="intro-here"><span class="ring"></span><b>Sun</b><span>You are here</span></div>`;
    root.appendChild(wrap);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    wrap.prepend(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 58, 70);
    camera.lookAt(0, -14, 0); // the galaxy sits in the upper part, text below
    const { group, sun } = buildGalaxy();
    scene.add(group);
    const here = wrap.querySelector<HTMLElement>("#intro-here")!;
    const lyEl = wrap.querySelector<HTMLElement>("#intro-ly")!;
    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener("resize", onResize);

    let frame = 0;
    let leaving: { t0: number; choice: IntroChoice } | null = null;
    const v = new THREE.Vector3();
    const startPos = camera.position.clone();
    const loop = (now: number) => {
      if (!leaving) group.rotation.y = -now / 60000; // a slow turn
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
        wrap.style.opacity = String(1 - Math.max(0, (t - 0.82) / 0.18));
        if (t >= 1) {
          cancelAnimationFrame(frame);
          window.removeEventListener("resize", onResize);
          renderer.dispose();
          renderer.forceContextLoss();
          wrap.remove();
          resolve(leaving.choice);
          return;
        }
      }
      renderer.render(scene, camera);
      const sunWorld = sun.clone().applyMatrix4(group.matrixWorld);
      const ly = camera.position.distanceTo(sunWorld) * 1000;
      lyEl.textContent = ly >= 1 ? Math.round(ly).toLocaleString("ru-RU") : ly.toLocaleString("ru-RU", { maximumSignificantDigits: 2 });
      v.copy(sun).applyMatrix4(group.matrixWorld).project(camera);
      here.style.transform = `translate(${((v.x + 1) / 2) * window.innerWidth}px, ${((1 - v.y) / 2) * window.innerHeight}px)`;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    const leave = (choice: IntroChoice) => {
      if (leaving) return;
      startPos.copy(camera.position);
      leaving = { t0: performance.now(), choice };
      wrap.classList.add("leaving");
    };
    wrap.querySelector("#intro-start")!.addEventListener("click", () => leave("start"));
    wrap.querySelector("#intro-help")!.addEventListener("click", () => leave("help"));
  });
}
