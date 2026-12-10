// Input sketch: mouse position -> 2 features. Any sketch that calls wekIn.send([...]) is an input sketch.
let wekIn;
const trail = [];

function setup() {
  createCanvas(windowWidth, windowHeight);
  wekIn = new WekInput({ names: ['mouse-x', 'mouse-y'] });
  noStroke();
}

function draw() {
  background(20, 22, 27, 90);
  const x = constrain(mouseX / width, 0, 1), y = constrain(mouseY / height, 0, 1);
  wekIn.send([x, y]);

  trail.push([mouseX, mouseY]); if (trail.length > 40) trail.shift();
  for (let i = 0; i < trail.length; i++) { fill(94, 196, 255, (i / trail.length) * 180); circle(trail[i][0], trail[i][1], 4 + 14 * i / trail.length); }

  const s = wekIn.status;
  document.getElementById('st').textContent = s ? `hub: ${s.state} · ${s.examples} examples` : 'hub: not found (open the Wekinator hub sketch)';
}

// Optional: remote-control the hub from the input sketch, like Wekinator's OSC control API.
function keyPressed() {
  if (key === 'r') wekIn.control('startRecording');
  if (key === 's') wekIn.control('stopRecording');
  if (key === 't') wekIn.control('train');
  if (key === ' ') wekIn.control(wekIn.hubState === 'running' ? 'stopRunning' : 'startRunning');
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
