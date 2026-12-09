// Output sketch: RAVE (Realtime Audio Variational autoEncoder, IRCAM) decoder driven by Wekinator outputs.
// Each hub output steers one latent dimension; the decoder turns the latent trajectory into sound, block by block,
// in a Web Worker running onnxruntime-web; an AudioWorklet plays the blocks from a ring buffer.
// Ships with a small hand-made "harmonic" decoder (same input/output contract) so it works out of the box;
// export a real RAVE with tools/rave_decoder_to_onnx.py and pick it in the dropdown or via the file input.

const ORT_LOCAL = 'ort/', ORT_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
let wekOut, worker, ac = null, node = null, audioOn = false, meta = null, modelName = '', loaded = false, ortReady = false;
let zPrev = null, nextId = 0, inflight = 0, blocks = 0, lastMs = 0, rtFactor = 0, qFill = 0, underruns = 0, played = 0, lastSamples = null, errText = '';
let zTarget = [], zNow = [], lastPeak = 0;
// keep a 1024-point copy for the display before the block is handed to the worklet (transfer detaches the buffer)
function keepWave(a) { const n = Math.min(1024, a.length), step = a.length / n, w = new Float32Array(n); let pk = 0; for (let i = 0; i < a.length; i++) pk = Math.max(pk, Math.abs(a[i])); for (let i = 0; i < n; i++) w[i] = a[Math.floor(i * step)]; lastSamples = w; lastPeak = pk; }
const $ = (id) => document.getElementById(id);
const absUrl = (p) => new URL(p, location.href).href;

// ---------- worker / model ----------
async function startWorker() {
  worker = new Worker('rave-worker.js');
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'ready') { ortReady = true; loadDecoder($('model').value); }
    else if (m.type === 'loaded') { meta = m.meta; loaded = true; zPrev = null; inflight = 0; blocks = 0; errText = ''; configureOutputs(); if (ac) matchSampleRate(); status(); }
    else if (m.type === 'audio') { inflight--; blocks++; lastMs = m.ms; const dur = (m.samples.length / meta.sr) * 1000; rtFactor = dur / Math.max(1, m.ms); keepWave(m.samples); if (node) node.port.postMessage({ type: 'push', samples: m.samples }, [m.samples.buffer]); }
    else if (m.type === 'error') { errText = m.message; inflight = 0; loaded = loaded && !/create|load/i.test(m.message); status(); }
  };
  // vendored copy first (works in the artifact sandbox and offline); CDN if the folder is not there
  let ortUrl = absUrl(ORT_LOCAL + 'ort.wasm.min.js'), wasmDir = absUrl(ORT_LOCAL);
  try { const r = await fetch(ortUrl, { method: 'HEAD' }); if (!r.ok) throw 0; } catch (_) { ortUrl = ORT_CDN + 'ort.wasm.min.js'; wasmDir = ORT_CDN; }
  worker.postMessage({ type: 'init', ortUrl, wasmDir });
}
async function loadDecoder(base, bytes, sidecar) {
  loaded = false; modelName = base.split('/').pop(); status();
  let m = sidecar || null;
  if (!m && !bytes) { try { m = await (await fetch(base + '.json')).json(); } catch (_) { m = null; } }
  if (!bytes) { // fetch here so a host that only serves known extensions can hold the model as <name>.onnx.wasm
    let r = await fetch(absUrl(base + '.onnx')).catch(() => null);
    if (!r || !r.ok) r = await fetch(absUrl(base + '.onnx.wasm')).catch(() => null);
    if (!r || !r.ok) { errText = 'model file not found: ' + base + '.onnx'; status(); return; }
    bytes = await r.arrayBuffer();
  }
  worker.postMessage({ type: 'load', url: null, bytes, meta: m }, [bytes]);
}
function configureOutputs() {
  const n = Math.min(meta.latent_size, 16);
  const names = Array.from({ length: n }, (_, i) => (meta.labels && meta.labels[i] && meta.labels[i] !== '-') ? meta.labels[i] : 'latent-' + (i + 1));
  if (wekOut) wekOut.close();
  wekOut = new WekOutput({ names, smoothing: 0.5 });
  zTarget = new Array(meta.latent_size).fill(0); zNow = zTarget.slice();
}
// hub outputs in [0,1] -> latent values in [-range, range]; dimensions without an output stay at 0
function latentFromOutputs() {
  const z = new Array(meta.latent_size).fill(0);
  for (let i = 0; i < z.length; i++) { const v = wekOut.get(i, null); if (v != null) z[i] = (Math.min(1, Math.max(0, v)) - 0.5) * 2 * (meta.range || 1); }
  return z;
}

// ---------- audio ----------
async function startAudio() {
  if (audioOn) return;
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)(meta ? { sampleRate: meta.sr } : {});
    await ac.audioWorklet.addModule('rave-worklet.js');
    node = new AudioWorkletNode(ac, 'rave-sink', { outputChannelCount: [2] });
    node.port.onmessage = (e) => { const m = e.data; if (m.type === 'status') { qFill = m.fill; underruns = m.underruns; played = m.played; } };
    node.port.postMessage({ type: 'gain', value: parseFloat($('gain').value) });
    node.connect(ac.destination); await ac.resume();
    audioOn = true; $('start').classList.add('on'); $('start').textContent = 'Stop audio';
    matchSampleRate();
  } catch (e) { $('warn').textContent = 'audio could not start: ' + e.message; }
}
function matchSampleRate() { if (ac && meta && ac.sampleRate !== meta.sr) $('warn').textContent = `audio context runs at ${ac.sampleRate} Hz but the model is ${meta.sr} Hz: pitch will be off by ${(ac.sampleRate / meta.sr).toFixed(2)}×`; else $('warn').textContent = ''; }
function stopAudio() { audioOn = false; if (ac) { ac.close(); ac = null; node = null; } $('start').classList.remove('on'); $('start').textContent = 'Start audio'; qFill = 0; }

