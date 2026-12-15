// All sounds are made in code with Web Audio: coin blips that climb a scale in a combo, the
// bot's softer blip, a bump, win / lose jingles and a simple synthwave loop (Am - F - C - G).

export class Audio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicGain!: GainNode;
  private noise!: AudioBuffer;
  private nextBeat = 0;
  private beat = 0;
  private musicOn = true;
  private intense = false;
  volume = 0.8;
  musicVolume = 0.45;

  /** Must run from a tap (browsers start audio only after a user gesture). */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicVolume * 0.5;
      this.musicGain.connect(this.master);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.nextBeat = this.ctx.currentTime + 0.1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolumes(volume: number, music: boolean, musicVolume: number): void {
    this.volume = volume;
    this.musicVolume = musicVolume;
    this.musicOn = music;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.05);
    this.musicGain.gain.setTargetAtTime(music ? musicVolume * 0.5 : 0, this.ctx.currentTime, 0.1);
  }

  setIntense(on: boolean): void {
    this.intense = on;
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, gain: number, dest?: AudioNode, slide = 0): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(dest ?? this.master);
    o.start(at);
    o.stop(at + dur + 0.02);
  }

  private hiss(at: number, dur: number, gain: number, freq: number, dest?: AudioNode, q = 0.8): void {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f).connect(g).connect(dest ?? this.master);
    s.start(at, Math.random() * 0.5);
    s.stop(at + dur + 0.02);
  }

  /** combo 0, 1, 2 ... climbs a major scale. */
  coin(combo: number): void {
    if (!this.ctx) return;
    const scale = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19];
    const semi = scale[Math.min(combo, scale.length - 1)];
    const f = 880 * Math.pow(2, semi / 12);
    const t = this.ctx.currentTime;
    this.tone(f, t, 0.09, 'square', 0.12);
    this.tone(f * 1.5, t + 0.045, 0.12, 'triangle', 0.14);
  }

  botCoin(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(392, t, 0.08, 'triangle', 0.07);
  }

  bump(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(140, t, 0.22, 'sine', 0.5, undefined, 0.4);
    this.hiss(t, 0.18, 0.5, 900);
    this.tone(420, t, 0.06, 'square', 0.08, undefined, 0.6);
  }

  turn(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(1300, t, 0.035, 'square', 0.04);
  }

  go(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, t + i * 0.06, 0.14, 'square', 0.08));
  }

  win(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(f, t + i * 0.1, 0.24, 'square', 0.1));
    [262, 330, 392].forEach((f) => this.tone(f, t + 0.6, 0.9, 'sawtooth', 0.05));
  }

  lose(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [392, 349, 311, 262].forEach((f, i) => this.tone(f, t + i * 0.18, 0.3, 'triangle', 0.14));
  }

  /** Schedules the music a little ahead; call every frame. */
  tick(): void {
    if (!this.ctx || !this.musicOn) return;
    const c = this.ctx;
    const bpm = this.intense ? 124 : 108;
    const eighth = 60 / bpm / 2;
    if (this.nextBeat < c.currentTime - 0.5) this.nextBeat = c.currentTime + 0.05;
    while (this.nextBeat < c.currentTime + 0.25) {
      const b = this.beat;
      const bar = Math.floor(b / 8) % 4;
      const roots = [57, 53, 48, 55]; // A, F, C, G (MIDI).
      const chords = [[0, 3, 7], [0, 4, 7], [0, 4, 7], [0, 4, 7]];
      const root = roots[bar];
      const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
      const at = this.nextBeat;
      // Bass: eighths, octave bounce.
      this.tone(midi(root - 24 + (b % 2 ? 12 : 0)), at, eighth * 0.9, 'sawtooth', 0.16, this.musicGain);
      // Arp.
      const ch = chords[bar];
      const arp = [0, 1, 2, 1, 0, 2, 1, 2];
      this.tone(midi(root + 12 + ch[arp[b % 8]]), at, eighth * 0.7, 'square', 0.035, this.musicGain);
      // Drums.
      if (b % 4 === 0) this.tone(110, at, 0.18, 'sine', 0.5, this.musicGain, 0.35);
      if (b % 4 === 2) this.hiss(at, 0.14, 0.35, 1800, this.musicGain, 0.6);
      if (this.intense || b % 2 === 1) this.hiss(at, 0.04, 0.12, 8000, this.musicGain, 1.5);
      // Pad on each bar.
      if (b % 8 === 0) for (const n of ch) this.tone(midi(root + n), at, eighth * 7.5, 'triangle', 0.035, this.musicGain);
      this.beat++;
      this.nextBeat += eighth;
    }
  }
}
