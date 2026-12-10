// Wekinator hub as a p5 sketch.
// Run this in one tab; run any input sketch and any output sketch in other tabs.
// They find each other over a BroadcastChannel named "wekinator" (same browser, same origin).

let wek, gui;
const history = []; // recent output values for the scope

function setup() {
  const c = createCanvas(360, 220);
  c.parent('scope');
  colorMode(HSB, 360, 100, 100, 100);

  wek = new Wekinator({
    inputs: 2,                       // adapts automatically to what the input sketch sends
    outputs: [                       // one learner per output, like the original
      { name: 'output-1', type: 'regression', min: 0, max: 1 },
      { name: 'output-2', type: 'regression', min: 0, max: 1 },
      { name: 'output-3', type: 'regression', min: 0, max: 1 },
    ],
    smoothing: 0.0,                  // 0..1 exponential smoothing of outputs (addition to Wekinator)
    // bus: { websocket: 'ws://localhost:8025' }   // uncomment to also talk real OSC via bridge/osc-bridge.js
  });
  gui = new WekinatorGUI(wek, { parent: '#panel' });

  wek.on('outputs', (vals) => { history.push(vals.slice()); if (history.length > width) history.shift(); });
}

function draw() {
  background(230, 15, 12);
  // output scope
  noFill();
  const n = wek.outputs.length;
  for (let k = 0; k < n; k++) {
    stroke((k * 360) / n, 70, 95); strokeWeight(1.5);
    beginShape();
    for (let i = 0; i < history.length; i++) {
      const o = wek.outputs[k];
      const v = o.type === 'classification' ? history[i][k] / Math.max(1, o.classes - 1) : (history[i][k] - o.min) / ((o.max - o.min) || 1);
      vertex(width - history.length + i, height - 10 - v * (height - 20));
    }
    endShape();
  }
  noStroke(); fill(0, 0, 60);
  text(wek.state === 'running' ? 'outputs' : 'outputs (idle)', 8, 16);
}
