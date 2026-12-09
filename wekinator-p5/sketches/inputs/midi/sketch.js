// Input sketch: MIDI in -> features. Works with a real controller through Web MIDI (Chrome / Edge),
// and always with the on-screen keyboard + CC sliders (computer keys: A W S E D F T G Y H U J K, Z/X octave).
//
// Feature vector (edit CCS to taste):  [ note/127, velocity/127, pitchbend 0..1, cc[0]/127, cc[1]/127, ... ]
const CCS = [1, 7, 74, 71];          // which continuous controllers become features
const feat = { note: 60, vel: 0, bend: 0.5, cc: CCS.map(() => 0) };
let wekIn, midi = null, input = null, octave = 4, held = new Set(), lastMsg = '', flash = {};
const KEYS = 'awsedftgyhujk';        // chromatic from C

function setup() {
  createCanvas(windowWidth, windowHeight);
  wekIn = new WekInput({ names: ['note', 'velocity', 'bend', ...CCS.map((c) => 'cc' + c)] });
  document.getElementById('ccs').textContent = CCS.join(', ');
  initMidi();
}

async function initMidi() {
  const warn = document.getElementById('midiwarn');
  if (!navigator.requestMIDIAccess) { warn.textContent = 'Web MIDI not available here (needs Chrome/Edge, outside a sandboxed frame). Virtual keyboard still works.'; return; }
  try {
    midi = await navigator.requestMIDIAccess();
    const sel = document.getElementById('dev');
    const refresh = () => {
      sel.innerHTML = '<option value="">(virtual keyboard only)</option>';
      for (const inp of midi.inputs.values()) { const o = document.createElement('option'); o.value = inp.id; o.textContent = inp.name; sel.appendChild(o); }
      if (!input && midi.inputs.size) { sel.value = midi.inputs.values().next().value.id; sel.onchange(); }
    };
    sel.onchange = () => { if (input) input.onmidimessage = null; input = midi.inputs.get(sel.value) || null; if (input) input.onmidimessage = onMidi; };
    midi.onstatechange = refresh; refresh();
    if (!midi.inputs.size) warn.textContent = 'No MIDI input devices found. Plug one in, or play the virtual keyboard.';
  } catch (e) { warn.textContent = 'MIDI access refused: ' + e.message + '. Virtual keyboard still works.'; }
}

function onMidi(e) {
  const [status, d1, d2] = e.data, type = status & 0xf0;
  if (type === 0x90 && d2 > 0) noteOn(d1, d2);
  else if (type === 0x80 || (type === 0x90 && d2 === 0)) noteOff(d1);
  else if (type === 0xb0) { const i = CCS.indexOf(d1); if (i >= 0) feat.cc[i] = d2; lastMsg = `CC ${d1} = ${d2}`; }
  else if (type === 0xe0) { feat.bend = ((d2 << 7) | d1) / 16383; lastMsg = `bend ${feat.bend.toFixed(2)}`; }
}
function noteOn(n, v) { feat.note = n; feat.vel = v; held.add(n); flash[n] = 1; lastMsg = `note ${n} vel ${v}`; }
function noteOff(n) { held.delete(n); if (!held.size) feat.vel = 0; }

function draw() {
  background(20, 22, 27);
  wekIn.send([feat.note / 127, feat.vel / 127, feat.bend, ...feat.cc.map((v) => v / 127)]);
  drawKeyboard(); drawSliders();
  const s = wekIn.status;
  document.getElementById('st').textContent = (lastMsg ? lastMsg + ' · ' : '') + (s ? `hub: ${s.state} · ${s.examples} examples` : 'hub: not found');
}

