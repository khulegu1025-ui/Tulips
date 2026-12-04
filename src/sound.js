// Soft generated sound: an ambient pad and bell chimes. Off until the visitor turns it on.
export class Sound {
  constructor() {
    this.ctx = null;
    this.on = false;
    this.busy = false;
  }

  async toggle() {
    if (this.busy) return this.on;
    this.busy = true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      if (!this.ctx) this.build(new AC());
      this.on = !this.on;
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      if (this.on) {
        await this.ctx.resume();
        this.master.gain.setTargetAtTime(0.9, this.ctx.currentTime, 0.6);
      } else {
        this.master.gain.setTargetAtTime(0, now, 0.25);
        setTimeout(() => {
          if (!this.on) this.ctx.suspend();
        }, 1000);
      }
    } catch {
      this.on = false;
    } finally {
      this.busy = false;
    }
    return this.on;
  }

  build(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    const len = Math.floor(ctx.sampleRate * 3.5);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    this.verb = ctx.createConvolver();
    this.verb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.verb.connect(wet).connect(this.master);
    this.dry = ctx.createGain();
    this.dry.gain.value = 0.6;
    this.dry.connect(this.master);

    // Pad: D, A, C#, E, slowly breathing
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.4;
    const pad = ctx.createGain();
    pad.gain.value = 0.05;
    filter.connect(pad);
    pad.connect(this.dry);
    pad.connect(this.verb);
    [146.83, 220.0, 277.18, 329.63].forEach((f, i) => {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = i === 0 ? 'sine' : 'triangle';
        o.frequency.value = f;
        o.detune.value = det;
        const g = ctx.createGain();
        g.gain.value = 0.18;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.05 + i * 0.03 + (det > 0 ? 0.011 : 0);
        const lg = ctx.createGain();
        lg.gain.value = 0.12;
        lfo.connect(lg).connect(g.gain);
        o.connect(g).connect(filter);
        o.start();
        lfo.start();
      }
    });
    const flfo = ctx.createOscillator();
    flfo.frequency.value = 0.03;
    const fg = ctx.createGain();
    fg.gain.value = 350;
    flfo.connect(fg).connect(filter.frequency);
    flfo.start();
  }

  bell(freq, when = 0, vol = 0.07, decay = 3.2) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime + when;
    for (const [mult, v] of [
      [1, 1],
      [2.01, 0.28],
      [3.98, 0.08],
    ]) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * mult;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol * v, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay / Math.sqrt(mult));
      o.connect(g);
      g.connect(this.dry);
      g.connect(this.verb);
      o.start(t);
      o.stop(t + decay + 0.1);
      o.onended = () => {
        o.disconnect();
        g.disconnect();
      };
    }
  }

  chime(level = 1) {
    const scale = [587.33, 659.25, 739.99, 880, 987.77, 1174.66];
    const start = Math.floor(Math.random() * 3);
    for (let i = 0; i < 3; i++) this.bell(scale[start + i], i * 0.16, 0.06 * level);
  }

  swell() {
    [293.66, 440, 554.37, 659.25].forEach((f, i) => this.bell(f, i * 0.55, 0.045, 4));
  }

  ending() {
    [440, 554.37, 659.25, 739.99, 880, 1108.73].forEach((f, i) => this.bell(f, i * 0.3, 0.05, 4.5));
  }
}
