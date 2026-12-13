// Mission "Clean up the orbit": a cleaner spacecraft chases a real dead object (Envisat, an H-IIA
// stage, a Zenit-2 stage) on its real orbit, catches it (arms, net, harpoon or magnet) and drags
// it down into the atmosphere, where both burn up. The orbits are real (CelesTrak); the cleaner and
// the timings are a model after ClearSpace-1, RemoveDEBRIS, ELSA-d and ADRAS-J.
import * as THREE from "three";
import { AU_KM, type Vec3 } from "./orbit";
import { elementsOf, type Omm, satPosition, type SatElements } from "./satellites";

const M = 1 / (AU_KM * 1000); // one metre in AU
const RE_KM = 6378.137;

export type CaptureMethod = "arms" | "net" | "harpoon" | "magnet";

export interface DerelictInfo { name: string; massT: number; size: string; story: string; model: "envisat" | "h2a" | "zenit" }
export const DERELICT_INFO: Record<number, DerelictInfo> = {
  27386: {
    name: "Спутник Envisat", massT: 8.2, size: "26 м с солнечной батареей", model: "envisat",
    story: "Спутник Европейского космического агентства для наблюдения Земли. Замолчал в 2012 году и с тех пор медленно кувыркается. Самый тяжёлый «мёртвый» спутник: 8 тонн, размером с автобус. Сам он упадёт лет через 150.",
  },
  33500: {
    name: "Ступень ракеты H-IIA", massT: 3, size: "11 × 4 м", model: "h2a",
    story: "Вторая ступень японской ракеты, летает с 2009 года. В 2024 году аппарат ADRAS-J компании Astroscale подлетел к ней на 15 метров и снял её на видео — первая встреча с мусором вблизи.",
  },
  22220: {
    name: "Ступень «Зенит-2»", massT: 9, size: "11,5 × 3,9 м", model: "zenit",
    story: "Вторая ступень советской ракеты «Зенит-2», 9 тонн. На высоте около 840 км таких летает почти два десятка: столкновение двух из них дало бы тысячи новых обломков.",
  },
};

export const METHODS: Record<CaptureMethod, { name: string; story: string; works: boolean }> = {
  arms: { name: "Руки-захваты", works: true, story: "Четыре манипулятора обхватывают объект, как пальцы. Так задумана миссия ClearSpace-1 Европейского космического агентства." },
  net: { name: "Сеть", works: true, story: "Уборщик выстреливает сетью, она обволакивает объект, и его тянут на тросе. Британский аппарат RemoveDEBRIS поймал так мишень в 2018 году." },
  harpoon: { name: "Гарпун", works: true, story: "Гарпун пробивает обшивку и держит объект на тросе. RemoveDEBRIS испытал его в 2018 году на мишени на штанге." },
  magnet: { name: "Магнит", works: false, story: "Магнит притягивает стыковочную пластину. Аппарат ELSA-d проверил это в 2021 году — но пластину ставят на спутник заранее, ещё на Земле." },
};

// ---------- models (metres) ----------

function mat(color: number, metal = 0.4, rough = 0.6, emissive = 0x000000): THREE.MeshStandardMaterial {
  // earthshine: faces turned away from the Sun still get a little light from the bright Earth below
  const e = new THREE.Color(emissive).add(new THREE.Color(color).multiplyScalar(0.12));
  return new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, emissive: e });
}

function envisatModel(): THREE.Group {
  const g = new THREE.Group();
  const bus = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.6, 10), mat(0xd4b25a, 0.8, 0.35, 0x1a1408));
  g.add(bus);
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3), mat(0x999999));
  boom.rotation.z = Math.PI / 2;
  boom.position.set(2.9, 0, -3);
  g.add(boom);
  const array = new THREE.Mesh(new THREE.BoxGeometry(14, 0.06, 5), mat(0x1c2c5a, 0.3, 0.35, 0x050a18));
  array.position.set(11.3, 0, -3);
  g.add(array);
  const asar = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.3, 10), mat(0xe8e8e8, 0.2, 0.7));
  asar.position.set(-1.5, -0.4, 0);
  g.add(asar);
  return g;
}