// ---- on-screen keyboard (2 octaves) ----
function hudBottom() { const h = document.querySelector('.hud'); return (h ? h.getBoundingClientRect().bottom : 60) + 14; }
function kbRect() { const top = sliderRect(0).y + sliderRect(0).h + 48; return { x: 20, y: top, w: min(width - 40, 900), h: max(60, min(height - top - 16, 220)) }; }
function drawKeyboard() {
  const r = kbRect(), base = octave * 12, white = [0, 2, 4, 5, 7, 9, 11], ww = r.w / 14;
  noStroke();
  for (let o = 0; o < 2; o++) for (let i = 0; i < 7; i++) { const n = base + o * 12 + white[i]; const on = held.has(n) || flash[n] > 0; fill(on ? color(94, 196, 255) : 235); rect(r.x + (o * 7 + i) * ww + 1, r.y, ww - 2, r.h, 0, 0, 6, 6); }
  for (let o = 0; o < 2; o++) for (let i = 0; i < 7; i++) { if ([0, 1, 3, 4, 5].includes(i)) { const n = base + o * 12 + white[i] + 1; const on = held.has(n) || flash[n] > 0; fill(on ? color(94, 196, 255) : 30); rect(r.x + (o * 7 + i) * ww + ww * 0.65, r.y, ww * 0.7, r.h * 0.6, 0, 0, 4, 4); } }
  for (const k in flash) flash[k] = max(0, flash[k] - 0.06);
  fill(154, 159, 174); textAlign(LEFT); text(`octave ${octave} (Z / X)  ·  keys A W S E D F T G Y H U J K`, r.x, r.y - 8);
}
function keyAt(mx, my) {
  const r = kbRect(); if (mx < r.x || mx > r.x + r.w || my < r.y || my > r.y + r.h) return -1;
  const ww = r.w / 14, white = [0, 2, 4, 5, 7, 9, 11], base = octave * 12;
  const wi = floor((mx - r.x) / ww), o = floor(wi / 7), i = wi % 7;
  if (my < r.y + r.h * 0.6) { // black keys
    const fx = (mx - r.x) / ww - wi;
    if (fx > 0.65 && [0, 1, 3, 4, 5].includes(i)) return base + o * 12 + white[i] + 1;
    if (fx < 0.35 && i > 0 && [0, 1, 3, 4, 5].includes(i - 1)) return base + o * 12 + white[i - 1] + 1;
  }
  return base + o * 12 + white[i];
}
// ---- on-screen CC sliders ----
function sliderRect(i) { const n = CCS.length, w = min((width - 40) / n, 160); return { x: 20 + i * w, y: hudBottom(), w: w - 12, h: 24 }; }
function drawSliders() {
  for (let i = 0; i < CCS.length; i++) { const r = sliderRect(i); noStroke(); fill(38, 41, 49); rect(r.x, r.y, r.w, r.h, 6); fill(94, 196, 255); rect(r.x, r.y, r.w * feat.cc[i] / 127, r.h, 6); fill(232, 233, 238); textAlign(LEFT); text(`CC${CCS[i]} ${feat.cc[i]}`, r.x + 6, r.y + 16); }
  const r = sliderRect(0); fill(154, 159, 174); text('pitch bend: mouse wheel over the keyboard', r.x, r.y + r.h + 18);
}
let mouseNote = -1, dragSlider = -1;
function mousePressed() {
  for (let i = 0; i < CCS.length; i++) { const r = sliderRect(i); if (mouseX >= r.x && mouseX <= r.x + r.w && mouseY >= r.y && mouseY <= r.y + r.h) { dragSlider = i; mouseDragged(); return; } }
  const n = keyAt(mouseX, mouseY); if (n >= 0) { mouseNote = n; const r = kbRect(); noteOn(n, round(map(mouseY, r.y, r.y + r.h, 60, 127, true))); }
}
function mouseDragged() { if (dragSlider >= 0) { const r = sliderRect(dragSlider); feat.cc[dragSlider] = round(constrain((mouseX - r.x) / r.w, 0, 1) * 127); lastMsg = `CC ${CCS[dragSlider]} = ${feat.cc[dragSlider]}`; } }
function mouseReleased() { dragSlider = -1; if (mouseNote >= 0) { noteOff(mouseNote); mouseNote = -1; } }
function mouseWheel(e) { feat.bend = constrain(feat.bend - e.delta / 2000, 0, 1); lastMsg = `bend ${feat.bend.toFixed(2)}`; return false; }
function keyPressed() {
  const i = KEYS.indexOf(key.toLowerCase());
  if (i >= 0 && !held.has(octave * 12 + i)) noteOn(octave * 12 + i, 100);
  if (key === 'z') octave = max(1, octave - 1); if (key === 'x') octave = min(7, octave + 1);
  if (key === ' ') wekIn.control(wekIn.hubState === 'running' ? 'stopRunning' : 'startRunning');
}
function keyReleased() { const i = KEYS.indexOf(key.toLowerCase()); if (i >= 0) noteOff(octave * 12 + i); }
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
