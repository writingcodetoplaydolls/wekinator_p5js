// Output sketch: the hub's class output picks a shape. Finds the classification output from the hub's status,
// so it works beside continuous outputs (here hue, spin, twist, then "shape").
let wekOut, cls = 0, bump = 0;
const names = ['circle', 'square', 'triangle', 'star'];
function classIndex() { const s = wekOut.status; if (!s) return -1; return s.outputs.findIndex((o) => o.type === 'classification'); }
function setup() { createCanvas(windowWidth, windowHeight); wekOut = new WekOutput(); wekOut.onOutputs((v) => { const i = classIndex(); if (i < 0) return; const c = round(v[i]); if (c !== cls) bump = 1; cls = c; }); textAlign(CENTER, CENTER); }
function draw() {
  background(20, 22, 27);
  const s = min(width, height) * (0.25 + bump * 0.08); bump = max(0, bump - 0.04);
  push(); translate(width / 2, height / 2); noStroke(); fill(94 + cls * 40, 196 - cls * 30, 255 - cls * 40);
  if (cls === 0) circle(0, 0, s); else if (cls === 1) rectMode(CENTER), rect(0, 0, s, s, 12); else if (cls === 2) triangle(-s / 2, s / 2, s / 2, s / 2, 0, -s / 2);
  else { beginShape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? s / 4 : s / 2, a = -HALF_PI + i * PI / 5; vertex(cos(a) * r, sin(a) * r); } endShape(CLOSE); }
  pop();
  fill(232, 233, 238); textSize(18); text(names[cls] || `class ${cls + 1}`, width / 2, height * 0.85);
  const st = wekOut.status; document.getElementById('st').textContent = st ? `hub: ${st.state}` + (classIndex() < 0 ? ' · no class output in this hub' : '') : 'hub: not found (open the Wekinator hub sketch)';
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
