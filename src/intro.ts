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
  const gauss = () => {
    let u = 0, v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const pos: number[] = [], col: number[] = [], size: number[] = [];
  const push = (x: number, y: number, z: number, c: [number, number, number], s: number) => {
    pos.push(x, y, z);
    col.push(...c);
    size.push(s);
  };
  // central bulge and the bar (units: thousands of light-years)
  for (let k = 0; k < 18000; k++) {
    const r = Math.abs(gauss()) * 4.5;
    const a = rand() * Math.PI * 2;
    const t = 0.85 + rand() * 0.15;
    push(r * Math.cos(a), gauss() * 1.6 * Math.exp(-r / 6), r * Math.sin(a), [1.0 * t, 0.82 * t, 0.55 * t], 1.5 + rand() * 2);
  }
  const barAngle = 0.47; // ~27° to the Sun-centre line
  for (let k = 0; k < 9000; k++) {
    const along = gauss() * 9;
    const across = gauss() * 2.2;
    push(along * Math.cos(barAngle) - across * Math.sin(barAngle), gauss() * 0.8, along * Math.sin(barAngle) + across * Math.cos(barAngle), [1.0, 0.78, 0.5], 1.4 + rand() * 1.5);
  }
  // four logarithmic spiral arms, pitch ~12°: two major (Perseus, Scutum-Centaurus), two minor
  const k = Math.tan((12 * Math.PI) / 180);
  const arms = [{ start: barAngle, n: 26000 }, { start: barAngle + Math.PI, n: 26000 }, { start: barAngle + Math.PI / 2, n: 12000 }, { start: barAngle + 1.5 * Math.PI, n: 12000 }];
  for (const arm of arms) {
    for (let i = 0; i < arm.n; i++) {
      const theta = rand() * 3.2 * Math.PI;
      const r = 10 * Math.exp(k * theta);
      if (r > 52) continue;
      const a = arm.start + theta;
      const spread = 1.2 + r * 0.04;
      const x = r * Math.cos(a) + gauss() * spread, z = r * Math.sin(a) + gauss() * spread;
      const young = rand();
      const c: [number, number, number] = young > 0.985 ? [1.0, 0.45, 0.6] : young > 0.5 ? [0.65, 0.78, 1.0] : [0.92, 0.9, 1.0];
      push(x, gauss() * 0.5, z, c, young > 0.985 ? 4 : 1.2 + rand() * 1.8);
    }
  }
  // faint disc between the arms
  for (let i = 0; i < 26000; i++) {
    const r = Math.sqrt(rand()) * 50;
    const a = rand() * Math.PI * 2;
    push(r * Math.cos(a), gauss() * 0.6, r * Math.sin(a), [0.55, 0.58, 0.7], 1 + rand());
  }
  // the Sun: ~26,000 ly out, in the Orion Spur between the Sagittarius and Perseus arms
  const sunAngle = barAngle + Math.PI + 2.2;
  const sun = new THREE.Vector3(26 * Math.cos(sunAngle), 0, 26 * Math.sin(sunAngle));
  for (let i = 0; i < 2500; i++) {
    const t = gauss() * 4;
    push(sun.x + t * Math.cos(sunAngle + 1.2) + gauss() * 0.8, gauss() * 0.4, sun.z + t * Math.sin(sunAngle + 1.2) + gauss() * 0.8, [0.75, 0.85, 1.0], 1.2 + rand());
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("aSize", new THREE.Float32BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: glowTexture() }, uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) } },
    vertexShader: `attribute float aSize; varying vec3 vColor; uniform float uPixelRatio;
      void main() { vColor = color; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (230.0 / -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D uMap; varying vec3 vColor;
      void main() { float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(vColor * a * 0.5, a * 0.5); }`,
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const group = new THREE.Group();
  group.add(new THREE.Points(geo, mat));
  // a soft glow over the core
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd9a0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  core.scale.set(30, 30, 1);
  group.add(core);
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
      <div id="intro-here"><span class="ring"></span><b>You are here</b><span>Solar System</span></div>`;
    root.appendChild(wrap);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    wrap.prepend(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 48, 66);
    camera.lookAt(0, -14, 0); // the galaxy sits in the upper part, text below
    const { group, sun } = buildGalaxy();
    scene.add(group);
    const here = wrap.querySelector<HTMLElement>("#intro-here")!;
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
        const t = Math.min(1, (now - leaving.t0) / 1800);
        const ease = t * t * (3 - 2 * t);
        const target = sun.clone().applyMatrix4(group.matrixWorld);
        camera.position.lerpVectors(startPos, target.clone().add(new THREE.Vector3(0, 2, 3)), ease);
        camera.lookAt(target);
        wrap.style.opacity = String(1 - Math.max(0, (t - 0.6) / 0.4));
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
