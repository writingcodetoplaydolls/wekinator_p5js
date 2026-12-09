// Output sketch: Magenta MusicVAE driven by Wekinator regression outputs (a gesture-controlled "FaderNets").
// Outputs 1 and 2 place a point on a pad whose four corners are random latent vectors; the decoder turns the
// interpolated latent into a 2-bar drum or melody loop. Output 3 is sampling temperature, output 4 tempo.
// If the checkpoint cannot be fetched (offline, blocked host) a procedural decoder keeps the sketch alive
// so the mapping can still be rehearsed; the HUD says which one is running.

const CHECKPOINTS = {
  drums:  { label: 'drums 2-bar', remote: 'https://storage.googleapis.com/magentadata/js/checkpoints/music_vae/drums_2bar_lokl_small', local: 'ckpt/drums_2bar_lokl_small', drums: true,  steps: 32 },
  melody: { label: 'melody 2-bar', remote: 'https://storage.googleapis.com/magentadata/js/checkpoints/music_vae/mel_2bar_small',       local: 'ckpt/mel_2bar_small',       drums: false, steps: 32 },
};
const DRUM_PITCHES = [36, 38, 42, 46, 45, 48, 50, 49, 51]; // kick snare hh-closed hh-open low-tom mid-tom high-tom crash ride (Magenta's 9 classes)
const Z_FALLBACK = 256;

let wekOut, mvae = null, modelState = 'loading', ckptName = 'drums', ckptSrc = '';
let zDim = Z_FALLBACK, anchors = [], seed = 1, zLast = null, tempLast = -1;
let player = null, playing = false, audioOn = false, current = null, pending = null, decoding = false, lastDecodeMs = 0, decodes = 0;
let stepNow = -1, stepTimer = null, loopStartedAt = 0, loopSeconds = 4;
let midiOut = null, midiWanted = false;
const $ = (id) => document.getElementById(id);

