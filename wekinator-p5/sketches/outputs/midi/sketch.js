// Output sketch: Wekinator outputs -> MIDI. Continuous outputs become control changes, a class output
// (or a DTW gesture) becomes a note. Shows a monitor of what is sent, so it is useful even with no device.
const CHANNEL = 0;                        // MIDI channel 1
const CCS = [1, 7, 74, 71, 10, 11];       // output i -> CC CCS[i]  (continuous outputs)
const SCALE = [60, 62, 64, 67, 69, 72, 74, 76]; // class k -> note SCALE[k]
let wekOut, midi = null, out = null, lastCC = [], log = [], noteOffAt = {};

function setup() {
  createCanvas(windowWidth, windowHeight); textFont('monospace');
  wekOut = new WekOutput({ smoothing: 0.3 });
  document.getElementById('ccs').textContent = CCS.join(', ');
  wekOut.onOutputs((vals) => { const s = wekOut.status; vals.forEach((v, i) => { const spec = s && s.outputs[i]; if (spec && spec.type === 'classification') playClass(Math.round(v)); else sendCC(i, v, spec); }); });
  wekOut.onGesture((cls) => playClass(cls));
  initMidi();
}
async function initMidi() {
  const warn = document.getElementById('midiwarn');
  if (!navigator.requestMIDIAccess) { warn.textContent = 'Web MIDI not available here (needs Chrome/Edge, outside a sandboxed frame). Monitor still shows messages.'; return; }
  try {
    midi = await navigator.requestMIDIAccess();
    const sel = document.getElementById('dev');
    const refresh = () => { sel.innerHTML = '<option value="">(monitor only)</option>'; for (const o of midi.outputs.values()) { const e = document.createElement('option'); e.value = o.id; e.textContent = o.name; sel.appendChild(e); } if (!out && midi.outputs.size) { sel.value = midi.outputs.values().next().value.id; sel.onchange(); } };
    sel.onchange = () => { out = midi.outputs.get(sel.value) || null; };
    midi.onstatechange = refresh; refresh();
    if (!midi.outputs.size) warn.textContent = 'No MIDI output devices found (a virtual port such as IAC / loopMIDI works).';
  } catch (e) { warn.textContent = 'MIDI access refused: ' + e.message; }
}
function send(bytes, label) { if (out) out.send(bytes); log.unshift(label); if (log.length > 14) log.pop(); }
function sendCC(i, v, spec) {
  const cc = CCS[i]; if (cc == null) return;
  const lo = spec ? spec.min : 0, hi = spec ? spec.max : 1, val = Math.round(constrain((v - lo) / ((hi - lo) || 1), 0, 1) * 127);
  if (lastCC[i] === val) return; lastCC[i] = val;
  send([0xb0 | CHANNEL, cc, val], `CC ${cc} ${val}`);
}
let lastClass = -1;
function playClass(k) {
  if (k === lastClass) return; lastClass = k;
  const n = SCALE[k % SCALE.length] + 12 * Math.floor(k / SCALE.length);
  send([0x90 | CHANNEL, n, 100], `note on ${n}`); noteOffAt[n] = millis() + 300;
}
function draw() {
  background(20, 22, 27);
  for (const n in noteOffAt) if (millis() > noteOffAt[n]) { send([0x80 | CHANNEL, +n, 0], `note off ${n}`); delete noteOffAt[n]; }
  // CC bars
  const hudEl = document.querySelector('.hud'), top = (hudEl ? hudEl.getBoundingClientRect().bottom : 60) + 16;
  const n = CCS.length, w = min((width - 40) / n, 120);
  for (let i = 0; i < n; i++) { const v = lastCC[i] || 0, x = 20 + i * w, h = max(40, height - top - 50); noStroke(); fill(38, 41, 49); rect(x, top, w - 10, h, 6); fill(94, 196, 255); rect(x, top + h - h * v / 127, w - 10, h * v / 127, 6); fill(232, 233, 238); textAlign(CENTER); text(`CC${CCS[i]} ${v}`, x + (w - 10) / 2, top + h + 16); }
  // monitor
  textAlign(LEFT); for (let i = 0; i < log.length; i++) { fill(232, 233, 238, 255 - i * 16); text(log[i], width - 150, top + i * 16); }
  const s = wekOut.status; document.getElementById('st').textContent = (out ? 'sending to ' + out.name : 'no device: monitor only') + (s ? ` · hub: ${s.state}` : ' · hub: not found');
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
