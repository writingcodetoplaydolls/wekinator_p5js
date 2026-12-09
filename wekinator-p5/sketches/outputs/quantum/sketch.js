// Output sketch: a two-qubit state vector driven by Wekinator, with an exact CHSH meter.
//
//   output-1  Alice's measurement angle a0 (her second setting is a0 + 45°)
//   output-2  Bob's measurement angle   b0 (his second setting is b0 + 45°)
//   output-3  entangling strength s: 0 = product state, 1 = Bell state |00>+|11>
//
// Circuit:  Ry(90°) on q0 ; controlled-Ry(s·180°) on q1 ; Ry(-2a) on q0 ; Ry(-2b) on q1 ; measure.
// E(a,b) is computed exactly from the amplitudes, so S = E(a0,b0) - E(a0,b1) + E(a1,b0) + E(a1,b1)
// is the true quantum value. A local hidden-variable model cannot exceed 2; this state reaches 2√2 at
// s = 1, a0 = 0, b0 = 22.5°. The grey curve is Bell's classic local model with the same single-qubit
// statistics (the triangle wave), for comparison with the cosine.
// Sonified shots: at each tick one measurement is sampled; Alice plays left, Bob right, 0 = low note,
// 1 = high note. With full entanglement at equal angles the two channels always agree.
// The same experiment runs on Quantinuum's Selene emulator through guppy/wek_chsh_guppy.py; its
// shot-estimated S arrives on /wek/guppy and is shown next to the exact one when present.

let wekOut, audio = null, nextTick = 0, remote = null;
const SQ2 = Math.SQRT2;

// ---- tiny state-vector simulator (2 qubits, amplitudes as [re, im] pairs) ----
function zeroState() { return { re: [1, 0, 0, 0], im: [0, 0, 0, 0] }; }
function applyRy(st, q, theta) {           // Ry(θ) = [[c, -s], [s, c]] (real)
  const c = Math.cos(theta / 2), s = Math.sin(theta / 2), re = st.re.slice(), im = st.im.slice(), bit = 1 << q;
  for (let i = 0; i < 4; i++) if (!(i & bit)) { const j = i | bit;
    re[i] = c * st.re[i] - s * st.re[j]; im[i] = c * st.im[i] - s * st.im[j];
    re[j] = s * st.re[i] + c * st.re[j]; im[j] = s * st.im[i] + c * st.im[j]; }
  return { re, im };
}
function applyCX(st, c, t) { const re = st.re.slice(), im = st.im.slice(), cb = 1 << c, tb = 1 << t; for (let i = 0; i < 4; i++) if ((i & cb) && !(i & tb)) { const j = i | tb; re[i] = st.re[j]; im[i] = st.im[j]; re[j] = st.re[i]; im[j] = st.im[i]; } return { re, im }; }
function cRy(st, c, t, theta) { st = applyRy(st, t, theta / 2); st = applyCX(st, c, t); st = applyRy(st, t, -theta / 2); return applyCX(st, c, t); }
function prepared(s) { let st = applyRy(zeroState(), 0, Math.PI / 2); return cRy(st, 0, 1, s * Math.PI); }
function rotated(st, a, b) { return applyRy(applyRy(st, 0, -2 * a), 1, -2 * b); }
function probs(st) { return st.re.map((r, i) => r * r + st.im[i] * st.im[i]); }
function E(st, a, b) { const p = probs(rotated(st, a, b)); return p[0] + p[3] - p[1] - p[2]; } // same minus different
function sampleShot(st, a, b) { const p = probs(rotated(st, a, b)); let r = Math.random(), i = 0; while (i < 3 && r > p[i]) { r -= p[i]; i++; } return [i & 1, (i >> 1) & 1]; }
function chsh(st, a0, b0) { const a1 = a0 + Math.PI / 4, b1 = b0 + Math.PI / 4; return { S: E(st, a0, b0) - E(st, a0, b1) + E(st, a1, b0) + E(st, a1, b1), parts: [E(st, a0, b0), E(st, a0, b1), E(st, a1, b0), E(st, a1, b1)] }; }
// Bell's local model: E_cl(θ) = 1 - 4|θ|/π on [-π/2, π/2] (triangle wave with period π), scaled by s
function Ecl(theta, s) { let t = ((theta % Math.PI) + Math.PI * 1.5) % Math.PI - Math.PI / 2; return s * (1 - 4 * Math.abs(t) / Math.PI); }
function chshCl(a0, b0, s) { const a1 = a0 + Math.PI / 4, b1 = b0 + Math.PI / 4; return Ecl(a0 - b0, s) - Ecl(a0 - b1, s) + Ecl(a1 - b0, s) + Ecl(a1 - b1, s); }
function concurrence(st) { // for pure 2-qubit states: 2|a00 a11 - a01 a10|
  const m = (i, j) => [st.re[i] * st.re[j] - st.im[i] * st.im[j], st.re[i] * st.im[j] + st.im[i] * st.re[j]];
  const x = m(0, 3), y = m(1, 2); return 2 * Math.hypot(x[0] - y[0], x[1] - y[1]);
}
window.quantumSelfTest = () => { const st = prepared(1); return { S_bell: chsh(st, 0, Math.PI / 8).S, S_product: chsh(prepared(0), 0, Math.PI / 8).S, C: concurrence(st), S_cl: chshCl(0, Math.PI / 8, 1) }; };