function stageModel(len: number, dia: number, body: number, band: number): THREE.Group {
  const g = new THREE.Group();
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(dia / 2, dia / 2, len * 0.8, 32), mat(body, 0.2, 0.7));
  g.add(tank);
  for (const y of [-0.25, 0.1, 0.35]) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(dia / 2 + 0.02, dia / 2 + 0.02, len * 0.05, 32), mat(band, 0.5, 0.5));
    ring.position.y = y * len;
    g.add(ring);
  }
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(dia / 2, dia * 0.42, len * 0.12, 32, 1, true), mat(0x555a60, 0.6, 0.5));
  skirt.position.y = -len * 0.46;
  g.add(skirt);
  const nozzle = new THREE.Mesh(new THREE.ConeGeometry(dia * 0.22, len * 0.16, 24, 1, true), mat(0x2a2a2a, 0.8, 0.4));
  nozzle.position.y = -len * 0.56;
  g.add(nozzle);
  g.rotation.x = Math.PI / 2;
  const holder = new THREE.Group();
  holder.add(g);
  return holder;
}

interface Cleaner { group: THREE.Group; arms: THREE.Object3D[]; plume: THREE.Sprite; beacon: THREE.Sprite }

function cleanerModel(glow: THREE.Texture): Cleaner {
  const group = new THREE.Group();
  const bus = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.8), mat(0xc8ccd2, 0.85, 0.3, 0x121418));
  group.add(bus);
  for (const s of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.05, 1.3), mat(0x1f3a78, 0.3, 0.35, 0x050a18));
    wing.position.set(s * 2.6, 0, 0);
    group.add(wing);
  }
  // four arms at the front (+z), hinged at their base
  const arms: THREE.Object3D[] = [];
  for (let k = 0; k < 4; k++) {
    const hinge = new THREE.Group();
    const a = (k * Math.PI) / 2;
    hinge.position.set(Math.cos(a) * 0.75, Math.sin(a) * 0.75, 0.9);
    hinge.rotation.z = a;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 2.4), mat(0xe9ecef, 0.6, 0.4));
    arm.position.z = 1.2;
    const pivot = new THREE.Group();
    pivot.add(arm);
    pivot.rotation.y = 0.6; // open
    hinge.add(pivot);
    group.add(hinge);
    arms.push(pivot);
  }
  const plume = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0x9fd0ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  plume.position.z = 2.2;
  plume.scale.set(2.5, 2.5, 1);
  group.add(plume);
  const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffe9a8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  group.add(beacon);
  return { group, arms, plume, beacon };
}

// ---------- the mission ----------

export interface CleanupFrame {
  /** World position the camera should look at. */
  look: THREE.Vector3;
  /** Suggested camera distance, AU. */
  dist: number;
  phase: "approach" | "capture" | "deorbit" | "reentry" | "done";
  text: string;
  progress: number; // 0..1 over the whole mission
  /** A good direction to look from (world, unit): beside and a little above, slightly behind. */
  viewDir: THREE.Vector3;
  /** Orientation of the orbit frame (along-track, up, cross-track): the camera turns with it. */
  frame: THREE.Quaternion;
  altKm: number;
  sepM: number;
}

const PHASES = [
  { id: "approach", dur: 9 },
  { id: "capture", dur: 5 },
  { id: "deorbit", dur: 10 },
  { id: "reentry", dur: 7 },
] as const;

export class CleanupMission {
  readonly group = new THREE.Group();
  readonly info: DerelictInfo;
  readonly works: boolean;
  readonly jdStart: number;
  jd: number;
  private t = 0;
  private els: SatElements;
  private target: THREE.Group;
  private cleaner: Cleaner;
  private net: THREE.Mesh | null = null;
  private tether: THREE.Line;
  private heat: THREE.Sprite;
  private trail: THREE.Mesh;
  private sparks: THREE.Points;
  private sparkVel: Float32Array;
  private spin = new THREE.Vector3(0.21, 0.13, 0.05); // rad/s: dead satellites tumble

