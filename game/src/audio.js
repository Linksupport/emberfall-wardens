// WebAudio sound engine for Emberfall Wardens.
//
// Everything is synthesized at runtime: no samples, no network, no assets.
// The context is created lazily on the first user gesture so browsers that
// block autoplay stay happy. All voices are short, mixed quietly, and share a
// master gain so the mute toggle can fade rather than click.

const SOUND_NAMES = [
  "select",
  "deselect",
  "move",
  "step",
  "bow",
  "hit",
  "crit",
  "miss",
  "heal",
  "guard",
  "volley",
  "charge",
  "shrine",
  "turn",
  "victory",
  "defeat",
  "ui",
  "error",
];

const MASTER_VOLUME = 0.32;

function midi(note) {
  return 440 * Math.pow(2, (note - 69) / 12);
}

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.muted = false;
    this.volume = MASTER_VOLUME;
    this.unlocked = false;
    this._lastAt = Object.create(null);
    this._noise = null;
  }

  get supported() {
    return typeof window !== "undefined" && !!(window.AudioContext || window.webkitAudioContext);
  }

  // Must be called from inside a pointer/key gesture handler.
  unlock() {
    if (!this.supported) return false;
    if (!this.ctx) {
      try {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -18;
        this.compressor.knee.value = 22;
        this.compressor.ratio.value = 6;
        this.compressor.attack.value = 0.004;
        this.compressor.release.value = 0.22;
        this.master.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);
        this._buildNoise();
      } catch (err) {
        this.ctx = null;
        return false;
      }
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    return true;
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, now, 0.03);
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  _buildNoise() {
    const seconds = 1;
    const rate = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(1, rate * seconds, rate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    this._noise = buffer;
  }

  _now() {
    return this.ctx.currentTime;
  }

  _env(node, at, attack, hold, release, peak) {
    const gain = node.gain;
    gain.cancelScheduledValues(at);
    gain.setValueAtTime(0.0001, at);
    gain.exponentialRampToValueAtTime(peak, at + attack);
    if (hold > 0) gain.setValueAtTime(peak, at + attack + hold);
    gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
  }

  _tone(opts) {
    const {
      freq,
      endFreq = freq,
      type = "sine",
      at = 0,
      attack = 0.006,
      hold = 0.02,
      release = 0.2,
      gain = 0.5,
      detune = 0,
      glide = "exp",
      pan = 0,
    } = opts;
    const ctx = this.ctx;
    const t0 = this._now() + at;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (endFreq !== freq) {
      if (glide === "lin") {
        osc.frequency.linearRampToValueAtTime(Math.max(20, endFreq), t0 + attack + hold + release);
      } else {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + attack + hold + release);
      }
    }
    if (detune) osc.detune.value = detune;
    const amp = ctx.createGain();
    this._env(amp, t0, attack, hold, release, gain);
    let tail = amp;
    if (pan !== 0 && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      amp.connect(panner);
      tail = panner;
    }
    osc.connect(amp);
    tail.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + attack + hold + release + 0.05);
    return osc;
  }

  _noiseBurst(opts) {
    if (!this._noise) return;
    const {
      at = 0,
      attack = 0.002,
      hold = 0.01,
      release = 0.18,
      gain = 0.4,
      filterType = "bandpass",
      freq = 1200,
      endFreq = freq,
      q = 1.1,
      pan = 0,
    } = opts;
    const ctx = this.ctx;
    const t0 = this._now() + at;
    const src = ctx.createBufferSource();
    src.buffer = this._noise;
    src.playbackRate.value = 1;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t0);
    if (endFreq !== freq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + attack + hold + release);
    }
    filter.Q.value = q;
    const amp = ctx.createGain();
    this._env(amp, t0, attack, hold, release, gain);
    let tail = amp;
    if (pan !== 0 && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      amp.connect(panner);
      tail = panner;
    }
    src.connect(filter);
    filter.connect(amp);
    tail.connect(this.master);
    src.start(t0);
    src.stop(t0 + attack + hold + release + 0.05);
  }

  play(name, opts = {}) {
    if (!SOUND_NAMES.includes(name)) return;
    if (this.muted) return;
    if (!this.ctx) {
      if (!this.unlocked) return;
      if (!this.unlock()) return;
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }

    const now = this._now();
    const throttle = opts.throttle ?? 0.028;
    const last = this._lastAt[name] || -1;
    if (now - last < throttle) return;
    this._lastAt[name] = now;

    const pan = typeof opts.pan === "number" ? Math.max(-1, Math.min(1, opts.pan)) : 0;
    const pitch = typeof opts.pitch === "number" ? opts.pitch : 1;

    switch (name) {
      case "select":
        this._tone({ freq: midi(76) * pitch, endFreq: midi(83) * pitch, type: "triangle", attack: 0.004, hold: 0.01, release: 0.13, gain: 0.28, pan });
        this._tone({ freq: midi(88) * pitch, type: "sine", at: 0.02, attack: 0.004, hold: 0.005, release: 0.1, gain: 0.12, pan });
        break;

      case "deselect":
        this._tone({ freq: midi(64) * pitch, endFreq: midi(57) * pitch, type: "triangle", attack: 0.004, hold: 0.01, release: 0.12, gain: 0.2, pan });
        break;

      case "ui":
        this._tone({ freq: midi(81) * pitch, type: "sine", attack: 0.003, hold: 0.006, release: 0.07, gain: 0.16, pan });
        break;

      case "error":
        this._tone({ freq: midi(49) * pitch, endFreq: midi(43) * pitch, type: "square", attack: 0.005, hold: 0.03, release: 0.14, gain: 0.12, pan });
        break;

      case "move":
        this._noiseBurst({ filterType: "lowpass", freq: 700, endFreq: 260, q: 0.7, attack: 0.01, hold: 0.04, release: 0.22, gain: 0.2, pan });
        this._tone({ freq: midi(55) * pitch, endFreq: midi(48) * pitch, type: "triangle", attack: 0.01, hold: 0.02, release: 0.2, gain: 0.14, pan });
        break;

      case "step":
        this._noiseBurst({ filterType: "bandpass", freq: 420, endFreq: 240, q: 1.4, attack: 0.002, hold: 0.008, release: 0.09, gain: 0.16, pan });
        break;

      case "bow":
        this._noiseBurst({ filterType: "highpass", freq: 1800, endFreq: 3200, q: 0.8, attack: 0.002, hold: 0.01, release: 0.16, gain: 0.22, pan });
        this._tone({ freq: midi(72) * pitch, endFreq: midi(88) * pitch, type: "sine", attack: 0.002, hold: 0.005, release: 0.18, gain: 0.18, pan });
        break;

      case "volley":
        for (let i = 0; i < 3; i += 1) {
          this._noiseBurst({ filterType: "bandpass", freq: 2200 + i * 300, endFreq: 1200, q: 1.2, at: i * 0.05, attack: 0.002, hold: 0.008, release: 0.16, gain: 0.15, pan });
        }
        break;

      case "hit":
        this._noiseBurst({ filterType: "lowpass", freq: 1500, endFreq: 180, q: 0.9, attack: 0.001, hold: 0.02, release: 0.2, gain: 0.5, pan });
        this._tone({ freq: midi(45) * pitch, endFreq: midi(33) * pitch, type: "sine", attack: 0.002, hold: 0.015, release: 0.22, gain: 0.34, pan });
        this._tone({ freq: midi(60) * pitch, endFreq: midi(52) * pitch, type: "sawtooth", attack: 0.002, hold: 0.01, release: 0.14, gain: 0.1, pan });
        break;

      case "crit":
        this._noiseBurst({ filterType: "lowpass", freq: 2400, endFreq: 160, q: 0.8, attack: 0.001, hold: 0.03, release: 0.28, gain: 0.62, pan });
        this._tone({ freq: midi(43) * pitch, endFreq: midi(31) * pitch, type: "sine", attack: 0.002, hold: 0.02, release: 0.3, gain: 0.4, pan });
        this._tone({ freq: midi(72) * pitch, type: "square", at: 0.015, attack: 0.003, hold: 0.01, release: 0.18, gain: 0.12, pan });
        break;

      case "miss":
        this._noiseBurst({ filterType: "highpass", freq: 900, endFreq: 2600, q: 0.6, attack: 0.004, hold: 0.03, release: 0.3, gain: 0.16, pan });
        this._tone({ freq: midi(70) * pitch, endFreq: midi(66) * pitch, type: "sine", attack: 0.01, hold: 0.02, release: 0.16, gain: 0.08, pan });
        break;

      case "guard":
        this._tone({ freq: midi(59) * pitch, endFreq: midi(55) * pitch, type: "triangle", attack: 0.006, hold: 0.06, release: 0.24, gain: 0.2, pan });
        this._noiseBurst({ filterType: "bandpass", freq: 520, q: 2.2, attack: 0.004, hold: 0.05, release: 0.2, gain: 0.12, pan });
        break;

      case "charge":
        this._noiseBurst({ filterType: "bandpass", freq: 300, endFreq: 1400, q: 1.6, attack: 0.01, hold: 0.08, release: 0.24, gain: 0.22, pan });
        this._tone({ freq: midi(50) * pitch, endFreq: midi(62) * pitch, type: "sawtooth", attack: 0.01, hold: 0.05, release: 0.2, gain: 0.12, pan });
        break;

      case "heal":
        this._tone({ freq: midi(74) * pitch, type: "sine", attack: 0.02, hold: 0.05, release: 0.34, gain: 0.15, pan });
        this._tone({ freq: midi(81) * pitch, type: "sine", at: 0.05, attack: 0.02, hold: 0.05, release: 0.36, gain: 0.11, pan });
        this._tone({ freq: midi(86) * pitch, type: "triangle", at: 0.1, attack: 0.02, hold: 0.04, release: 0.34, gain: 0.07, pan });
        break;

      case "shrine":
        this._tone({ freq: midi(40) * pitch, endFreq: midi(34) * pitch, type: "sawtooth", attack: 0.005, hold: 0.1, release: 0.5, gain: 0.2, pan });
        this._noiseBurst({ filterType: "lowpass", freq: 900, endFreq: 140, attack: 0.005, hold: 0.12, release: 0.5, gain: 0.24, pan });
        break;

      case "turn":
        this._tone({ freq: midi(57) * pitch, type: "triangle", attack: 0.01, hold: 0.04, release: 0.26, gain: 0.18, pan });
        this._tone({ freq: midi(64) * pitch, type: "triangle", at: 0.09, attack: 0.01, hold: 0.04, release: 0.28, gain: 0.14, pan });
        break;

      case "victory": {
        const notes = [62, 66, 69, 74, 78];
        notes.forEach((n, i) => {
          this._tone({
            freq: midi(n) * pitch,
            type: "triangle",
            at: i * 0.11,
            attack: 0.012,
            hold: 0.08,
            release: 0.5,
            gain: 0.18,
            pan: (i - 2) * 0.12,
          });
        });
        this._tone({ freq: midi(50) * pitch, type: "sine", attack: 0.02, hold: 0.1, release: 0.7, gain: 0.2 });
        this._tone({ freq: midi(86) * pitch, type: "sine", at: 0.55, attack: 0.01, hold: 0.06, release: 0.6, gain: 0.1 });
        break;
      }

      case "defeat": {
        const notes = [57, 55, 52, 45];
        notes.forEach((n, i) => {
          this._tone({
            freq: midi(n) * pitch,
            type: "sawtooth",
            at: i * 0.16,
            attack: 0.02,
            hold: 0.1,
            release: 0.5,
            gain: 0.13,
            pan: (1 - i) * 0.16 - 0.16,
          });
        });
        this._tone({ freq: midi(33) * pitch, endFreq: midi(26) * pitch, type: "sine", attack: 0.02, hold: 0.16, release: 0.7, gain: 0.24 });
        break;
      }

      default:
        this._tone({ freq: midi(72) * pitch, type: "triangle", attack: 0.004, hold: 0.01, release: 0.1, gain: 0.16, pan });
        break;
    }
  }

  // Convenience wrappers keep call sites in game.js readable.
  select(pan) { this.play("select", { pan }); }
  deselect(pan) { this.play("deselect", { pan }); }
  step(pan) { this.play("step", { pan, throttle: 0.05 }); }
  bow(pan) { this.play("bow", { pan }); }
  hit(pan) { this.play("hit", { pan }); }
  crit(pan) { this.play("crit", { pan }); }
  miss(pan) { this.play("miss", { pan }); }
  heal(pan) { this.play("heal", { pan }); }
  turn() { this.play("turn"); }
  victory() { this.play("victory", { throttle: 1 }); }
  defeat() { this.play("defeat", { throttle: 1 }); }
}

const audio = new AudioEngine();

export { audio, SOUND_NAMES };
export default audio;
