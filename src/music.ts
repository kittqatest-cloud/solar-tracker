// Four quiet pieces that take turns, all written for this app and played by a small synthesiser:
// no recordings, so nothing to download and no one's rights to ask for.

/** Where a piece plays: `dry` is heard as it is and through the reverb, `wet` through the reverb only. */
export interface Stage { ctx: BaseAudioContext; dry: AudioNode; wet: AudioNode; level: number }
export interface Piece {
  name: string;
  bars: number;
  /** Length of a bar, seconds. */
  bar: number;
  /** Evens out the loudness between the pieces. */
  level: number;
  /** Schedules one bar starting at time `t`. */
  play(s: Stage, bar: number, t: number): void;
}

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "F#4" -> Hz. */
export function hz(note: string): number {
  const m = /^([A-G])([#b]?)(\d)$/.exec(note);
  if (!m) throw new Error(`not a note: ${note}`);
  const midi = STEPS[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + 12 * (Number(m[3]) + 1);
  return 440 * 2 ** ((midi - 69) / 12);
}
const chord = (names: string) => names.split(" ").map(hz);

/** One oscillator with an envelope: rises over `up`, holds until `hold`, dies away with time constant `fall`. */
function tone(s: Stage, out: AudioNode, type: OscillatorType, f: number, t: number, level: number, up: number, hold: number, fall: number, detune = 0): OscillatorNode {
  const o = s.ctx.createOscillator(), g = s.ctx.createGain();
  o.type = type;
  o.frequency.value = f;
  o.detune.value = detune;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level * s.level, t + up);
  g.gain.setTargetAtTime(0, t + Math.max(up, hold), fall);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + Math.max(up, hold) + fall * 6);
  return o;
}
function dark(s: Stage, cutoff: number): BiquadFilterNode {
  const lp = s.ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = cutoff;
  lp.connect(s.dry);
  return lp;
}

/** Felt piano: a soft hammer and a few harmonics that die away faster the higher they are. */
function piano(s: Stage, f: number, t: number, level: number): void {
  const out = dark(s, Math.min(4200, f * 5 + 500)), long = Math.min(2.2, 420 / f + 0.5);
  tone(s, out, "sine", f, t, level, 0.012, 0, long);
  tone(s, out, "sine", f * 2.001, t, level * 0.32, 0.008, 0, long * 0.55);
  tone(s, out, "sine", f * 3.003, t, level * 0.1, 0.006, 0, long * 0.3);
}
/** Music box: a clear tone with a short metallic ring on top. */
function bell(s: Stage, f: number, t: number, level: number): void {
  tone(s, s.dry, "sine", f, t, level, 0.006, 0, 0.9);
  tone(s, s.dry, "sine", f * 2.76, t, level * 0.16, 0.004, 0, 0.16);
  tone(s, s.wet, "sine", f * 2, t, level * 0.12, 0.006, 0, 0.5);
}
/** A choir of slow strings. */
function strings(s: Stage, notes: number[], t: number, length: number, level: number, cutoff = 850): void {
  const out = dark(s, cutoff);
  for (const f of notes) for (const d of [-7, 6]) tone(s, out, "sawtooth", f, t, level * 0.3, length * 0.4, length * 0.9, length * 0.22, d);
}
/** A lonely singing voice, somewhere between a theremin and a flute. */
function voice(s: Stage, f: number, t: number, length: number, level: number): void {
  const o = tone(s, dark(s, 2400), "triangle", f, t, level, Math.min(0.5, length * 0.3), length * 0.85, 0.35);
  const lfo = s.ctx.createOscillator(), depth = s.ctx.createGain();
  lfo.frequency.value = 4.6;
  depth.gain.setValueAtTime(0, t);
  depth.gain.linearRampToValueAtTime(f * 0.007, t + Math.min(1.2, length)); // the vibrato comes in late
  lfo.connect(depth).connect(o.frequency);
  lfo.start(t);
  lfo.stop(t + length + 2.5);
}

/** A tune, bar by bar: "note:beats ...", "-" is a rest. */
type Tune = string[];
function sing(tune: Tune, bar: number, t: number, beat: number, note: (f: number, t: number, length: number) => void): void {
  let at = 0;
  for (const word of tune[bar % tune.length].split(" ")) {
    const [name, beats] = word.split(":"), n = Number(beats);
    if (name !== "-") note(hz(name), t + at * beat, n * beat);
    at += n;
  }
}

// ---------- 1. Drift: wide slow chords and distant chimes ----------
const DRIFT = [
  [73.42, 146.83, 220.0, 277.18, 329.63], // Dmaj9, Bm9, Gmaj7(#11), Aadd9 over low roots
  [61.74, 123.47, 185.0, 220.0, 277.18],
  [49.0, 98.0, 146.83, 185.0, 277.18],
  [55.0, 110.0, 164.81, 246.94, 329.63],
];
const CHIMES = [587.33, 659.25, 739.99, 880.0, 987.77, 1108.73];
const drift: Piece = {
  name: "Drift", bars: 12, bar: 11, level: 1,
  play(s, bar, t) {
    const out = dark(s, 900);
    for (const f of DRIFT[bar % 4]) for (const d of [-6, 5]) tone(s, out, f < 100 ? "sine" : "triangle", f, t, f < 100 ? 0.5 : 0.22, 4.5, 9, 2.2, d);
    for (let i = 0; i < 3; i++) if (Math.random() > 0.35) tone(s, s.wet, "sine", CHIMES[Math.floor(Math.random() * CHIMES.length)], t + 2 + Math.random() * 8, 0.09, 0.02, 0, 0.7);
  },
};

// ---------- 2. Orbits: a turning piano figure under a simple tune ----------
const ORBIT_BASS = ["D2", "C#2", "B1", "G1", "F#1", "E1", "G1", "A1"].map(hz);
const ORBIT_TURN = ["A3 D4 E4 F#4", "A3 C#4 E4 A4", "F#3 B3 D4 F#4", "G3 B3 D4 A4", "A3 D4 F#4 A4", "G3 B3 E4 F#4", "G3 B3 D4 F#4", "A3 D4 E4 G4"].map(chord);
const ORBIT_TUNE: Tune = ["F#5:2 E5:1 D5:1", "C#5:3 A4:1", "B4:2 D5:2", "A4:4", "D5:2 F#5:1 A5:1", "G5:3 F#5:1", "E5:2 D5:1 B4:1", "E5:4",
  "F#5:2 A5:2", "E5:3 C#5:1", "D5:1 C#5:1 B4:2", "D5:3 A4:1", "A5:2 F#5:2", "G5:1 F#5:1 E5:2", "D5:2 B4:2", "A4:4"];
const orbits: Piece = {
  name: "Orbits", bars: 34, bar: 10 / 3, level: 1.15,
  play(s, bar, t) {
    const k = bar % 8, beat = this.bar / 4, notes = ORBIT_TURN[k];
    if (bar >= 32) { // home at last
      if (bar === 32) { strings(s, chord("D3 A3 F#4"), t, 5, 0.12); chord("D2 A2 D4 F#4 A4 D5").forEach((f, i) => piano(s, f, t + i * 0.14, 0.4)); }
      return;
    }
    piano(s, ORBIT_BASS[k] * 2, t, 0.5);
    [0, 1, 2, 3, 2, 1, 3, 2].forEach((n, i) => piano(s, notes[n], t + (i + 0.03 * Math.random()) * beat / 2, (i % 4 ? 0.2 : 0.28) * (0.85 + 0.3 * Math.random())));
    if (bar >= 8) sing(ORBIT_TUNE, bar - 8, t, beat, (f, at) => piano(s, f, at, 0.42));
    if (bar >= 16) strings(s, [ORBIT_BASS[k] * 2, notes[0], notes[2]], t, this.bar, 0.11);
  },
};

// ---------- 3. Saturn's lullaby: a music box in three-four time ----------
const LULL_BASS = ["G2", "F#2", "E2", "B2", "C3", "B2", "A2", "D3", "G2", "F#2", "E2", "B2", "C3", "C3", "D3", "G2"].map(hz);
const LULL_CHORDS = ["B3 D4", "A3 D4", "G3 B3", "F#3 D4", "G3 E4", "G3 D4", "A3 E4", "A3 F#4", "B3 D4", "A3 D4", "G3 B3", "F#3 D4", "G3 E4", "G3 Eb4", "A3 C4", "B3 D4"].map(chord);
const LULL_TUNE: Tune = ["D5:1 G5:1 B5:1", "A5:2 F#5:1", "G5:1 B5:1 E6:1", "D6:3", "C6:1 B5:1 A5:1", "B5:2 G5:1", "A5:1 C6:1 E5:1", "F#5:3",
  "D5:1 G5:1 B5:1", "A5:2 D6:1", "E6:1 D6:1 B5:1", "F#5:3", "E5:1 G5:1 C6:1", "C6:1 G5:1 Eb5:1", "D5:1 F#5:1 A5:1", "G5:3"];
const lullaby: Piece = {
  name: "Saturn's lullaby", bars: 48, bar: 3.1, level: 1.35,
  play(s, bar, t) {
    const k = bar % 16, verse = bar >> 4, beat = this.bar / 3 * (bar >= 46 ? 1.12 : 1); // slows down at the end
    piano(s, LULL_BASS[k], t, 0.42);
    for (const b of [1, 2]) for (const f of LULL_CHORDS[k]) piano(s, f, t + b * beat, 0.15);
    sing(LULL_TUNE, k, t, beat, (f, at) => { if (verse === 1) piano(s, f / 2, at, 0.4); bell(s, f, at, verse === 1 ? 0.13 : 0.24); });
    if (verse > 0) strings(s, [LULL_BASS[k] * 2, ...LULL_CHORDS[k]], t, this.bar, verse === 1 ? 0.12 : 0.08, 700);
  },
};

// ---------- 4. Nebula: low strings and one voice ----------
const NEB_CHORDS = ["A2 E3 B3 C4", "F2 C3 A3 E4", "E2 C3 G3 E4", "G2 D3 B3 E4", "D2 A2 F3 E4", "C2 C3 A3 E4", "F2 C3 A3 B3", "E2 B2 A3 B3"].map(chord);
const NEB_TUNE: Tune = ["E5:3 D5:1", "C5:4", "G5:3 E5:1", "D5:4", "F5:2 E5:2", "C5:3 B4:1", "B4:2 A4:2", "B4:4",
  "A4:1 B4:1 C5:2", "E5:4", "G5:2 A5:2", "D5:3 -:1", "F5:1 E5:1 D5:2", "E5:3 C5:1", "A4:4", "-:4"];
const nebula: Piece = {
  name: "Nebula", bars: 25, bar: 4.8, level: 1.6,
  play(s, bar, t) {
    if (bar === 24) { strings(s, chord("A2 E3 A3 E4"), t, 6, 0.26); return; }
    const notes = NEB_CHORDS[bar % 8], beat = this.bar / 4;
    strings(s, notes, t, this.bar * 1.15, 0.26, 620 + 380 * Math.sin((bar / 24) * Math.PI));
    tone(s, s.dry, "sine", notes[0], t, 0.35, 0.6, 2.4, 1.2);
    if (bar >= 6 && bar < 22) sing(NEB_TUNE, bar - 6 < 2 ? 14 + (bar - 6) : bar - 8, t, beat, (f, at, n) => voice(s, f, at, n, 0.2));
    if (bar % 2) for (let i = 0; i < 4; i++) bell(s, notes[1 + (i % 3)] * 4, t + (i + 0.5) * beat, 0.035);
  },
};

/** For the tests: each tune with the beats every bar of it must fill. */
export const TUNES: [Tune, number][] = [[ORBIT_TUNE, 4], [LULL_TUNE, 3], [NEB_TUNE, 4]];

export const PIECES: Piece[] = [drift, orbits, lullaby, nebula];
/** Silence between two pieces, long enough for the last notes to fade. */
export const PAUSE_S = 6;

/** The long, soft reverb everything goes through: decaying noise. */
export function reverbBuffer(ctx: BaseAudioContext): AudioBuffer {
  const len = ctx.sampleRate * 5, ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  }
  return ir;
}