// ---------- latent space ----------
function rng(s) { let x = s >>> 0; return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }
function gauss(r) { const u = Math.max(r(), 1e-12), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function makeAnchors() { const r = rng(seed * 7919 + 17); anchors = [0, 1, 2, 3].map(() => Array.from({ length: zDim }, () => gauss(r))); zLast = null; }
function latent(x, y) { // bilinear blend of the 4 corners, rescaled to unit variance so the decoder stays in-distribution
  const w = [(1 - x) * (1 - y), x * (1 - y), (1 - x) * y, x * y], n = Math.sqrt(w.reduce((s, v) => s + v * v, 0)) || 1;
  const z = new Array(zDim).fill(0);
  for (let k = 0; k < 4; k++) { const a = anchors[k], wk = w[k] / n; for (let i = 0; i < zDim; i++) z[i] += wk * a[i]; }
  return z;
}
function zDist(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return Math.sqrt(s / a.length); }

// ---------- model ----------
async function loadVae(name) {
  ckptName = name; const ck = CHECKPOINTS[name];
  modelState = 'loading'; mvae = null; zLast = null; status();
  if (typeof music_vae === 'undefined' || typeof tf === 'undefined') { modelState = 'fallback'; ckptSrc = 'no magenta library'; zDim = Z_FALLBACK; makeAnchors(); status(); return; }
  let m = null;
  for (const src of [ck.remote, ck.local]) { // Google's bucket first; then a copy next to this sketch (see README) if the bucket is unreachable
    try {
      const cand = new music_vae.MusicVAE(src); const t0 = performance.now(); await cand.initialize();
      if (ckptName !== name) { cand.dispose(); return; }
      m = cand; ckptSrc = src; lastDecodeMs = Math.round(performance.now() - t0); break;
    } catch (e) { console.log(`MusicVAE checkpoint not available from ${src}:`, e && e.message); }
  }
  if (m) { mvae = m; zDim = m.zDims || Z_FALLBACK; modelState = 'loaded'; }
  else { modelState = 'fallback'; zDim = Z_FALLBACK; ckptSrc = 'none'; }
  makeAnchors(); status();
}
function quantized(qpm) {
  if (typeof core !== 'undefined') return core.sequences.createQuantizedNoteSequence(4, qpm);
  return { notes: [], quantizationInfo: { stepsPerQuarter: 4 }, tempos: [{ time: 0, qpm }], totalQuantizedSteps: 32 };
}
/** Deterministic stand-in for the decoder: reads the latent as a pattern. Same latent → same loop, nearby latents → similar loops. */
function proceduralDecode(z, temperature, qpm) {
  const ck = CHECKPOINTS[ckptName], seq = quantized(qpm), r = rng(Math.floor(temperature * 1000) + 3);
  const sig = (v) => 1 / (1 + Math.exp(-v));
  if (ck.drums) {
    const density = [0.55, 0.4, 0.7, 0.15, 0.12, 0.1, 0.1, 0.05, 0.2];
    for (let c = 0; c < 9; c++) for (let s = 0; s < 32; s++) {
      const beat = s % 8 === 0 ? 0.9 : s % 4 === 0 ? 0.4 : s % 2 === 0 ? 0.1 : -0.3;
      const p = sig(2.2 * z[(c * 32 + s) % zDim] + 3 * (density[c] - 0.5) + (c < 2 ? beat : 0) + (r() - 0.5) * 2.5 * temperature);
      if (p > 0.62) seq.notes.push({ pitch: DRUM_PITCHES[c], quantizedStartStep: s, quantizedEndStep: s + 1, isDrum: true, velocity: 80 + Math.round(p * 40) });
    }
  } else {
    let pitch = 60, s = 0;
    while (s < 32) {
      const len = 1 + Math.floor(sig(z[(s * 3) % zDim]) * 4);
      pitch = Math.max(48, Math.min(84, pitch + Math.round(z[(s * 5 + 1) % zDim] * 3 + (r() - 0.5) * 4 * temperature)));
      if (sig(z[(s * 7 + 2) % zDim] + 0.6) > 0.3) seq.notes.push({ pitch, quantizedStartStep: s, quantizedEndStep: Math.min(32, s + len), velocity: 90 });
      s += len;
    }
  }
  seq.totalQuantizedSteps = 32; return seq;
}
async function decode(z, temperature, qpm) {
  const t0 = performance.now(); let seq;
  if (mvae && modelState === 'loaded') {
    const zt = tf.tensor2d([z]); try { seq = (await mvae.decode(zt, temperature))[0]; } finally { zt.dispose(); }
  } else seq = proceduralDecode(z, temperature, qpm);
  lastDecodeMs = Math.round(performance.now() - t0); decodes++; return seq;
}
/** Decode when the latent or temperature moved enough; result lands in `pending` and is picked up at the next loop boundary. */
async function maybeDecode(force) {
  if (decoding || modelState === 'loading') return;
  const x = wekOut.get(0, 0.5), y = wekOut.get(1, 0.5), temp = 0.2 + wekOut.get(2, 0.5) * 1.3, qpm = currentQpm();
  const z = latent(constrain(x, 0, 1), constrain(y, 0, 1));
  if (!force && zLast && zDist(z, zLast) < 0.04 && Math.abs(temp - tempLast) < 0.05) return;
  decoding = true;
  try { pending = await decode(z, temp, qpm); zLast = z; tempLast = temp; } catch (e) { console.log('decode failed', e && e.message); } finally { decoding = false; }
  if (!current) { current = pending; pending = null; }
}
const currentQpm = () => Math.round(60 + constrain(wekOut.get(3, 0.5), 0, 1) * 120);

// ---------- playback ----------
function ensurePlayer() {
  if (player || typeof core === 'undefined') return player;
  player = new core.Player(false, {
    run: (note) => { stepNow = note.quantizedStartStep != null ? note.quantizedStartStep : Math.round((note.startTime - 0) * currentQpm() / 15) % 32; midiSend(note); },
    stop: () => {},
  });
  return player;
}
async function playLoop() {
  if (!audioOn || !ensurePlayer()) return;
  if (pending) { current = pending; pending = null; }
  if (!current) { await maybeDecode(true); if (!current) { setTimeout(playLoop, 200); return; } }
  const qpm = currentQpm(); loopSeconds = 32 * 15 / qpm; loopStartedAt = performance.now();
  playing = true; stepNow = 0;
  const seq = Object.assign({}, current, { tempos: [{ time: 0, qpm }] }); // play at the live tempo; Magenta refuses a start() qpm that differs from the sequence's own
  maybeDecode(false); // decode the next loop while this one plays
  let ok = true;
  try {
    if (player.isPlaying()) player.stop();
    if (seq.notes.length) await player.start(seq, qpm);
    else await new Promise((r) => setTimeout(r, loopSeconds * 1000)); // an empty loop (possible at high temperature) is two bars of rest, not a busy loop
  } catch (e) { ok = false; console.log('player error', e && e.message); }
  playing = false;
  if (audioOn) setTimeout(playLoop, ok ? 0 : 300); // never re-enter synchronously (Tone resolves inside its own scheduler callback)
}
function startAudio() {
  if (audioOn) return;
  if (typeof core === 'undefined') { $('st').textContent = 'audio library not loaded (offline?) · showing patterns only'; return; }
  audioOn = true; $('start').classList.add('on'); $('start').textContent = 'Stop audio';
  try { const T = core.Player.tone; if (T && T.context && T.context.state !== 'running') T.context.resume(); } catch (e) { /* older tone */ }
  playLoop();
}
function stopAudio() { audioOn = false; try { if (player) player.stop(); } catch (e) { /* not started */ } playing = false; stepNow = -1; $('start').classList.remove('on'); $('start').textContent = 'Start audio'; }

// ---------- MIDI out (Web MIDI; ignored where unavailable) ----------
async function toggleMidi(on) {
  midiWanted = on; if (!on) { midiOut = null; return; }
  if (!navigator.requestMIDIAccess) { $('midi').checked = false; midiWanted = false; $('st').textContent = 'Web MIDI not available here'; return; }
  try { const acc = await navigator.requestMIDIAccess(); midiOut = [...acc.outputs.values()][0] || null; if (!midiOut) { $('st').textContent = 'no MIDI output device found'; } }
  catch (e) { $('midi').checked = false; midiWanted = false; }
}
function midiSend(note) {
  if (!midiOut) return;
  const ch = note.isDrum ? 9 : 0, vel = Math.max(1, Math.min(127, note.velocity || 90));
  midiOut.send([0x90 | ch, note.pitch, vel]);
  const ms = Math.max(30, ((note.endTime || 0) - (note.startTime || 0)) * 1000 || 120);
  setTimeout(() => midiOut && midiOut.send([0x80 | ch, note.pitch, 0]), ms);
}

// ---------- p5 ----------
function setup() {
  createCanvas(windowWidth, windowHeight);
  wekOut = new WekOutput({ names: ['latent-x', 'latent-y', 'temperature', 'tempo'], smoothing: 0.6 });
  textAlign(LEFT, CENTER); textSize(12);
  $('ckpt').onchange = () => { current = pending = null; loadVae($('ckpt').value); };
  $('start').onclick = () => (audioOn ? stopAudio() : startAudio());
  $('anchors').onclick = () => { seed++; makeAnchors(); current = pending = null; maybeDecode(true); };
  $('midi').onchange = () => toggleMidi($('midi').checked);
  makeAnchors(); loadVae('drums').then(() => maybeDecode(true));
  setInterval(() => maybeDecode(false), 250);
}
function status() {
  const s = wekOut && wekOut.status, ck = CHECKPOINTS[ckptName];
  const model = modelState === 'loaded' ? `MusicVAE ${ck.label} (${ckptSrc.startsWith('http') ? 'remote' : 'local'} checkpoint, z=${zDim})` : modelState === 'loading' ? `loading ${ck.label} checkpoint…` : `procedural fallback (checkpoint unavailable) · ${ck.label}`;
  $('st').textContent = `${model} · decode ${lastDecodeMs} ms · ${s ? `hub: ${s.state} · outputs ${wekOut.values.map((v) => v.toFixed(2)).join(' ')}` : 'hub: not found (open the Wekinator hub sketch)'}`;
}
function draw() {
  background(20, 22, 27);
  const hud = document.querySelector('.hud').getBoundingClientRect();
  const top = hud.bottom + 14, pad = Math.max(120, Math.min(260, height - top - 40));
  const x = constrain(wekOut.get(0, 0.5), 0, 1), y = constrain(wekOut.get(1, 0.5), 0, 1), temp = wekOut.get(2, 0.5), qpm = currentQpm();
  // latent pad
  noStroke(); fill(30, 33, 41); rect(16, top, pad, pad, 10);
  fill(154, 159, 174); ['A', 'B', 'C', 'D'].forEach((L, k) => text(L, 16 + (k % 2 ? pad - 14 : 6), top + (k < 2 ? 12 : pad - 12)));
  stroke(94, 196, 255, 90); line(16 + x * pad, top, 16 + x * pad, top + pad); line(16, top + y * pad, 16 + pad, top + y * pad);
  noStroke(); fill(94, 196, 255); circle(16 + x * pad, top + y * pad, 12);
  fill(154, 159, 174); text(`temperature ${(0.2 + temp * 1.3).toFixed(2)} · ${qpm} bpm`, 16, top + pad + 16);
  // piano roll
  const rx = 16 + pad + 20, rw = Math.max(120, width - rx - 16), rh = pad, ck = CHECKPOINTS[ckptName];
  fill(30, 33, 41); rect(rx, top, rw, rh, 10);
  const seq = current, cw = rw / 32;
  stroke(50, 54, 64); for (let s = 0; s <= 32; s += 4) line(rx + s * cw, top, rx + s * cw, top + rh);
  if (seq && seq.notes.length) {
    let lo = 48, hi = 84; if (!ck.drums) { lo = Math.min(...seq.notes.map((n) => n.pitch)) - 2; hi = Math.max(...seq.notes.map((n) => n.pitch)) + 2; }
    const rows = ck.drums ? 9 : (hi - lo + 1), rhh = rh / rows;
    noStroke();
    for (const n of seq.notes) {
      const row = ck.drums ? Math.max(0, DRUM_PITCHES.indexOf(n.pitch)) : hi - n.pitch;
      const s0 = n.quantizedStartStep != null ? n.quantizedStartStep : Math.round(n.startTime * qpm / 15), s1 = n.quantizedEndStep != null ? n.quantizedEndStep : Math.round(n.endTime * qpm / 15);
      const hot = playing && stepNow >= s0 && stepNow < s1;
      fill(hot ? color(255, 214, 102) : color(94, 196, 255, 200));
      rect(rx + s0 * cw + 1, top + (ck.drums ? 8 - row : row) * rhh + 1, Math.max(2, (s1 - s0) * cw - 2), rhh - 2, 3);
    }
  } else { fill(154, 159, 174); textAlign(CENTER, CENTER); text(modelState === 'loading' ? 'loading model…' : 'decoding…', rx + rw / 2, top + rh / 2); textAlign(LEFT, CENTER); }
  if (playing) { const ph = ((performance.now() - loopStartedAt) / 1000 / loopSeconds) % 1; stroke(255, 214, 102); line(rx + ph * rw, top, rx + ph * rw, top + rh); }
  noStroke(); fill(154, 159, 174);
  text(`${seq ? seq.notes.length : 0} notes · ${modelState === 'loaded' ? 'MusicVAE' : 'fallback'} · ${decodes} decodes${pending ? ' · next loop ready' : ''}${midiOut ? ' · MIDI → ' + midiOut.name : ''}`, rx, top + rh + 16);
  if (frameCount % 15 === 0) status();
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
window.magentaState = () => ({ ready: !!wekOut, modelState, ckpt: ckptName, src: ckptSrc, zDim, notes: current ? current.notes.length : 0, decodes, lastDecodeMs, playing, audioOn, pending: !!pending, x: wekOut ? wekOut.get(0, 0.5) : 0.5, y: wekOut ? wekOut.get(1, 0.5) : 0.5 });
