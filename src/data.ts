// Loading of the static data files produced by data/fetch_data.py.

export interface Meta {
  refJd: number;
  count: number;
  stride: number;
  updated: string;
  source: string;
}

export interface SentryEntry {
  ip: number; // cumulative impact probability
  ps: number; // Palermo scale
  ts: number; // Torino scale (max)
  range: string; // years of possible impacts
}

export interface NeoInfo {
  name: string[];
  pdes: string[];
  diameter: (number | null)[];
  albedo: (number | null)[];
  moid: (number | null)[];
  cls: string[];
  sentry: Record<string, SentryEntry>;
  spec?: (string | null)[]; // spectral class, when observed
}

export interface Approach {
  des: string;
  name: string;
  jd: number;
  date: string;
  dist: number; // AU
  vRel: number; // km/s
  h: number | null;
  diameter: number | null;
}

export interface SpacecraftData {
  id: string;
  name: string;
  horizonsId: string;
  samples: number[][]; // [jd, x, y, z] geocentric ecliptic AU
}

export interface MoonData {
  id: string;
  parent: string; // planet id
  radiusKm: number;
  a: number; e: number; i: number; node: number; peri: number; m0: number;
  n: number; // mean motion, rad/day
  epoch: number;
}

export interface VirtualImpactor {
  jd: number;
  date: string;
  ip: number; // probability
  energy: number; // Mt TNT
  ps: number;
  ts: number;
}

export interface ImpactObject {
  des: string;
  name: string;
  vInf: number | null;
  vImp: number | null; // km/s
  diameter: number | null; // km
  mass: number | null;
  ipTotal: number | null;
  psCum: number | null;
  nImp: number;
  lastObs: string | null;
  vis: VirtualImpactor[];
}

export interface Fireball {
  date: string; // UTC
  lat: number;
  lon: number; // east positive
  alt: number | null; // km
  vel: number | null; // km/s
  energyKt: number | null; // estimated impact energy
}

export interface RealImpact {
  des: string;
  track: number[][]; // [jdUtc, x, y, z] geocentric ecliptic AU, ends at impact
  fireball: Fireball | null;
  h: number | null;
}

export interface DeepProbe {
  id: string;
  name: string;
  samples: number[][]; // [jd, x, y, z] heliocentric ecliptic AU
}

export interface FarSet {
  elems: Float32Array;
  names: string[];
}

/** Main belt and outer Solar System, loaded after the start so the first view is quick. */
export async function loadFar(file: "outer" | "belt"): Promise<FarSet | null> {
  try {
    const [bin, info] = await Promise.all([
      fetch(`${base}${file}.bin`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))),
      json<{ name: string[] }>(`${file}_info.json`),
    ]);
    return { elems: new Float32Array(bin), names: info.name };
  } catch {
    return null;
  }
}

/** The whole main belt (~1.5 million objects, ~49 MB), without names. */
export async function loadBeltFull(onProgress: (share: number) => void): Promise<Float32Array> {
  const res = await fetch(`${base}belt_full.bin`);
  if (!res.ok || !res.body) throw new Error(`belt_full.bin: HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length") ?? 0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (total) onProgress(got / total);
  }
  const all = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  return new Float32Array(all.buffer);
}

export interface MissionCraft {
  id: string;
  name: string;
  center: "mars" | "jupiter" | "moon" | "sun";
  samples: number[][]; // [jd, x, y, z] relative to the centre, ecliptic AU
}

/** Satellites and debris (CelesTrak), loaded after the start. */
export async function loadDebris(): Promise<Record<string, unknown[]> | null> {
  try {
    return await json<Record<string, unknown[]>>("debris.json");
  } catch {
    return null;
  }
}

export interface AppData {
  meta: Meta;
  elems: Float32Array;
  info: NeoInfo;
  approaches: Approach[];
  spacecraft: SpacecraftData[];
  stars: number[][];
  moons: MoonData[];
  impacts: ImpactObject[];
  realImpacts: RealImpact[];
  chelyabinsk: Fireball | null;
  deepSpace: DeepProbe[];
  missionCraft: MissionCraft[];
}

const base = `${import.meta.env.BASE_URL}data/`;

async function json<T>(file: string): Promise<T> {
  const res = await fetch(base + file);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export async function loadData(): Promise<AppData> {
  const [meta, info, approaches, spacecraft, stars, moons, impacts, realImpacts, chelyabinsk, deepSpace, missionCraft, bin] = await Promise.all([
    json<Meta>("meta.json"),
    json<NeoInfo>("neo_info.json"),
    json<Approach[]>("approaches.json"),
    json<SpacecraftData[]>("spacecraft.json").catch(() => []),
    json<number[][]>("sky_stars.json").catch(() => []),
    json<MoonData[]>("moons.json").catch(() => []),
    json<ImpactObject[]>("impacts.json").catch(() => []),
    json<RealImpact[]>("real_impacts.json").catch(() => []),
    json<Fireball>("chelyabinsk_fireball.json").catch(() => null),
    json<DeepProbe[]>("deep_space.json").catch(() => []),
    json<MissionCraft[]>("mission_craft.json").catch(() => []),
    fetch(base + "neo.bin").then((r) => {
      if (!r.ok) throw new Error(`neo.bin: HTTP ${r.status}`);
      return r.arrayBuffer();
    }),
  ]);
  return { meta, info, approaches, spacecraft, stars, moons, impacts, realImpacts, chelyabinsk, deepSpace, missionCraft, elems: new Float32Array(bin) };
}
