// Input sketch: audio spectrum -> 4 features (loudness, spectral centroid, flux, pitch), all 0..1.
// The window selector is the literal uncertainty relation: a window of N samples resolves time to
// Δt = N / sr and frequency to Δf = sr / N, and Δt·Δf = 1 whatever you choose. Short windows track
// onsets (flux) sharply but smear pitch; long windows pin pitch and smear onsets. Same inequality as
// position-momentum, with the same constant, because both are Fourier pairs.
let wekIn, ac = null, analyser = null, src = null, N = 2048, spec = null, prevSpec = null, feats = [0, 0, 0, 0], test = null;
function setup() { createCanvas(windowWidth, windowHeight); wekIn = new WekInput({ names: ['loudness', 'centroid', 'flux', 'pitch'] }); colorMode(HSB, 360, 100, 100, 100);
  document.getElementById('start').onclick = start; document.getElementById('win').onchange = () => { N = +document.getElementById('win').value; if (analyser) { analyser.fftSize = N; spec = new Float32Array(N / 2); prevSpec = null; } }; document.getElementById('src').onchange = () => { if (ac) start(); }; }
async function start() {
  const warn = document.getElementById('warn'); warn.textContent = '';
  if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); await ac.resume();
  if (src) { try { src.disconnect(); } catch (e) {} if (test) { test.stop(); test = null; } }
  analyser = ac.createAnalyser(); analyser.fftSize = N; analyser.smoothingTimeConstant = 0; spec = new Float32Array(N / 2); prevSpec = null;
  if (document.getElementById('src').value === 'mic') {
    try { const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false } }); src = ac.createMediaStreamSource(stream); src.connect(analyser); document.getElementById('start').textContent = 'listening'; return; }
    catch (e) { warn.textContent = 'microphone unavailable (' + (e.message || e) + '); using the test signal'; document.getElementById('src').value = 'test'; }
  }
  // test signal: slow chirp + clicks, so both pitch and onsets are visible
  test = testSignal(); src = test.out; src.connect(analyser); document.getElementById('start').textContent = 'test signal';
}
function testSignal() {
  const g = ac.createGain(); g.gain.value = 0.5; const osc = ac.createOscillator(); osc.type = 'sawtooth'; const og = ac.createGain(); og.gain.value = 0.3; osc.connect(og); og.connect(g);
  const lfo = ac.createOscillator(); lfo.frequency.value = 0.08; const lg = ac.createGain(); lg.gain.value = 300; lfo.connect(lg); lg.connect(osc.frequency); osc.frequency.value = 400; osc.start(); lfo.start();
  const clicks = setInterval(() => { if (!ac) return; const n = ac.createBufferSource(), b = ac.createBuffer(1, 400, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < 400; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 60); n.buffer = b; n.connect(g); n.start(); }, 700);
  return { out: g, stop: () => { osc.stop(); lfo.stop(); clearInterval(clicks); } };
}
function analyse() {
  analyser.getFloatFrequencyData(spec); const sr = ac.sampleRate, nb = spec.length;
  let sum = 0, wsum = 0, flux = 0, peak = 1, peakV = -Infinity;
  for (let i = 1; i < nb; i++) { const m = Math.pow(10, spec[i] / 20); sum += m; wsum += m * i; if (prevSpec) flux += Math.max(0, m - prevSpec[i]); if (spec[i] > peakV && i > 2) { peakV = spec[i]; peak = i; } }
  if (!prevSpec) prevSpec = new Float32Array(nb); for (let i = 0; i < nb; i++) prevSpec[i] = Math.pow(10, spec[i] / 20);
  const loud = constrain((20 * Math.log10(sum / nb + 1e-9) + 80) / 80, 0, 1);
  const centroid = sum > 0 ? constrain(Math.log2((wsum / sum) * sr / N / 50 + 1) / Math.log2(sr / 2 / 50), 0, 1) : 0;   // log-frequency 50 Hz .. Nyquist
  const fl = constrain(Math.log10(flux + 1) / 3, 0, 1);
  const pitch = constrain(Math.log2(peak * sr / N / 50) / Math.log2(4000 / 50), 0, 1);                                    // log pitch 50 Hz .. 4 kHz
  feats = [loud, centroid, fl, pitch];
}
function draw() {
  background(230, 15, 8);
  if (analyser) { analyse(); wekIn.send(feats); }
  const top = 90, h = height - top - 20;
  if (spec) { noStroke(); const nb = spec.length, bw = Math.max(1, (width - 40) / Math.min(nb, 512)), step = Math.max(1, Math.floor(nb / 512));
    for (let i = 0, k = 0; i < nb; i += step, k++) { const v = constrain((spec[i] + 100) / 100, 0, 1); fill(200 + 100 * (i / nb), 70, 95); rect(20 + k * bw, top + h - v * h, bw, v * h); } }
  noStroke(); fill(0, 0, 70); textSize(12); const names = ['loudness', 'centroid', 'flux', 'pitch']; names.forEach((n, i) => { fill(0, 0, 25); rect(20 + i * 150, top - 26, 140, 8, 4); fill(140, 70, 95); rect(20 + i * 150, top - 26, 140 * feats[i], 8, 4); fill(0, 0, 70); text(`${n} ${feats[i].toFixed(2)}`, 20 + i * 150, top - 30); });
  if (ac) { const dt = N / ac.sampleRate, df = ac.sampleRate / N; document.getElementById('unc').textContent = `Δt = ${(dt * 1000).toFixed(1)} ms, Δf = ${df.toFixed(1)} Hz, Δt·Δf = ${(dt * df).toFixed(2)}`; }
  const s = wekIn.status; document.getElementById('st').textContent = s ? `hub: ${s.state} · ${s.examples} examples` : 'hub: not found (open the Wekinator hub sketch)';
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
