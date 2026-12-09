// Input sketch for dynamic time warping: a stroke is one gesture.
// Press 1-4 to pick which gesture you are teaching, 0 to switch to recognising. Draw with the mouse.
let wekIn, stroke_ = [], mode = 0; // mode 0 = recognise, 1..4 = record gesture class (mode-1)
let flash = 0, lastHit = null;

function setup() { createCanvas(windowWidth, windowHeight); wekIn = new WekInput({ names: ['pen-x', 'pen-y'] }); wekIn.bus.on('/wek/outputs/dtw', (a) => { lastHit = a; flash = 1; }); }

function draw() {
  background(20, 22, 27);
  if (mouseIsPressed) { wekIn.send([constrain(mouseX / width, 0, 1), constrain(mouseY / height, 0, 1)]); stroke_.push([mouseX, mouseY]); }
  noFill(); stroke(mode ? color(255, 92, 108) : color(94, 196, 255)); strokeWeight(4); beginShape(); for (const p of stroke_) vertex(p[0], p[1]); endShape();
  if (flash > 0) { noStroke(); fill(91, 217, 138, flash * 255); textSize(48); textAlign(CENTER, CENTER); text(`gesture ${lastHit[0] + 1}`, width / 2, height / 2); flash -= 0.02; textSize(12); }
  const s = wekIn.status;
  document.getElementById('st').textContent = (mode ? `RECORDING gesture ${mode}` : 'recognise mode') + (s ? ` · hub: ${s.state} · ${s.examples} examples` : ' · hub: not found');
}
function mousePressed() { stroke_ = []; wekIn.control('startGesture', mode ? [mode - 1] : []); }
function mouseReleased() { wekIn.control('endGesture'); }
function keyPressed() { if (key >= '0' && key <= '4') mode = +key; if (key === ' ') wekIn.control(wekIn.hubState === 'running' ? 'stopRunning' : 'startRunning'); }
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
