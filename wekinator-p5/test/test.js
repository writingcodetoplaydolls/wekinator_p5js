// Node tests for the learners and the hub. Run: node test/test.js
global.performance = global.performance || { now: () => Date.now() };
const Wekinator = require('../lib/wekinator.js');
const { KNN, NeuralNet, LinearRegression, NaiveBayes, DTW } = Wekinator.models;
let fails = 0;
function check(name, cond, info) { console.log((cond ? 'PASS ' : 'FAIL ') + name + (info != null ? '  (' + info + ')' : '')); if (!cond) fails++; }
function rnd(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
const R = rnd(7);

// --- kNN classification: 4 quadrants ---
{
  const X = [], y = [];
  for (let i = 0; i < 200; i++) { const a = R(), b = R(); X.push([a, b]); y.push((a > 0.5 ? 1 : 0) + (b > 0.5 ? 2 : 0)); }
  const m = new KNN({ k: 1 }); m.train(X, y);
  let ok = 0; for (let i = 0; i < 200; i++) { const a = R(), b = R(); if (m.predict([a, b]) === (a > 0.5 ? 1 : 0) + (b > 0.5 ? 2 : 0)) ok++; }
  check('kNN quadrant accuracy > 90%', ok > 180, ok + '/200');
  const j = JSON.parse(JSON.stringify(m)); const m2 = KNN.fromJSON(j); check('kNN round-trips through JSON', m2.predict([0.9, 0.9]) === 3);
}
// --- Naive Bayes ---
{
  const X = [], y = [];
  for (let i = 0; i < 300; i++) { const c = i % 3; X.push([c * 2 + (R() - 0.5), -c + (R() - 0.5) * 0.5]); y.push(c); }
  const m = new NaiveBayes(); m.train(X, y);
  check('NaiveBayes classifies cluster centres', m.predict([0, 0]) === 0 && m.predict([2, -1]) === 1 && m.predict([4, -2]) === 2);
}
// --- Linear & polynomial regression ---
{
  const X = [], y = [];
  for (let i = 0; i < 100; i++) { const a = R() * 2 - 1, b = R() * 2 - 1; X.push([a, b]); y.push(3 * a - 2 * b + 0.5); }
  const m = new LinearRegression({ degree: 1 }); const s = m.train(X, y);
  check('Linear regression recovers plane', Math.abs(m.predict([0.3, -0.4]) - (0.9 + 0.8 + 0.5)) < 1e-3, 'loss ' + s.loss.toExponential(2));
  const y2 = X.map(([a, b]) => a * a + a * b - b + 1);
  const p = new LinearRegression({ degree: 2 }); p.train(X, y2);
  check('Polynomial regression fits quadratic', Math.abs(p.predict([0.5, 0.5]) - (0.25 + 0.25 - 0.5 + 1)) < 1e-3);
  const p2 = LinearRegression.fromJSON(JSON.parse(JSON.stringify(p))); check('Poly round-trips JSON', Math.abs(p2.predict([0.5, 0.5]) - p.predict([0.5, 0.5])) < 1e-12);
}
// --- Neural net regression on a nonlinear function ---
{
  const X = [], y = [];
  for (let i = 0; i < 150; i++) { const a = R(), b = R(); X.push([a, b]); y.push(Math.sin(a * 6) * 0.5 + 0.5 * b); }
  const m = new NeuralNet({ hidden: [8], epochs: 400 }); const t0 = Date.now(); const s = m.train(X, y); const ms = Date.now() - t0;
  let se = 0; for (let i = 0; i < 100; i++) { const a = R(), b = R(); se += (m.predict([a, b]) - (Math.sin(a * 6) * 0.5 + 0.5 * b)) ** 2; }
  const rmse = Math.sqrt(se / 100);
  check('NN regression rmse < 0.1 on held-out', rmse < 0.1, 'rmse ' + rmse.toFixed(3) + ', ' + ms + 'ms');
  const m2 = NeuralNet.fromJSON(JSON.parse(JSON.stringify(m))); check('NN round-trips JSON', Math.abs(m2.predict([0.2, 0.7]) - m.predict([0.2, 0.7])) < 1e-12);
}
// --- Neural net classifier (XOR-ish) ---
{
  const X = [], y = [];
  for (let i = 0; i < 200; i++) { const a = R(), b = R(); X.push([a, b]); y.push((a > 0.5) !== (b > 0.5) ? 1 : 0); }
  const m = new NeuralNet({ mode: 'classification', numClasses: 2, hidden: [8], epochs: 300 }); m.train(X, y);
  let ok = 0; for (let i = 0; i < 200; i++) { const a = R(), b = R(); if (m.predict([a, b]) === ((a > 0.5) !== (b > 0.5) ? 1 : 0)) ok++; }
  check('NN classifier learns XOR > 90%', ok > 180, ok + '/200');
}
// --- DTW ---
{
  const circle = (n, phase = 0, noise = 0) => Array.from({ length: n }, (_, i) => { const t = phase + (i / n) * Math.PI * 2; return [0.5 + 0.4 * Math.cos(t) + (R() - 0.5) * noise, 0.5 + 0.4 * Math.sin(t) + (R() - 0.5) * noise]; });
  const line = (n, noise = 0) => Array.from({ length: n }, (_, i) => [i / n + (R() - 0.5) * noise, 0.5 + (R() - 0.5) * noise]);
  const zig = (n, noise = 0) => Array.from({ length: n }, (_, i) => [i / n + (R() - 0.5) * noise, (i % 10 < 5 ? 0.2 : 0.8) + (R() - 0.5) * noise]);
  const d = new DTW({ length: 32 });
  d.addTemplate(0, circle(40)); d.addTemplate(0, circle(60, 0, 0.05)); d.addTemplate(1, line(30)); d.addTemplate(1, line(50, 0.05)); d.addTemplate(2, zig(40));
  const r1 = d.classify(circle(55, 0, 0.08)), r2 = d.classify(line(25, 0.08)), r3 = d.classify(zig(70, 0.05));
  check('DTW recognises circle / line / zigzag', r1.cls === 0 && r2.cls === 1 && r3.cls === 2, [r1.distance, r2.distance, r3.distance].map((v) => v.toFixed(3)).join(' '));
  check('DTW distance to own class is small', r1.distance < 0.1 && r2.distance < 0.1);
  check('DTW separates classes', r1.distances[1] > r1.distance * 2);
}
// --- Hub state machine (no DOM, bus with no transports) ---
{
  const wek = new Wekinator({ inputs: ['x', 'y'], outputs: [{ name: 'hue', min: 0, max: 1 }, { name: 'shape', classes: 3 }], bus: { broadcast: false, frames: false } });
  const received = []; wek.bus.onOutputs((a) => received.push(a));
  check('hub starts idle', wek.state === 'idle' && wek.outputs.length === 2);
  // round 1: top-left -> hue 0.1, class 0
  wek.setOutputs([0.1, 0]); wek.startRecording(); for (let i = 0; i < 20; i++) wek.setInputs([0.1 + R() * 0.1, 0.1 + R() * 0.1]); wek.stopRecording();
  // round 2: bottom-right -> hue 0.9, class 2
  wek.setOutputs([0.9, 2]); wek.startRecording(); for (let i = 0; i < 20; i++) wek.setInputs([0.8 + R() * 0.1, 0.8 + R() * 0.1]); wek.stopRecording();
  check('examples recorded from inputs while recording', wek.examples.length === 40);
  check('run refused before training', wek.startRunning() === false);
  check('train succeeds', wek.train() === true && wek.trained);
  wek.startRunning(); wek.setInputs([0.85, 0.85]);
  const out = wek.currentOutputs;
  check('running produces sensible outputs', Math.abs(out[0] - 0.9) < 0.15 && out[1] === 2, JSON.stringify(out.map((v) => +v.toFixed(3))));
  check('outputs broadcast on the bus', received.length > 0 && received[received.length - 1][1] === 2);
  wek.deleteLastRecording(); check('deleteLastRecording removes a whole round', wek.examples.length === 20);
  // control messages
  wek.handleControl('deleteAllExamples', []); check('control deleteAllExamples', wek.examples.length === 0 && !wek.trained && wek.state === 'idle');
  wek.handleControl('outputs', [0.5, 1]); check('control outputs sets targets', wek.outputs[0].value === 0.5 && wek.outputs[1].value === 1);
  wek.handleControl('startRecording', []); wek.setInputs([0.5, 0.5]); wek.handleControl('stopRecording', []); check('control record cycle', wek.examples.length === 1 && wek.state === 'idle');
  wek.setModelType(0, 'poly'); wek.train(); check('model type switch to poly trains', wek.outputs[0].model && wek.outputs[0].model.type === 'poly');
  const json = JSON.stringify(wek); const wek2 = new Wekinator({ bus: { broadcast: false, frames: false } }); wek2.fromJSON(json);
  check('project round-trips JSON', wek2.inputNames.length === 2 && wek2.outputs[1].classes === 3 && wek2.examples.length === 1 && wek2.trained);
  // input count adapts to what input sketch sends
  wek2.setInputs([1, 2, 3]); check('input count adapts and clears data', wek2.inputNames.length === 3 && wek2.examples.length === 0);
  wek.dispose(); wek2.dispose();
}
// --- DTW hub ---
{
  const wek = new Wekinator({ inputs: 2, dtw: true, gestures: 2, bus: { broadcast: false, frames: false } });
  const hits = []; wek.on('gesture', (g) => hits.push(g.cls));
  const circ = (n) => Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2; return [0.5 + 0.4 * Math.cos(t), 0.5 + 0.4 * Math.sin(t)]; });
  const ln = (n) => Array.from({ length: n }, (_, i) => [i / n, 0.5]);
  wek.startDtwRecording(0); circ(40).forEach((p) => wek.setInputs(p)); wek.stopDtwRecording();
  wek.startDtwRecording(1); ln(40).forEach((p) => wek.setInputs(p)); wek.stopDtwRecording();
  check('DTW hub records templates', wek.dtw.templates.length === 2 && wek.gestures[0].count === 1);
  wek.dtw.threshold = 0.08; wek.train(); wek.startRunning(); wek.dtwBuffer = [];
  circ(50).forEach((p) => wek.setInputs([p[0] + (R() - 0.5) * 0.03, p[1] + (R() - 0.5) * 0.03]));
  check('DTW hub fires gesture 0 while running a circle', hits.includes(0) && !hits.includes(1), JSON.stringify(hits));
  wek.dispose();
}
// --- RapidLib learners (optional: run with RAPIDLIB_JS=/path/to/RapidLib.js, or `npm i rapidlib`) ---
{
  let RL = null;
  try { RL = require(process.env.RAPIDLIB_JS || 'rapidlib'); } catch (e) { /* not installed */ }
  if (!RL) console.log('SKIP RapidLib tests (RapidLib.js not found; set RAPIDLIB_JS or npm i rapidlib)');
  else {
    global.RapidLib = RL;
    const { RapidRegression, RapidKNN, RapidDTW } = Wekinator.models;
    check('rapidLib() detects the loaded library', !!Wekinator.rapidLib());
    const X = [], y = [];
    for (let i = 0; i < 60; i++) { const a = R(), b = R(); X.push([a, b]); y.push(0.1 + 0.8 * (0.6 * a + 0.4 * b)); }
    const r = new RapidRegression(); const st = r.train(X, y);
    let se = 0; for (let i = 0; i < 40; i++) { const a = R(), b = R(); se += (r.predict([a, b]) - (0.1 + 0.8 * (0.6 * a + 0.4 * b))) ** 2; }
    check('RapidLib regression fits a plane (rmse < 0.08)', Math.sqrt(se / 40) < 0.08, 'rmse ' + Math.sqrt(se / 40).toFixed(3) + ' ' + JSON.stringify(st));
    const r2 = RapidRegression.fromJSON(JSON.parse(JSON.stringify(r)));
    check('RapidLib regression round-trips via JSON (retrains)', Math.abs(r2.predict([0.5, 0.5]) - r.predict([0.5, 0.5])) < 0.15, [r.predict([0.5, 0.5]).toFixed(3), r2.predict([0.5, 0.5]).toFixed(3)].join(' vs '));
    const Xc = [], yc = [];
    for (let i = 0; i < 120; i++) { const a = R(), b = R(); Xc.push([a, b]); yc.push((a > 0.5 ? 1 : 0) + (b > 0.5 ? 2 : 0)); }
    const c = new RapidKNN({ k: 1 }); c.train(Xc, yc);
    let ok = 0; for (let i = 0; i < 100; i++) { const a = R(), b = R(); if (c.predict([a, b]) === (a > 0.5 ? 1 : 0) + (b > 0.5 ? 2 : 0)) ok++; }
    check('RapidLib kNN quadrant accuracy > 85%', ok > 85, ok + '/100');
    const d = new RapidDTW({ threshold: 0.1 });
    const circ = (n) => Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2; return [0.5 + 0.4 * Math.cos(t), 0.5 + 0.4 * Math.sin(t)]; });
    const ln = (n) => Array.from({ length: n }, (_, i) => [i / n, 0.5]);
    d.addTemplate(0, circ(40)); d.addTemplate(1, ln(40));
    const m1 = d.classify(circ(55)), m2 = d.classify(ln(25));
    check('RapidLib DTW classifies circle / line with per-class distances', m1 && m1.cls === 0 && m2 && m2.cls === 1 && m1.distances[0] < m1.distances[1], JSON.stringify([m1, m2]));
    // hub integration: model type per output + engine swap keeping templates
    const wek = new Wekinator({ inputs: 2, outputs: [{ name: 'a', min: 0, max: 1 }, { name: 'k', classes: 4 }], bus: { broadcast: false, frames: false } });
    wek.setModelType(0, 'rlnn'); wek.setModelType(1, 'rlknn');
    wek.startRecording(); X.slice(0, 30).forEach((x, i) => { wek.setOutput(0, y[i]); wek.setOutput(1, (x[0] > 0.5 ? 1 : 0) + (x[1] > 0.5 ? 2 : 0)); wek.setInputs(x); }); wek.stopRecording();
    let stats = []; wek.on('trained', (st) => (stats = st)); wek.train();
    check('hub trains RapidLib models per output', stats.length === 2 && stats[0].type === 'rlnn' && stats[1].type === 'rlknn' && stats[1].accuracy > 0.9, JSON.stringify(stats));
    const j = wek.toJSON(); const wek2 = new Wekinator({ inputs: 2, outputs: 2, bus: { broadcast: false, frames: false } }); wek2.fromJSON(j);
    check('hub project with RapidLib models reloads', wek2.outputs[0].model instanceof RapidRegression && wek2.outputs[1].model instanceof RapidKNN && wek2.trained);
    const wd = new Wekinator({ inputs: 2, dtw: true, gestures: 2, bus: { broadcast: false, frames: false } });
    wd.startDtwRecording(0); circ(40).forEach((p) => wd.setInputs(p)); wd.stopDtwRecording();
    wd.setDtwEngine('rapidlib'); wd.train();
    check('setDtwEngine keeps templates and classifies with RapidLib', wd.dtwEngine === 'rapidlib' && wd.dtw.templates.length === 1 && wd.dtw.classify(circ(30)).cls === 0, JSON.stringify(wd.dtw.classify(circ(30))));
    wek.dispose(); wek2.dispose(); wd.dispose();
  }
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
