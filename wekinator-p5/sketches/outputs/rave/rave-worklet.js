// AudioWorklet: a ring buffer fed by the page with decoded blocks. Reports fill level and underruns.
class RaveSink extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cap = 1 << 18; this.buf = new Float32Array(this.cap); this.r = 0; this.w = 0; this.fill = 0; this.underruns = 0; this.played = 0; this.gain = 0.8; this.frames = 0; this.primed = false;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'push') { this.primed = true; const a = m.samples; for (let i = 0; i < a.length && this.fill < this.cap; i++) { this.buf[this.w] = a[i]; this.w = (this.w + 1) % this.cap; this.fill++; } }
      else if (m.type === 'gain') this.gain = m.value;
      else if (m.type === 'clear') { this.r = this.w = this.fill = 0; }
    };
  }
  process(inputs, outputs) {
    const out = outputs[0]; const ch0 = out[0]; const n = ch0.length;
    let under = false;
    for (let i = 0; i < n; i++) {
      if (this.fill > 0) { ch0[i] = this.buf[this.r] * this.gain; this.r = (this.r + 1) % this.cap; this.fill--; }
      else { ch0[i] = 0; under = true; }
    }
    for (let c = 1; c < out.length; c++) out[c].set(ch0);
    if (under && this.primed) this.underruns++;
    this.played += n;
    if (++this.frames % 8 === 0) this.port.postMessage({ type: 'status', fill: this.fill, underruns: this.underruns, played: this.played });
    return true;
  }
}
registerProcessor('rave-sink', RaveSink);
