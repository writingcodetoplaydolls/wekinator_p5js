// Input sketch: game controller -> 10 features, all 0..1.
//   [ left stick x, left stick y, right stick x, right stick y, trigger L2, trigger R2, A, B, X, Y ]
// Reads any controller the browser's Gamepad API sees (Xbox, PlayStation, Switch Pro, most USB pads;
// Chrome, Edge, Firefox, Safari). Press a button on the pad once so the page is allowed to see it.
// With no controller the on-screen pad works: drag the sticks, click the buttons, or use the keys
// WASD (left stick), IJKL (right stick), Q/E (triggers), 1 2 3 4 (A B X Y).
const NAMES = ['lx', 'ly', 'rx', 'ry', 'l2', 'r2', 'A', 'B', 'X', 'Y'];
const feat = [0.5, 0.5, 0.5, 0.5, 0, 0, 0, 0, 0, 0];
let wekIn, padIndex = -1, padName = '', drag = -1, lastSeen = 0;

function setup() {
  createCanvas(windowWidth, windowHeight);
  wekIn = new WekInput({ names: NAMES });
  const sel = document.getElementById('dev');
  sel.onchange = () => { padIndex = sel.value === '' ? -1 : +sel.value; };
  if (!navigator.getGamepads) document.getElementById('warn').textContent = 'Gamepad API not available here; the on-screen pad still works.';
  window.addEventListener('gamepadconnected', (e) => { refreshList(); if (padIndex < 0) { padIndex = e.gamepad.index; sel.value = String(padIndex); } });
  window.addEventListener('gamepaddisconnected', () => { refreshList(); if (!pads().some((p) => p && p.index === padIndex)) { padIndex = -1; sel.value = ''; } });
}
function pads() { try { return navigator.getGamepads ? Array.from(navigator.getGamepads()) : []; } catch (e) { return []; } }
function refreshList() {
  const sel = document.getElementById('dev'); sel.innerHTML = '<option value="">(on-screen pad)</option>';
  for (const p of pads()) if (p) { const o = document.createElement('option'); o.value = p.index; o.textContent = p.id.slice(0, 40); sel.appendChild(o); }
  sel.value = padIndex < 0 ? '' : String(padIndex);
}
const u = (axis) => constrain((axis + 1) / 2, 0, 1);               // -1..1 -> 0..1
const bv = (b) => (b ? (typeof b === 'object' ? b.value : +b) : 0); // button or trigger value
function readPad() {
  const p = pads()[padIndex]; if (!p) return false;
  padName = p.id; lastSeen = millis();
  const ax = p.axes, bt = p.buttons;
  feat[0] = u(ax[0] || 0); feat[1] = u(-(ax[1] || 0)); feat[2] = u(ax[2] || 0); feat[3] = u(-(ax[3] || 0));
  feat[4] = bv(bt[6]); feat[5] = bv(bt[7]);                         // standard mapping: 6 = L2, 7 = R2
  feat[6] = bv(bt[0]); feat[7] = bv(bt[1]); feat[8] = bv(bt[2]); feat[9] = bv(bt[3]);
  return true;
}
function readKeys() {
  const k = (c) => keyIsDown(c.toUpperCase().charCodeAt(0));   // p5 tracks held keys by key code
  if (k('a') || k('d')) feat[0] = k('a') ? 0 : 1; if (k('w') || k('s')) feat[1] = k('s') ? 0 : 1;
  if (k('j') || k('l')) feat[2] = k('j') ? 0 : 1; if (k('i') || k('k')) feat[3] = k('k') ? 0 : 1;
  feat[4] = k('q') ? 1 : feat[4] * 0.8; feat[5] = k('e') ? 1 : feat[5] * 0.8;
  ['1', '2', '3', '4'].forEach((c, i) => { if (k(c)) feat[6 + i] = 1; });
}
// on-screen layout
function stickPos(i) { return [width * (i === 0 ? 0.28 : 0.72), height * 0.58]; }
function stickR() { return min(width, height) * 0.16; }
function btnPos(i) { const [x, y] = stickPos(1); const cy = y + stickR() * 2.1, d = stickR() * 0.5; return [[x, cy + d], [x + d, cy], [x - d, cy], [x, cy - d]][i]; } // A B X Y diamond below the right stick
function trigRect(i) { return { x: width * (i === 0 ? 0.08 : 0.88), y: height * 0.2, w: width * 0.04, h: height * 0.5 }; }

