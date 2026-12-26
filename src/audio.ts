// Background music (src/music.ts) and impact sounds, synthesised with Web Audio.
import { PAUSE_S, PIECES, reverbBuffer } from "./music";

const NEXT_KEY = "musicNext";

export class SpaceAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private timer = 0;
  private piece = 0;
  private bar = 0;
  private at = 0;
  enabled = localStorage.getItem("soundOn") !== "0";

  /** Must be called from a user gesture (browsers block audio until then). */
  start(): void {
    // iOS: play through the silent switch like a media app (Safari 16.4+)
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
    if (!this.ctx) this.init();
    void this.ctx!.resume();
    this.apply();
  }

  private voice: AudioBufferSourceNode | null = null;
  private asked = 0;
  private clips = new Map<string, Promise<ArrayBuffer>>();

  /** Start downloading a recorded clip early, so it is ready when its moment comes. */
  preload(url: string): void {
    if (!this.clips.has(url)) this.clips.set(url, fetch(url).then((r) => r.arrayBuffer()));
  }

  /** Play a recorded narration over lowered music; resolves when it ends (at once if sound is off). */
  async narrate(url: string): Promise<void> {
    if (!this.enabled || !this.ctx || !this.master) return;
    this.preload(url);
    const mine = ++this.asked;
    const data = await this.clips.get(url)!;
    const buffer = await this.ctx.decodeAudioData(data.slice(0));
    if (mine !== this.asked) return; // stopped or replaced while loading
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = 1.15;
    src.connect(gain).connect(this.master);
    this.duck(true);
    await new Promise<void>((done) => {
      src.onended = () => done();
      src.start();
      this.voice = src;
    });
    if (this.voice === src) this.voice = null;
    if (mine === this.asked) this.duck(false);
  }
  /** Stop the narrator. */
  hush(): void {
    this.asked++;
    this.voice?.stop();
    this.voice = null;
    this.duck(false);
  }

  /** Lower the music under a narrator, or bring it back. */
  duck(on: boolean): void {
    if (!this.ctx || !this.musicBus) return;
    this.musicBus.gain.setTargetAtTime(on ? 0.035 : 0.11, this.ctx.currentTime, 0.4);
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    localStorage.setItem("soundOn", this.enabled ? "1" : "0");
    if (this.enabled && !this.ctx) this.init();
    this.apply();
    return this.enabled;
  }

  private apply(): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(this.enabled ? 0.9 : 0, t, 0.6);
    if (this.enabled && !this.timer) {
      this.playOn();
      this.timer = window.setInterval(() => this.playOn(), 500);
    }
    if (!this.enabled && this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
  }

  private init(): void {
    const ctx = new AudioContext();
    this.ctx = ctx;
    // every visit opens with the next piece
    this.piece = (Number(localStorage.getItem(NEXT_KEY)) || 0) % PIECES.length;
    localStorage.setItem(NEXT_KEY, String((this.piece + 1) % PIECES.length));
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = reverbBuffer(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.9;
    this.reverb.connect(wet).connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.11;
    this.musicBus.connect(this.master);
    this.musicBus.connect(this.reverb);
  }

  /** Keeps a couple of seconds of music scheduled ahead; the pieces take turns with a pause between. */
  private playOn(): void {
    const now = this.ctx!.currentTime;
    if (this.at < now) this.at = now + 0.1; // just switched on, or the page was asleep
    while (this.at < now + 2.5) {
      const piece = PIECES[this.piece];
      piece.play({ ctx: this.ctx!, dry: this.musicBus!, wet: this.reverb!, level: piece.level }, this.bar, this.at);
      this.at += piece.bar;
      if (++this.bar >= piece.bars) {
        this.bar = 0;
        this.at += PAUSE_S;
        this.piece = (this.piece + 1) % PIECES.length;
      }
    }
  }

  /** A deep boom for an impact; strength 0..1 (bigger energy, longer and louder rumble). */
  impact(strength: number): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const s = Math.min(1, Math.max(0.15, strength));
    const dur = 1.5 + 3.5 * s;
    // noise through a falling low-pass: the blast and rumble
    const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(60, t + dur);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.9 * s, t + 0.03);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    noise.connect(lp).connect(ng).connect(this.master);
    ng.connect(this.reverb!);
    noise.start(t);
    // a sub-bass drop
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(25, t + dur);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.8 * s, t + 0.05);
    og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(og).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.1);
  }

  /**
   * The Big Bang. In a vacuum nothing would be heard, so this is a feeling rather than a sound:
   * a slow sub-bass swell and a soft muffled roar, with a thin high shimmer rising and fading
   * above it, like a pressure in the ears.
   */
  bang(): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dur = 7;
    // sub-bass: a deep tone that swells in and sinks
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(62, t);
    o.frequency.exponentialRampToValueAtTime(32, t + dur);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.7, t + 0.35);
    og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(og).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.1);
    // muffled roar: noise through a closing low-pass, mostly into the reverb
    const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(80, t + dur);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.35, t + 0.2);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    noise.connect(lp).connect(ng).connect(this.reverb!);
    ng.connect(this.master);
    noise.start(t);
    // high shimmer: two close, very quiet tones sweeping up and beating against each other
    for (const [f0, f1] of [[3200, 9000], [3260, 9300]]) {
      const h = ctx.createOscillator();
      h.type = "sine";
      h.frequency.setValueAtTime(f0, t);
      h.frequency.exponentialRampToValueAtTime(f1, t + 4);
      const hg = ctx.createGain();
      hg.gain.setValueAtTime(0.0001, t);
      hg.gain.exponentialRampToValueAtTime(0.018, t + 0.6);
      hg.gain.exponentialRampToValueAtTime(0.0001, t + 4.5);
      h.connect(hg).connect(this.reverb!);
      h.start(t);
      h.stop(t + 4.6);
    }
  }

  private engine: GainNode | null = null;
  private engineTone: BiquadFilterNode | null = null;
  /** Steady engine or gas noise, 0..1; call every frame, 0 to stop. */
  rumble(level: number): void {
    if (!this.ctx || !this.master) return;
    if (!this.engine) {
      if (level <= 0) return;
      const n = this.ctx.sampleRate * 2, buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = buf.getChannelData(0);
      let b = 0;
      for (let i = 0; i < n; i++) d[i] = b = b * 0.97 + (Math.random() * 2 - 1) * 0.16;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      this.engineTone = this.ctx.createBiquadFilter();
      this.engineTone.type = "lowpass";
      this.engine = this.ctx.createGain();
      this.engine.gain.value = 0;
      src.connect(this.engineTone).connect(this.engine).connect(this.master);
      src.start();
    }
    const t = this.ctx.currentTime;
    this.engine.gain.setTargetAtTime(this.enabled ? level * 0.5 : 0, t, 0.08);
    this.engineTone!.frequency.setTargetAtTime(120 + 420 * level, t, 0.1);
  }
}
