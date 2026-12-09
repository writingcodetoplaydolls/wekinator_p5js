// Output sketch: a p5 particle swarm shaped by three continuous outputs.
let wekOut; const ps = [];
function setup() { createCanvas(windowWidth, windowHeight); colorMode(HSB, 1, 1, 1, 1); noStroke(); wekOut = new WekOutput({ names: ['hue', 'speed', 'spread'], smoothing: 0.5 }); for (let i = 0; i < 400; i++) ps.push({ a: random(TWO_PI), r: random(), v: random(0.5, 1.5) }); }
function draw() {
  background(0.63, 0.15, 0.1, 0.25);
  const hue = wekOut.get(0, 0.55), speed = wekOut.get(1, 0.3), spread = wekOut.get(2, 0.4);
  const R = min(width, height) * (0.1 + spread * 0.45);
  for (const p of ps) {
    p.a += 0.002 + speed * 0.04 * p.v; const rr = R * (0.3 + p.r) + sin(frameCount * 0.02 + p.a * 3) * 10;
    fill((hue + p.r * 0.15) % 1, 0.7, 1, 0.8); circle(width / 2 + cos(p.a) * rr, height / 2 + sin(p.a) * rr * 0.7, 2 + 5 * p.r);
  }
  const s = wekOut.status; document.getElementById('st').textContent = s ? `hub: ${s.state} · outputs ${wekOut.values.map((v) => v.toFixed(2)).join(' ')}` : 'hub: not found (open the Wekinator hub sketch)';
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