function draw() {
  background(20, 22, 27);
  const live = padIndex >= 0 && readPad();
  if (!live) { if (drag < 0) { for (let i = 0; i < 4; i++) feat[i] += (0.5 - feat[i]) * 0.25; } if (!mouseIsPressed) for (let i = 6; i < 10; i++) feat[i] = 0; readKeys(); }
  wekIn.send(feat);
  // sticks
  for (let s = 0; s < 2; s++) {
    const [x, y] = stickPos(s), r = stickR();
    noFill(); stroke(58, 62, 73); strokeWeight(3); circle(x, y, r * 2);
    const px = x + (feat[s * 2] - 0.5) * 2 * r * 0.8, py = y - (feat[s * 2 + 1] - 0.5) * 2 * r * 0.8;
    stroke(94, 196, 255, 120); line(x, y, px, py); noStroke(); fill(94, 196, 255); circle(px, py, r * 0.35);
    fill(154, 159, 174); textAlign(CENTER); textSize(12); text(`${NAMES[s * 2]} ${feat[s * 2].toFixed(2)}   ${NAMES[s * 2 + 1]} ${feat[s * 2 + 1].toFixed(2)}`, x, y + r + 22);
  }
  // triggers
  for (let t = 0; t < 2; t++) { const r = trigRect(t); noStroke(); fill(42, 46, 56); rect(r.x, r.y, r.w, r.h, 6); fill(91, 217, 138); rect(r.x, r.y + r.h * (1 - feat[4 + t]), r.w, r.h * feat[4 + t], 6); fill(154, 159, 174); textAlign(CENTER); text(`${NAMES[4 + t]} ${feat[4 + t].toFixed(2)}`, r.x + r.w / 2, r.y + r.h + 18); }
  // buttons
  const names = ['A', 'B', 'X', 'Y'], cols = [[91, 217, 138], [255, 92, 108], [94, 196, 255], [255, 200, 87]];
  for (let i = 0; i < 4; i++) { const [x, y] = btnPos(i); const on = feat[6 + i] > 0.5; noStroke(); fill(cols[i][0], cols[i][1], cols[i][2], on ? 255 : 70); circle(x, y, stickR() * 0.5); fill(on ? 20 : 220); textAlign(CENTER, CENTER); text(names[i], x, y); }
  textAlign(LEFT, BASELINE);
  const s = wekIn.status;
  document.getElementById('st').textContent = (live ? `controller: ${padName.slice(0, 32)} · ` : 'on-screen pad · ') + (s ? `hub: ${s.state} · ${s.examples} examples` : 'hub: not found (open the Wekinator hub sketch)');
}
function hit() {
  for (let s = 0; s < 2; s++) { const [x, y] = stickPos(s); if (dist(mouseX, mouseY, x, y) < stickR()) return { kind: 'stick', i: s }; }
  for (let i = 0; i < 4; i++) { const [x, y] = btnPos(i); if (dist(mouseX, mouseY, x, y) < stickR() * 0.3) return { kind: 'btn', i }; }
  for (let t = 0; t < 2; t++) { const r = trigRect(t); if (mouseX > r.x && mouseX < r.x + r.w && mouseY > r.y && mouseY < r.y + r.h) return { kind: 'trig', i: t }; }
  return null;
}
function mousePressed() { const h = hit(); if (!h) return; if (h.kind === 'btn') feat[6 + h.i] = 1; else { drag = h.kind === 'stick' ? h.i : 2 + h.i; mouseDragged(); } }
function mouseDragged() {
  if (drag < 0) return;
  if (drag < 2) { const [x, y] = stickPos(drag), r = stickR() * 0.8; feat[drag * 2] = constrain(0.5 + (mouseX - x) / (2 * r), 0, 1); feat[drag * 2 + 1] = constrain(0.5 - (mouseY - y) / (2 * r), 0, 1); }
  else { const r = trigRect(drag - 2); feat[4 + drag - 2] = constrain(1 - (mouseY - r.y) / r.h, 0, 1); }
}
function mouseReleased() { drag = -1; }
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