// keep ~2 blocks of audio queued; a block is `T` latent frames, about 120 ms of sound
function schedule() {
  if (!loaded || !audioOn || !meta || inflight > 0) return;
  const T = Math.max(2, Math.round(0.12 * meta.sr / meta.ratio));
  const ahead = qFill / meta.sr; if (ahead > 0.25) return; // enough queued
  const z = latentFromOutputs();
  // glide from the previous block's latent to the current one across the block, so moves don't step
  const from = zPrev || z; const buf = new Float32Array(meta.latent_size * T);
  for (let d = 0; d < meta.latent_size; d++) for (let t = 0; t < T; t++) buf[d * T + t] = from[d] + (z[d] - from[d]) * ((t + 1) / T);
  zPrev = z; zNow = z; inflight++;
  worker.postMessage({ type: 'decode', id: nextId++, z: buf, T }, [buf.buffer]);
}

// ---------- p5 ----------
function setup() {
  createCanvas(windowWidth, windowHeight); textSize(12); textAlign(LEFT, CENTER);
  wekOut = new WekOutput({ names: ['latent-1', 'latent-2', 'latent-3', 'latent-4'], smoothing: 0.5 });
  $('start').onclick = () => (audioOn ? stopAudio() : startAudio());
  $('gain').oninput = () => node && node.port.postMessage({ type: 'gain', value: parseFloat($('gain').value) });
  $('model').onchange = () => loadDecoder($('model').value);
  $('file').onchange = async () => {
    const files = [...$('file').files]; const onnx = files.find((f) => /\.onnx$/i.test(f.name)); const json = files.find((f) => /\.json$/i.test(f.name));
    if (!onnx) return; const side = json ? JSON.parse(await json.text()) : null;
    const opt = document.createElement('option'); opt.textContent = onnx.name; opt.value = '__file__'; $('model').appendChild(opt); $('model').value = '__file__';
    loadDecoder(onnx.name.replace(/\.onnx$/i, ''), await onnx.arrayBuffer(), side);
  };
  startWorker();
  setInterval(schedule, 30);
}
function status() {
  const s = wekOut && wekOut.status;
  const model = loaded ? `${modelName}: ${meta.latent_size} latents · ${meta.sr} Hz · ${meta.ratio} samples/frame` : ortReady ? `loading ${modelName}…` : 'starting onnxruntime…';
  $('st').textContent = `${model} · ${s ? `hub: ${s.state}` : 'hub: not found (open the Wekinator hub sketch)'}${errText ? ' · error: ' + errText : ''}`;
}
function draw() {
  background(20, 22, 27);
  const hud = document.querySelector('.hud').getBoundingClientRect(); const top = hud.bottom + 14;
  const n = meta ? meta.latent_size : 4, barW = Math.min(36, (width - 32) / n - 4), bh = Math.max(60, Math.min(140, height * 0.25));
  noStroke();
  for (let i = 0; i < n; i++) {
    const x = 16 + i * (barW + 4), v = zNow[i] || 0, r = meta ? (meta.range || 1) : 1;
    fill(30, 33, 41); rect(x, top, barW, bh, 4);
    const h = (v / r) * bh * 0.5; fill(wekOut && wekOut.get(i, null) != null ? color(94, 196, 255) : color(90, 95, 110)); rect(x, top + bh / 2, barW, -h);
    fill(154, 159, 174); textAlign(CENTER, CENTER); text(i + 1, x + barW / 2, top + bh + 10);
  }
  textAlign(LEFT, CENTER); fill(154, 159, 174); text('latent (bars: value within ±range; blue = driven by a hub output)', 16, top + bh + 28);
  // waveform of the last decoded block
  const wy = top + bh + 48, wh = Math.max(50, height - wy - 60);
  fill(30, 33, 41); rect(16, wy, width - 32, wh, 8);
  if (lastSamples) { stroke(94, 196, 255); noFill(); beginShape(); const step = Math.max(1, Math.floor(lastSamples.length / (width - 40))); for (let i = 0; i < lastSamples.length; i += step) vertex(20 + (i / lastSamples.length) * (width - 40), wy + wh / 2 - lastSamples[i] * wh * 0.45); endShape(); noStroke(); }
  fill(154, 159, 174);
  const rt = rtFactor ? `${rtFactor.toFixed(1)}× realtime` : '', q = audioOn ? ` · queue ${(qFill / (meta ? meta.sr : 44100) * 1000).toFixed(0)} ms · underruns ${underruns}` : '';
  text(`${blocks} blocks · decode ${lastMs.toFixed(0)} ms ${rt}${q}${rtFactor && rtFactor < 1 ? ' · decoder slower than real time: audio will break up' : ''}`, 16, wy + wh + 16);
  if (frameCount % 15 === 0) status();
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
window.raveState = () => ({ ortReady, loaded, modelName, meta, audioOn, blocks, lastMs, rtFactor, fill: qFill, underruns, played, inflight, err: errText, z: zNow.slice(0, 8), peak: lastPeak });
