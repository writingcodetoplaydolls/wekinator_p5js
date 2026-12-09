// Everything in one page using p5 instance mode: an input sketch, the hub, and an output sketch.
// They still talk over the bus, so you can later move any of them to its own tab unchanged.

const inputSketch = (p) => {
  let wekIn;
  p.setup = () => { p.createCanvas(300, 300); wekIn = new WekInput({ names: ['x', 'y'] }); p.noStroke(); };
  p.draw = () => { p.background(20, 22, 27); wekIn.send([p.constrain(p.mouseX / p.width, 0, 1), p.constrain(p.mouseY / p.height, 0, 1)]); p.fill(94, 196, 255); p.circle(p.mouseX, p.mouseY, 16); };
};

const outputSketch = (p) => {
  const wekOut = new WekOutput({ smoothing: 0.5 });
  p.setup = () => { p.createCanvas(300, 300); p.colorMode(p.HSB, 1, 1, 1); p.noStroke(); };
  p.draw = () => {
    p.background(0.63, 0.15, 0.1);
    const hue = wekOut.get(0, 0.5), size = wekOut.get(1, 0.5), n = 3 + Math.round(wekOut.get(2, 0.3) * 9);
    p.fill(hue, 0.7, 1); p.push(); p.translate(150, 150); p.rotate(p.frameCount * 0.01);
    p.beginShape(); for (let i = 0; i < n; i++) p.vertex(Math.cos(i * p.TWO_PI / n) * (40 + size * 100), Math.sin(i * p.TWO_PI / n) * (40 + size * 100)); p.endShape(p.CLOSE); p.pop();
  };
};

new p5(inputSketch, 'in');
const wek = new Wekinator({ inputs: 2, outputs: 3 });
new WekinatorGUI(wek, { parent: '#hub' });
new p5(outputSketch, 'out');