// ---- sketch ----
let state = { a0: 0, b0: Math.PI / 8, s: 1, st: prepared(1), q: null, cl: 0, shotLog: [] };
function setup() {
  createCanvas(windowWidth, windowHeight); colorMode(HSB, 360, 100, 100, 100); textFont('system-ui');
  wekOut = new WekOutput({ names: ['alice-angle', 'bob-angle', 'entangle'], smoothing: 0.5 });
  wekOut.bus.on('/wek/guppy', (args) => { remote = { S: args[0], parts: args.slice(1, 5), t: millis() }; });
  document.getElementById('snd').onclick = () => { if (!audio) { audio = new (window.AudioContext || window.webkitAudioContext)(); } else { audio.close(); audio = null; } document.getElementById('snd').textContent = audio ? '🔇 stop' : '🔊 sonify shots'; };
}
function update() {
  state.a0 = wekOut.get(0, 0) * Math.PI; state.b0 = Math.PI / 8 + wekOut.get(1, 0) * Math.PI; state.s = wekOut.get(2, 1);
  state.st = prepared(state.s); state.q = chsh(state.st, state.a0, state.b0); state.cl = chshCl(state.a0, state.b0, state.s);
}
function tone(freq, pan, t) { const o = audio.createOscillator(), g = audio.createGain(), p = audio.createStereoPanner ? audio.createStereoPanner() : null; o.type = 'triangle'; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18); o.connect(g); if (p) { p.pan.value = pan; g.connect(p); p.connect(audio.destination); } else g.connect(audio.destination); o.start(t); o.stop(t + 0.2); }
function draw() {
  update();
  background(230, 15, 8);
  const { a0, b0, s, st, q, cl } = state;
  // shots
  if (millis() > nextTick) { nextTick = millis() + 1000 / 6; const [A, B] = sampleShot(st, a0, b0); state.shotLog.push([A, B]); if (state.shotLog.length > 24) state.shotLog.shift();
    if (audio) { const t = audio.currentTime; tone(A ? 392 : 262, -0.8, t); tone(B ? 392 : 262, 0.8, t); } }
  // layout: below the HUD; side by side when wide, stacked when narrow
  // layout: everything below the HUD, panel height from the space available so the meter always fits
  const hudEl = document.querySelector('.hud'), top = (hudEl ? hudEl.getBoundingClientRect().bottom : 60) + 16;
  const W = width - 40, bh = Math.max(40, Math.min(90, height - top - 150));
  const amp = { x: 20, y: top, w: Math.min(W * 0.4, 320), h: bh };
  const gr = { x: amp.x + amp.w + 30, y: top, w: W - amp.w - 30, h: bh };
  const my = top + bh + 66, mh = 22;
  textSize(11);
  // 1. amplitudes
  const p = probs(st);
  fill(0, 0, 60); noStroke(); text('state |q1 q0⟩: bar = probability, hue = phase', amp.x, amp.y - 6);
  ['00', '01', '10', '11'].forEach((lab, i) => { const x = amp.x + i * amp.w / 4, ph = Math.atan2(st.im[i], st.re[i]); fill((ph * 180 / Math.PI + 560) % 360, 65, 95); rect(x, amp.y + amp.h - p[i] * amp.h, amp.w / 4 - 8, p[i] * amp.h, 4); fill(0, 0, 80); text('|' + lab + '⟩', x + 4, amp.y + amp.h + 14); });
  fill(0, 0, 60); text(`entanglement (concurrence) ${concurrence(st).toFixed(2)}`, amp.x, amp.y + amp.h + 32);
  // 2. correlation curve E(a−b): cosine (quantum) vs triangle (local model)
  stroke(0, 0, 30); strokeWeight(1); line(gr.x, gr.y + gr.h / 2, gr.x + gr.w, gr.y + gr.h / 2); noFill();
  stroke(0, 0, 45); strokeWeight(1.5); beginShape(); for (let i = 0; i <= 100; i++) { const th = -Math.PI / 2 + i * Math.PI / 100; vertex(gr.x + i * gr.w / 100, gr.y + gr.h / 2 - Ecl(th, s) * gr.h / 2); } endShape();
  stroke(200, 70, 95); beginShape(); for (let i = 0; i <= 100; i++) { const th = -Math.PI / 2 + i * Math.PI / 100; vertex(gr.x + i * gr.w / 100, gr.y + gr.h / 2 - E(st, th, 0) * gr.h / 2); } endShape();
  [[a0 - b0, 0], [a0 - b0 - Math.PI / 4, 1], [a0 + Math.PI / 4 - b0, 2]].forEach(([th, k]) => { let t = ((th + Math.PI / 2) % Math.PI + Math.PI) % Math.PI - Math.PI / 2; noStroke(); fill(k === 1 ? 0 : 140, 80, 100); circle(gr.x + (t + Math.PI / 2) / Math.PI * gr.w, gr.y + gr.h / 2 - E(st, t, 0) * gr.h / 2, 8); });
  noStroke(); fill(0, 0, 60); text(width < 900 ? 'E(a−b): quantum (blue) vs local model (grey)' : 'E(a−b): quantum cos 2(a−b) (blue) vs Bell\'s local model (grey); dots = CHSH settings', gr.x, gr.y - 6); text('−90°', gr.x, gr.y + gr.h + 14); text('+90°', gr.x + gr.w - 24, gr.y + gr.h + 14);
  // 3. CHSH meter
  fill(0, 0, 60); text(`CHSH  S = E(a0,b0) − E(a0,b1) + E(a1,b0) + E(a1,b1)`, 20, my - 20); text(`a0 ${deg(a0)}  a1 ${deg(a0 + Math.PI / 4)}   b0 ${deg(b0)}  b1 ${deg(b0 + Math.PI / 4)}`, 20, my - 6);
  fill(0, 0, 16); rect(20, my, W, mh, 6);
  const sx = (v) => 20 + W * Math.min(Math.abs(v), 3) / 3;
  fill(Math.abs(q.S) > 2 ? 140 : 200, 70, 90); rect(20, my, sx(q.S) - 20, mh, 6);
  stroke(0, 0, 50); strokeWeight(1); line(sx(2), my - 4, sx(2), my + mh + 4); line(sx(2 * SQ2), my - 4, sx(2 * SQ2), my + mh + 4); noStroke();
  fill(0, 0, 70); text('local bound 2', sx(2) - 70, my + mh + 14); text('2√2', sx(2 * SQ2) + 4, my + mh + 14);
  fill(0, 0, 100); textSize(20); text(`|S| = ${Math.abs(q.S).toFixed(3)}`, 20, my + mh + 40);
  textSize(11); fill(0, 0, 70); text(`best local model at these settings: ${Math.abs(cl).toFixed(3)}`, 20, my + mh + 58);
  let ly = my + mh + 74;
  if (remote && millis() - remote.t < 15000) { fill(45, 80, 100); text(`Selene emulator (Guppy, shots): S = ${remote.S.toFixed(3)}  E = ${remote.parts.map((v) => v.toFixed(2)).join(' ')}`, 20, ly); ly += 16; }
  // 4. shot log (only when there is room)
  if (height - ly > 40) {
  fill(0, 0, 60); text('sampled shots at a0, b0 (top Alice, bottom Bob; green = 1)', 20, ly + 4);
  state.shotLog.forEach(([A, B], i) => { const x = 20 + i * Math.min(22, (W - 20) / 24); fill(A ? 140 : 200, 60, 95); rect(x, ly + 12, 16, 9, 2); fill(B ? 140 : 200, 60, 95); rect(x, ly + 24, 16, 9, 2); });
  }
  const sst = wekOut.status; document.getElementById('st').textContent = sst ? `hub: ${sst.state} · a0 ${deg(a0)} b0 ${deg(b0)} s ${s.toFixed(2)}` : 'hub: not found (open the Wekinator hub sketch)';
}
function deg(r) { return (r * 180 / Math.PI).toFixed(0) + '°'; }
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