  constructor(
    omm: Omm,
    readonly method: CaptureMethod,
    jd: number,
    private earthWorld: (jd: number) => THREE.Vector3,
    private toWorldDir: (v: Vec3, out: THREE.Vector3) => THREE.Vector3,
    glow: THREE.Texture,
  ) {
    this.info = DERELICT_INFO[omm.NORAD_CAT_ID];
    this.works = METHODS[method].works;
    this.els = elementsOf(omm);
    // start where the target is over the day side, so it is sunlit and the camera can see it
    let start = jd;
    for (let m = 0; m < 200; m++) {
      const t = jd + m / 1440;
      const r = this.toWorldDir(satPosition(this.els, t), new THREE.Vector3()).normalize();
      const sun = this.earthWorld(t).negate().normalize();
      if (r.dot(sun) > 0.55) { start = t; break; }
    }
    this.jdStart = start;
    this.jd = start;
    this.target = this.info.model === "envisat" ? envisatModel()
      : this.info.model === "h2a" ? stageModel(11, 4, 0xd9cbb4, 0xc9762e)
      : stageModel(11.5, 3.9, 0xdfe2e4, 0x8d949c);
    this.group.add(this.target);
    this.cleaner = cleanerModel(glow);
    this.group.add(this.cleaner.group);
    this.tether = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0 }));
    this.group.add(this.tether);
    if (method === "net") {
      this.net = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffe08a, wireframe: true, transparent: true, opacity: 0 }));
      this.group.add(this.net);
    }
    this.heat = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xff8a3a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.group.add(this.heat);
    // the glowing wake behind the pair as it plunges in: a long cone pointing back along the path
    this.trail = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.trail.rotation.z = Math.PI / 2; // apex toward -x (behind)
    this.group.add(this.trail);
    // burning fragments for the end
    const n = 220;
    const pos = new Float32Array(n * 3);
    this.sparkVel = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(4 + Math.random() * 14);
      this.sparkVel.set([v.x, v.y, v.z], k * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.sparks = new THREE.Points(geo, new THREE.PointsMaterial({ map: glow, color: 0xffb060, size: 3, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.group.add(this.sparks);
    // the whole mission is drawn in metres around the target; the group carries the scale
    this.group.scale.setScalar(M);
  }

  get totalSeconds(): number {
    return PHASES.reduce((a, p) => a + p.dur, 0);
  }

  /** Advance by dt real seconds. */
  step(dt: number): CleanupFrame {
    this.t += dt;
    let t = this.t;
    let k = 0;
    while (k < PHASES.length && t > PHASES[k].dur) { t -= PHASES[k].dur; k++; }
    const failed = !this.works && k >= 2; // the magnet cannot hold: the mission ends after the attempt
    const phase = failed || k >= PHASES.length ? "done" : PHASES[k].id;
    const u = phase === "done" ? 1 : Math.min(1, t / PHASES[k].dur);
    const ease = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;

    // mission clock: real time while chasing and catching, faster on the way down
    const rate = phase === "deorbit" ? 900 : phase === "reentry" ? 120 : 1;
    if (phase !== "done") this.jd += (dt * rate) / 86400;

    // where the target is, and its local frame (radial, along-track, cross-track)
    const p = satPosition(this.els, this.jd);
    const p2 = satPosition(this.els, this.jd + 1 / 86400);
    const R = this.toWorldDir(p, new THREE.Vector3()).normalize();
    const V = this.toWorldDir([p2[0] - p[0], p2[1] - p[1], p2[2] - p[2]], new THREE.Vector3()).normalize();
    const N = new THREE.Vector3().crossVectors(V, R).normalize(); // x = V, y = R, z = V × R: right-handed
    const r0Km = Math.hypot(...p) * AU_KM;

    // altitude: the real orbit until the burn, then down to the atmosphere
    let rKm = r0Km;
    if (phase === "deorbit") rKm = r0Km + (RE_KM + 120 - r0Km) * ease;
    if (phase === "reentry") rKm = RE_KM + 120 - 75 * u;
    const earth = this.earthWorld(this.jd);
    const centre = earth.clone().addScaledVector(R, rKm / AU_KM);
    this.group.position.copy(centre);

    // orient the group: local x = along-track, y = radial (up), z = cross-track
    const basis = new THREE.Matrix4().makeBasis(V, R, N);
    this.group.quaternion.setFromRotationMatrix(basis);

    // target tumbles until it is caught
    const caught = this.works && (phase === "deorbit" || phase === "reentry" || (phase === "capture" && u > 0.55));
    if (!caught) {
      this.target.rotation.x += this.spin.x * dt;
      this.target.rotation.y += this.spin.y * dt;
      this.target.rotation.z += this.spin.z * dt;
    }

    // cleaner: behind and below, closing in; it faces the target (+z of the cleaner toward it)
    let sep = 0;
    const c = this.cleaner;
    if (phase === "approach") {
      sep = 3000 * (1 - ease) + 28 * ease;
      c.group.position.set(-sep, -0.05 * sep, 0);
    } else if (phase === "capture") {
      const close = this.method === "arms" || this.method === "magnet" ? 9 : 26;
      sep = 28 + (close - 28) * Math.min(1, u * 1.6);
      c.group.position.set(-sep, 0, 0);
    } else if (phase === "deorbit" || phase === "reentry") {
      sep = this.method === "arms" ? 9 : 26;
      c.group.position.set(-sep, 0, 0);
    }
    c.group.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));

    // capture visuals
    const armClose = this.method === "arms" && phase !== "approach" ? Math.min(1, (phase === "capture" ? u : 1) * 1.4) : 0;
    for (const a of c.arms) a.rotation.y = 0.6 - 0.75 * armClose;
    const line = this.tether.geometry.attributes.position as THREE.BufferAttribute;
    const tethered = (this.method === "net" || this.method === "harpoon") && (phase === "capture" && u > 0.35 || phase === "deorbit" || phase === "reentry");
    (this.tether.material as THREE.LineBasicMaterial).opacity = tethered ? 0.9 : 0;
    line.setXYZ(0, c.group.position.x + 1, 0, 0);
    line.setXYZ(1, this.method === "net" ? -5 : -1, 0, 0);
    line.needsUpdate = true;
    if (this.net) {
      const m = this.net.material as THREE.MeshBasicMaterial;
      if (phase === "capture") {
        const fly = Math.min(1, u / 0.35);
        this.net.position.set(c.group.position.x * (1 - fly), 0, 0);
        this.net.scale.setScalar(1 + 6 * fly);
        m.opacity = 0.8;
      } else if (phase === "deorbit" || phase === "reentry") {
        this.net.position.set(0, 0, 0);
        this.net.scale.setScalar(7);
        m.opacity = phase === "reentry" ? 0.8 * (1 - u) : 0.8;
      } else m.opacity = 0;
    }

    // braking burn: the plume points along the flight direction
    const burning = phase === "deorbit" && u < 0.7;
    (c.plume.material as THREE.SpriteMaterial).opacity = burning ? 0.8 + 0.2 * Math.sin(this.t * 40) : 0;
    c.plume.scale.setScalar(burning ? 4 + Math.random() : 1);

    // re-entry: a growing fireball, then pieces scattering and fading
    const hm = this.heat.material as THREE.SpriteMaterial;
    if (phase === "reentry") {
      hm.opacity = Math.min(1, u * 2.5) * (u > 0.8 ? (1 - u) / 0.2 : 1);
      this.heat.scale.setScalar(30 + 140 * u);
      this.heat.position.set(-8 * u, 0, 0);
      const len = 40 + 520 * u;
      this.trail.scale.set(6 + 16 * u, len, 6 + 16 * u);
      this.trail.position.set(-len / 2, 0, 0);
      (this.trail.material as THREE.MeshBasicMaterial).opacity = Math.min(0.45, u * 1.2) * (u > 0.8 ? (1 - u) / 0.2 : 1);
      const fade = u > 0.6 ? Math.max(0, 1 - (u - 0.6) / 0.25) : 1;
      this.target.visible = fade > 0;
      c.group.visible = fade > 0;
      const sm = this.sparks.material as THREE.PointsMaterial;
      if (u > 0.55) {
        const s = (u - 0.55) * 7;
        const pos = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) pos.setXYZ(i, this.sparkVel[i * 3] * s - 30 * s, this.sparkVel[i * 3 + 1] * s, this.sparkVel[i * 3 + 2] * s);
        pos.needsUpdate = true;
        sm.opacity = Math.max(0, 1 - (u - 0.55) / 0.45);
      }
      this.target.traverse((o) => {
        if (o instanceof THREE.Mesh) (o.material as THREE.MeshStandardMaterial).emissive.setRGB(0.9 * u, 0.35 * u, 0.08 * u);
      });
    } else {
      hm.opacity = 0;
      (this.trail.material as THREE.MeshBasicMaterial).opacity = 0;
    }

    const altKm = rKm - RE_KM;
    const camDist = (phase === "approach" ? 70 + Math.min(sep, 400) * 0.25 : phase === "capture" ? 55 : phase === "deorbit" ? 70 + 230 * ease : 700) * M;
    // a blinking beacon on the cleaner while it is far
    (c.beacon.material as THREE.SpriteMaterial).opacity = phase === "approach" && sep > 60 ? 0.5 + 0.5 * Math.sin(this.t * 6) : 0;
    c.beacon.scale.setScalar(Math.max(2, sep * 0.012));
    const done = phase === "done";
    const progressT = PHASES.reduce((a, ph, i) => a + (i < k ? ph.dur : i === k ? t : 0), 0);
    return {
      look: centre, dist: camDist, frame: this.group.quaternion.clone(),
      // from the sunlit side, a little aside and behind: the lit faces turn to the camera
      viewDir: earth.clone().negate().normalize().multiplyScalar(0.7).addScaledVector(N, 0.45).addScaledVector(V, -0.35).addScaledVector(R, 0.25).normalize(), phase: done ? "done" : phase, sepM: sep, altKm,
      progress: done ? 1 : progressT / this.totalSeconds,
      text: this.caption(phase, sep, altKm),
    };
  }

  private caption(phase: CleanupFrame["phase"], sep: number, altKm: number): string {
    const km = (x: number) => (x >= 1000 ? `${(x / 1000).toFixed(1).replace(".", ",")} км` : `${Math.round(x)} м`);
    switch (phase) {
      case "approach":
        return `Сближение: уборщик догоняет цель по той же орбите. До цели ${km(sep)}. Скорость обоих — около 7,5 км/с, но друг относительно друга они двигаются медленно.`;
      case "capture":
        if (!this.works) return "Магнит включён… но притянуть нечего: у старого спутника нет стыковочной пластины.";
        return this.method === "arms" ? "Захват: уборщик подстраивается под кувыркание цели и смыкает руки."
          : this.method === "net" ? "Выстрел сетью: она раскрывается и обволакивает цель, трос натягивается."
          : "Выстрел гарпуном: он пробивает обшивку, цель на тросе.";
      case "deorbit":
        return `Торможение: двигатель уборщика гасит скорость, и связка снижается. Высота ${Math.round(altKm)} км. Время ускорено.`;
      case "reentry":
        return `Вход в атмосферу над пустынной частью Тихого океана. Высота ${Math.round(altKm)} км: воздух раскаляется, и связка сгорает.`;
      default:
        return this.works ? "Готово: объект сгорел в атмосфере." : "Захват не удался.";
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Line || o instanceof THREE.Sprite) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
  }
}
