// Input sketch: four virtual knobs -> 4 features. Stands in for a hardware controller / sensor board.
let wekIn;
const knobs = [0.2, 0.5, 0.8, 0.35];
let sel = 0, dragging = -1;

function setup() { createCanvas(windowWidth, windowHeight); wekIn = new WekInput({ names: ['knob-1', 'knob-2', 'knob-3', 'knob-4'] }); }

function knobPos(i) { return [width * (i + 1) / (knobs.length + 1), height * 0.55]; }

function draw() {
  background(20, 22, 27);
  wekIn.send(knobs);
  const r = min(width / 10, 70);
  for (let i = 0; i < knobs.length; i++) {
    const [x, y] = knobPos(i);
    noFill(); stroke(58, 62, 73); strokeWeight(8); arc(x, y, r * 2, r * 2, PI * 0.75, PI * 2.25);
    stroke(i === sel ? color(94, 196, 255) : color(150, 160, 180)); arc(x, y, r * 2, r * 2, PI * 0.75, PI * 0.75 + knobs[i] * PI * 1.5);
    const a = PI * 0.75 + knobs[i] * PI * 1.5; stroke(232, 233, 238); strokeWeight(3); line(x + cos(a) * r * 0.5, y + sin(a) * r * 0.5, x + cos(a) * r * 0.85, y + sin(a) * r * 0.85);
    noStroke(); fill(154, 159, 174); textAlign(CENTER); text(`knob-${i + 1}  ${knobs[i].toFixed(2)}`, x, y + r + 28);
  }
  const s = wekIn.status;
  document.getElementById('st').textContent = s ? `hub: ${s.state} · ${s.examples} examples` : 'hub: not found (open the Wekinator hub sketch)';
}

function nearest() { let b = -1, bd = 1e9; for (let i = 0; i < knobs.length; i++) { const [x, y] = knobPos(i); const d = dist(mouseX, mouseY, x, y); if (d < bd && d < 90) { bd = d; b = i; } } return b; }
function mousePressed() { const i = nearest(); if (i >= 0) { sel = i; dragging = i; } }
function mouseDragged() { if (dragging >= 0) knobs[dragging] = constrain(knobs[dragging] - movedY / 200, 0, 1); }
function mouseReleased() { dragging = -1; }
function keyPressed() {
  if (keyCode === LEFT_ARROW) sel = (sel + knobs.length - 1) % knobs.length;
  if (keyCode === RIGHT_ARROW) sel = (sel + 1) % knobs.length;
  if (keyCode === UP_ARROW) knobs[sel] = min(1, knobs[sel] + 0.05);
  if (keyCode === DOWN_ARROW) knobs[sel] = max(0, knobs[sel] - 0.05);
  if (key === 'r') wekIn.control('startRecording'); if (key === 's') wekIn.control('stopRecording'); if (key === 't') wekIn.control('train');
  if (key === ' ') wekIn.control(wekIn.hubState === 'running' ? 'stopRunning' : 'startRunning');
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
