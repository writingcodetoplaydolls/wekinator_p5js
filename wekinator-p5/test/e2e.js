// End-to-end check of the demo page: input frame -> hub -> output frame, plus DTW, plus standalone sketches.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
// Run: sh build.sh && npm i -D playwright p5 three webchuck @tensorflow/tfjs tone @magenta/music rapidlib onnxruntime-web && node test/e2e.js
// (needs a Chromium that Playwright can launch). CDN scripts are served from node_modules so the test runs offline;
// the Magenta checkpoints come from sketches/outputs/magenta/ckpt when tools/fetch-checkpoints.sh has been run, else from Google.
const ROOT = path.join(__dirname, '..', 'dist');
const LIBS = process.env.LIBS || path.join(__dirname, '..', 'node_modules');
const CKPT = path.join(__dirname, '..', 'sketches', 'outputs', 'magenta', 'ckpt');
const SHOTS = process.env.SHOTS || require('os').tmpdir();
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(p, (err, data) => { if (err) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); res.end(data); });
}).listen(0);
const PORT = server.address().port;
const errors = [];
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
  await ctx.route(/cdn\.jsdelivr\.net\/npm\//, (route) => {
    const u = route.request().url();
    let file;
    if (u.includes('p5@')) file = `${LIBS}/p5/lib/p5.min.js`;
    else if (u.includes('three@')) file = `${LIBS}/three/build/three.module.min.js`;
    else if (u.includes('webchuck@')) file = `${LIBS}/webchuck/dist/` + u.split('/dist/')[1];
    else if (u.includes('@tensorflow/tfjs@')) file = `${LIBS}/@tensorflow/tfjs/dist/tf.min.js`;
    else if (u.includes('@magenta/music@')) file = `${LIBS}/@magenta/music/es6/` + u.split('/es6/')[1];
    else if (u.includes('rapidlib@')) file = `${LIBS}/rapidlib/RapidLib.js`;
    else if (u.includes('tone@')) file = `${LIBS}/tone/build/Tone.js`;
    else return route.abort();
    route.fulfill({ path: file, contentType: 'text/javascript' });
  });
  // Magenta checkpoints: serve the local copies unless the test wants the offline fallback
  let ckptOffline = false;
  await ctx.route(/storage\.googleapis\.com\/magentadata\//, (route) => {
    if (ckptOffline) return route.abort();
    const rel = route.request().url().split('/music_vae/')[1];
    const local = path.join(CKPT, rel.replace(/(group1-shard\dof5)$/, '$1.wasm'));
    if (!fs.existsSync(local)) return route.continue(); // no local copy: let the real request through
    if (rel.endsWith('weights_manifest.json')) return route.fulfill({ body: fs.readFileSync(local, 'utf8').replace(/\.wasm"/g, '"'), contentType: 'application/json' });
    route.fulfill({ path: local, contentType: rel.endsWith('.json') ? 'application/json' : 'application/octet-stream' });
  });
  const page = await ctx.newPage();
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message/.test(m.text())) errors.push(`[console ${m.type()}] ${m.text()}`); }); // swiftshader's ReadPixels stall notes are the headless GPU, not the page
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push('[pageerror] ' + e.message)));

  const results = [];
  const check = (n, c, info) => { results.push((c ? 'PASS ' : 'FAIL ') + n + (info ? '  (' + info + ')' : '')); };

  await page.goto(`http://localhost:${PORT}/index.html`);
  await page.waitForTimeout(1500);
  const inFrame = page.frames().find((f) => f.url().includes('inputs/mouse'));
  const outFrame = page.frames().find((f) => f.url().includes('outputs/three-torus'));
  check('demo page loads both frames', !!inFrame && !!outFrame, page.frames().map((f) => f.url().split('/').slice(-2).join('/')).join(', '));

  // move mouse inside the input frame: top-left pose
  const inBox = await page.locator('#inFrame').boundingBox();
  const move = async (fx, fy, mgs = 600) => { for (let i = 0; i < mgs / 40; i++) { await page.mouse.move(inBox.x + inBox.width * (fx + (Math.random() - 0.5) * 0.06), inBox.y + inBox.height * (fy + (Math.random() - 0.5) * 0.06)); await page.waitForTimeout(40); } };
  await move(0.1, 0.1, 400);
  const inputsSeen = await page.evaluate(() => wek.currentInputs.slice());
  check('hub receives /wek/inputs from input frame', inputsSeen[0] < 0.25 && inputsSeen[1] < 0.25, JSON.stringify(inputsSeen.map((v) => +v.toFixed(2))));

  await page.evaluate(() => wek.setOutputs([0.1, 0.1, 0.1]));
  await page.click('.wek-btn.rec'); await move(0.1, 0.1, 700); await page.click('.wek-btn.rec');
  await move(0.9, 0.9, 300);
  await page.evaluate(() => wek.setOutputs([0.9, 0.9, 0.9]));
  await page.click('.wek-btn.rec'); await move(0.9, 0.9, 700); await page.click('.wek-btn.rec');
  const n = await page.evaluate(() => wek.examples.length);
  check('recording via GUI collects examples', n > 20, n + ' examples');
  await page.click('.wek-btn.train'); await page.waitForTimeout(800);
  const stats = await page.evaluate(() => wek.outputs.map((o) => o.trainStats && o.trainStats.type));
  check('train builds a model per output', stats.every((s) => s === 'nn'), JSON.stringify(stats));
  await page.click('.wek-btn.run'); await move(0.9, 0.9, 500);
  const outs = await page.evaluate(() => wek.currentOutputs.slice());
  check('running hub predicts ~0.9 at bottom-right', outs.every((v) => v > 0.7), JSON.stringify(outs.map((v) => +v.toFixed(2))));
  const outHud = await outFrame.evaluate(() => document.getElementById('st').textContent);
  check('output frame receives /wek/outputs', /hub: running/.test(outHud) && /outputs 0\.[6-9]/.test(outHud), outHud);
  await move(0.1, 0.1, 500);
  const outs2 = await page.evaluate(() => wek.currentOutputs.slice());
  check('…and ~0.1 at top-left', outs2.every((v) => v < 0.3), JSON.stringify(outs2.map((v) => +v.toFixed(2))));
  await page.screenshot({ path: SHOTS + '/demo.png' });

  // swap output sketch while running -> new frame picks up outputs
  await page.selectOption('#outSel', 'particles'); await page.waitForTimeout(1200); await move(0.9, 0.9, 400);
  const pf = page.frames().find((f) => f.url().includes('outputs/particles'));
  const pHud = pf ? await pf.evaluate(() => document.getElementById('st').textContent) : 'no frame';
  check('swapping the output sketch keeps the mapping', /hub: running/.test(pHud) && /outputs 0\.[6-9]/.test(pHud), pHud);
  // swap input to knobs -> 4 inputs; hub adapts (examples cleared)
  await page.selectOption('#inSel', 'knobs'); await page.waitForTimeout(1200);
  const names = await page.evaluate(() => wek.inputNames.slice());
  check('swapping to a 4-feature input re-shapes the hub', names.length === 4 && names[0] === 'knob-1', JSON.stringify(names));

  // DTW preset with gesture pad
  await page.selectOption('#hubSel', 'dtw'); await page.waitForTimeout(1500);
  const gf = page.frames().find((f) => f.url().includes('inputs/gestures'));
  check('dtw preset loads gesture pad + shapes', !!gf && !!page.frames().find((f) => f.url().includes('outputs/shapes')));
  const gBox = await page.locator('#inFrame').boundingBox();
  const drawCircle = async (r = 0.3, steps = 40) => {
    const cx = gBox.x + gBox.width / 2, cy = gBox.y + gBox.height / 2, R = gBox.height * r;
    await page.mouse.move(cx + R, cy); await page.mouse.down();
    for (let i = 1; i <= steps; i++) { const a = (i / steps) * Math.PI * 2; await page.mouse.move(cx + Math.cos(a) * R, cy + Math.sin(a) * R); await page.waitForTimeout(16); }
    await page.mouse.up(); await page.waitForTimeout(200);
  };
  const drawLine = async () => { await page.mouse.move(gBox.x + 20, gBox.y + gBox.height / 2); await page.mouse.down(); for (let i = 1; i <= 40; i++) { await page.mouse.move(gBox.x + 20 + (gBox.width - 40) * i / 40, gBox.y + gBox.height / 2 + Math.sin(i) * 2); await page.waitForTimeout(16); } await page.mouse.up(); await page.waitForTimeout(200); };
  await gf.focus('body'); await page.mouse.click(gBox.x + 5, gBox.y + 5); // focus the frame
  await page.keyboard.press('1'); await drawCircle(0.3); await drawCircle(0.25);
  await page.keyboard.press('2'); await drawLine(); await drawLine();
  const tmpl = await page.evaluate(() => wek.dtw.templates.map((t) => t.cls));
  check('gesture pad records DTW templates via startGesture/endGesture', JSON.stringify(tmpl) === '[0,0,1,1]', JSON.stringify(tmpl));
  await page.keyboard.press('0');
  await page.evaluate(() => { wek.dtw.threshold = 0.15; wek.train(); wek.startRunning(); });
  await drawLine();
  const m1 = await page.evaluate(() => wek.dtwLastMatch && { cls: wek.dtwLastMatch.cls, d: +wek.dtwLastMatch.distance.toFixed(3) });
  await drawCircle(0.28);
  const m2 = await page.evaluate(() => wek.dtwLastMatch && { cls: wek.dtwLastMatch.cls, d: +wek.dtwLastMatch.distance.toFixed(3) });
  check('DTW recognises line then circle', m1 && m1.cls === 1 && m2 && m2.cls === 0, JSON.stringify([m1, m2]));
  const sf = page.frames().find((f) => f.url().includes('outputs/shapes'));
  const shapeTxt = await sf.evaluate(() => 'cls=' + cls + ' ' + document.body.innerText);
  check('shapes output shows the recognised class', /cls=0/.test(shapeTxt), shapeTxt.replace(/\n/g, ' | ').slice(0, 120));
  await page.screenshot({ path: SHOTS + '/demo-dtw.png' });

  // MIDI in -> hub, hub -> MIDI out (virtual mode: no devices in headless)
  await page.selectOption('#hubSel', 'reg3'); await page.waitForTimeout(800);
  await page.selectOption('#inSel', 'midi'); await page.selectOption('#outSel', 'midi'); await page.waitForTimeout(1500);
  const mgf = page.frames().find((f) => f.url().includes('inputs/midi'));
  const mBox = await page.locator('#inFrame').boundingBox();
  await page.mouse.click(mBox.x + 5, mBox.y + mBox.height - 5); // focus the frame
  await page.keyboard.down('g'); await page.waitForTimeout(300);
  const midiFeat = await page.evaluate(() => ({ names: wek.inputNames, v: wek.currentInputs.map((x) => +x.toFixed(2)) }));
  await page.keyboard.up('g');
  check('MIDI input: key G -> note 55, velocity 100 reach hub', midiFeat.names.length === 7 && midiFeat.names[0] === 'note' && Math.abs(midiFeat.v[0] - 55 / 127) < 0.01 && Math.abs(midiFeat.v[1] - 100 / 127) < 0.01, JSON.stringify(midiFeat));
  await page.evaluate(() => { wek.deleteAllExamples(); wek.setOutputs([0.2, 0.2, 0.2]); wek.startRecording(); });
  await page.waitForTimeout(400);
  await page.keyboard.down('k'); await page.evaluate(() => { wek.stopRecording(); wek.setOutputs([0.9, 0.9, 0.9]); wek.startRecording(); }); await page.waitForTimeout(400); await page.evaluate(() => { wek.stopRecording(); wek.train(); wek.startRunning(); }); await page.waitForTimeout(300);
  const mo = page.frames().find((f) => f.url().includes('outputs/midi'));
  const moTxt = await mo.evaluate(() => ({ cc: lastCC.slice(), log: log.slice(0, 3) }));
  await page.keyboard.up('k');
  check('MIDI output: running hub produces CC messages', moTxt.cc.length === 3 && moTxt.cc.every((v) => v > 90) && /^CC \d+ \d+$/.test(moTxt.log[0] || ''), JSON.stringify(moTxt));

  // ChucK composer: start engine (routed to local files), run preset, values reach ChucK globals
  await page.selectOption('#outSel', 'chuck'); await page.waitForTimeout(1500);
  const cf = page.frames().find((f) => f.url().includes('outputs/chuck'));
  await cf.click('#start'); 
  await cf.waitForFunction(() => (document.getElementById('st').textContent.includes('ChucK running') && chuckState().shred != null) || document.getElementById('warn').textContent.length > 0, null, { timeout: 30000 });
  const st = await cf.evaluate(() => ({ st: document.getElementById('st').textContent, warn: document.getElementById('warn').textContent, s: chuckState() }));
  check('ChucK engine starts and runs the preset shred', /ChucK running/.test(st.st) && st.s.shred != null && st.s.declared.floats.includes('wek0'), JSON.stringify(st).slice(0, 200));
  await page.keyboard.down('a'); await page.waitForTimeout(600); await page.keyboard.up('a');
  const chv = await cf.evaluate(async () => { const s = chuckState(); const g = await chuckGetFloat('wek0'); return { pushed: s.values.floats.wek0, inChuck: g }; });
  check('Wekinator output lands in ChucK global wek0', chv.inChuck != null && Math.abs(chv.inChuck - chv.pushed) < 1e-6, JSON.stringify(chv));
  await cf.selectOption('#preset', { index: 1 }); await page.waitForTimeout(800);
  const st2 = await cf.evaluate(() => chuckState());
  check('switching preset replaces the shred', st2.shred != null && st2.declared.ints.includes('wekClass'), JSON.stringify(st2.declared));
  await page.screenshot({ path: SHOTS + '/demo-chuck.png' });
  // every preset compiles and runs (the console shows "[compile error]" otherwise)
  const presetNames = await cf.evaluate(() => window.chuckPresets);
  const bad = [];
  for (const name of presetNames) {
    await cf.evaluate((n) => { document.getElementById('console').textContent = ''; document.getElementById('preset').value = n; document.getElementById('preset').dispatchEvent(new Event('change')); }, name);
    await cf.waitForFunction(() => chuckState().shred != null || /compile error/.test(document.getElementById('console').textContent), null, { timeout: 15000 }).catch(() => {});
    const r = await cf.evaluate(() => ({ shred: chuckState().shred, log: document.getElementById('console').textContent.trim().slice(-160) }));
    if (r.shred == null || /compile error/.test(r.log)) bad.push(name + ': ' + r.log);
    await page.waitForTimeout(400);
  }
  check('all ' + presetNames.length + ' ChucK presets compile and run', bad.length === 0, bad.join(' | ').slice(0, 400) || presetNames.length + ' presets');
  await cf.evaluate(() => { document.getElementById('preset').value = window.chuckPresets[0]; document.getElementById('preset').dispatchEvent(new Event('change')); });

  // Quantum output: exact CHSH from the simulator, driven by the Bell preset
  await page.selectOption('#hubSel', 'bell'); await page.waitForTimeout(1500);
  const qf = page.frames().find((f) => f.url().includes('outputs/quantum'));
  const qt = await qf.evaluate(() => quantumSelfTest());
  check('quantum sim: Bell state gives S = 2√2, product ≤ 2, local model = 2', Math.abs(qt.S_bell - 2 * Math.SQRT2) < 1e-9 && Math.abs(qt.S_product) <= 2 && Math.abs(qt.S_cl - 2) < 1e-9 && Math.abs(qt.C - 1) < 1e-9, JSON.stringify(qt));
  await page.evaluate(() => wek.setOutputs([0, 0, 0.0])); await page.waitForTimeout(600);
  const q0 = await qf.evaluate(() => ({ S: state.q.S, s: state.s }));
  await page.evaluate(() => wek.setOutputs([0, 0, 1.0])); await page.waitForTimeout(900);
  const q1 = await qf.evaluate(() => ({ S: state.q.S, s: state.s, hud: document.getElementById('st').textContent }));
  check('hub outputs drive entanglement: S crosses the local bound', Math.abs(q0.S) <= 2.0001 && Math.abs(q1.S) > 2.7 && /hub: /.test(q1.hud), JSON.stringify([q0, q1]));
  await qf.click('#snd'); await page.waitForTimeout(500);
  await page.screenshot({ path: SHOTS + '/demo-quantum.png' });

  // Spectrum input: no mic in headless -> falls back to the test signal; features reach the hub
  await page.selectOption('#inSel', 'spectrum'); await page.waitForTimeout(1200);
  const specF = page.frames().find((f) => f.url().includes('inputs/spectrum'));
  await specF.click('#start'); await page.waitForTimeout(2500);
  const sp = await page.evaluate(() => ({ names: wek.inputNames, v: wek.currentInputs.map((x) => +x.toFixed(2)), live: performance.now() - wek.lastInputTime < 1000 }));
  const unc = await specF.evaluate(() => document.getElementById('unc').textContent);
  check('spectrum input streams 4 features to the hub', sp.live && sp.names.length === 4 && sp.v[0] > 0 && sp.v[3] > 0, JSON.stringify(sp) + ' ' + unc);
  await specF.selectOption('#win', '256'); await page.waitForTimeout(600);
  const unc2 = await specF.evaluate(() => document.getElementById('unc').textContent);
  check('window change keeps Δt·Δf = 1', /Δt·Δf = 1\.00/.test(unc2) && unc2 !== unc, unc2);


  // Gamepad input: no controller in headless Chromium -> on-screen pad; keys drive the features
  await page.selectOption('#inSel', 'gamepad'); await page.waitForTimeout(1200);
  const gpF = page.frames().find((f) => f.url().includes('inputs/gamepad'));
  const gpBox = await page.locator('#inFrame').boundingBox(); await page.mouse.click(gpBox.x + 5, gpBox.y + gpBox.height - 5);
  await page.keyboard.down('d'); await page.keyboard.down('1'); await page.waitForTimeout(500);
  const gp = await page.evaluate(() => ({ names: wek.inputNames, v: wek.currentInputs.map((x) => +x.toFixed(2)), live: performance.now() - wek.lastInputTime < 1000 }));
  await page.keyboard.up('d'); await page.keyboard.up('1'); await page.waitForTimeout(400);
  const gp2 = await page.evaluate(() => wek.currentInputs.map((x) => +x.toFixed(2)));
  check('gamepad input: 10 features, key D pushes the left stick right and key 1 presses A', gp.live && gp.names.length === 10 && gp.v[0] > 0.95 && gp.v[6] === 1 && gp2[6] === 0 && Math.abs(gp2[0] - 0.5) < 0.05, JSON.stringify(gp) + ' -> ' + JSON.stringify(gp2));

  // Serial sensors: simulated sensors, then lines "from a board" through the parser with auto-scaling
  await page.selectOption('#inSel', 'serial'); await page.waitForTimeout(1200);
  const seF = page.frames().find((f) => f.url().includes('inputs/serial'));
  await seF.click('#sim'); await page.waitForTimeout(600);
  const se1 = await page.evaluate(() => ({ names: wek.inputNames, v: wek.currentInputs.map((x) => +x.toFixed(2)), live: performance.now() - wek.lastInputTime < 1000 }));
  check('serial input: simulated distance + pressure reach the hub', se1.live && se1.names.join() === 'distance,pressure' && se1.v.length === 2, JSON.stringify(se1));
  await seF.click('#sim'); // stop the simulation, then feed parsed lines as a board would
  await seF.evaluate(() => { serialHandleLine('# names: cm,fsr,light'); serialHandleLine('10,0,300'); serialHandleLine('200,1023,700'); serialHandleLine('105,512,500'); });
  await seF.evaluate(() => { window._sim = true; }); // nothing to do: parser state is already in place
  await page.waitForTimeout(400);
  const se2 = await seF.evaluate(() => ({ names: names.slice(), raw: raw.slice(), feat: feat.map((v) => +v.toFixed(2)), lo: lo.slice(), hi: hi.slice() }));
  check('serial parser names channels and auto-scales each to 0-1', se2.names.join() === 'cm,fsr,light' && se2.feat.join() === '0.5,0.5,0.5' && se2.lo[0] === 10 && se2.hi[1] === 1023, JSON.stringify(se2));

  // Contact mic: no microphone in headless -> test taps; hits are counted and features move
  await page.selectOption('#inSel', 'contact-mic'); await page.waitForTimeout(1200);
  const cmF = page.frames().find((f) => f.url().includes('inputs/contact-mic'));
  await cmF.click('#start'); await page.waitForTimeout(3500);
  const cm = await cmF.evaluate(() => contactState());
  const cmHub = await page.evaluate(() => ({ names: wek.inputNames, v: wek.currentInputs.map((x) => +x.toFixed(2)), live: performance.now() - wek.lastInputTime < 1000 }));
  check('contact mic input: test taps register as hits, 4 features reach the hub', cm.running && cm.test && cm.hits >= 2 && cmHub.live && cmHub.names.join() === 'level,onset,brightness,ring' && cmHub.v[3] > 0, JSON.stringify({ cm, cmHub }));
  await page.screenshot({ path: SHOTS + '/demo-contact-mic.png' });

  // RapidLib learners available in the hub (vendored rapidlib.js on the demo page)
  await page.selectOption('#hubSel', 'reg3'); await page.waitForTimeout(800);
  const rl = await page.evaluate(() => ({ lib: !!Wekinator.rapidLib(), options: [...document.querySelectorAll('select.wek-model')].map((s) => [...s.options].map((o) => o.value)) }));
  check('RapidLib detected and offered in the model dropdowns', rl.lib && rl.options.length === 3 && rl.options[0].includes('rlnn'), JSON.stringify(rl));
  await page.evaluate(() => { wek.setModelType(0, 'rlnn'); wek.setModelType(1, 'rlnn'); wek.setModelType(2, 'rlnn'); });
  await page.selectOption('#inSel', 'mouse'); await page.waitForTimeout(800);
  const inF2 = page.frames().find((f) => f.url().includes('inputs/mouse')); const ib2 = await page.locator('#inFrame').boundingBox();
  await page.mouse.move(ib2.x + ib2.width * 0.1, ib2.y + ib2.height * 0.1); await page.waitForTimeout(300);
  await page.evaluate(() => { wek.setOutputs([0.1, 0.1, 0.1]); wek.startRecording(); }); await page.waitForTimeout(700); await page.evaluate(() => wek.stopRecording());
  await page.mouse.move(ib2.x + ib2.width * 0.9, ib2.y + ib2.height * 0.9); await page.waitForTimeout(300);
  await page.evaluate(() => { wek.setOutputs([0.9, 0.9, 0.9]); wek.startRecording(); }); await page.waitForTimeout(700); await page.evaluate(() => wek.stopRecording());
  const rlStats = await page.evaluate(() => new Promise((res) => { wek.on('trained', (st) => res(st)); wek.train(); }));
  await page.evaluate(() => wek.startRunning()); await page.waitForTimeout(600);
  const rlOut = await page.evaluate(() => wek.currentOutputs.map((v) => +v.toFixed(2)));
  check('RapidLib MLP trains in the hub and predicts ~0.9 at bottom-right', rlStats.every((s) => s.type === 'rlnn' && s.engine === 'rapidlib') && rlOut.every((v) => v > 0.7), JSON.stringify({ rlStats, rlOut }));
  await page.evaluate(() => wek.stopRunning());

  // Magenta MusicVAE output with the vae preset (checkpoint served from local copies)
  await page.selectOption('#hubSel', 'vae'); await page.waitForTimeout(600);
  await page.selectOption('#outSel', 'magenta'); await page.waitForTimeout(1500);
  const vaeF = page.frames().find((f) => f.url().includes('outputs/magenta'));
  await vaeF.waitForFunction(() => window.magentaState && magentaState().modelState !== 'loading', null, { timeout: 90000 });
  await vaeF.waitForFunction(() => magentaState().notes > 0, null, { timeout: 60000 }).catch(() => {});
  const vae1 = await vaeF.evaluate(() => magentaState());
  check('MusicVAE checkpoint loads and decodes a loop from the latent', vae1.modelState === 'loaded' && vae1.zDim === 256 && vae1.notes > 0, JSON.stringify(vae1));
  await page.evaluate(() => { wek.setOutputs([0.05, 0.05, 0.5, 0.5]); wek.bus.sendOutputs(wek.currentOutputs); });
  await vaeF.waitForFunction((d0) => !magentaState().pending === false || magentaState().decodes > d0, vae1.decodes, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => { wek.setOutputs([0.95, 0.95, 0.9, 1.0]); wek.bus.sendOutputs(wek.currentOutputs); }); await page.waitForTimeout(400);
  await vaeF.waitForFunction((d0) => magentaState().decodes > d0 + 1, vae1.decodes, { timeout: 30000 }).catch(() => {});
  const vae2 = await vaeF.evaluate(() => magentaState());
  check('moving the hub outputs re-decodes (new latent, new loop)', vae2.decodes > vae1.decodes && vae2.x > 0.8, JSON.stringify({ before: vae1.decodes, after: vae2.decodes, x: vae2.x, decodeMs: vae2.lastDecodeMs }));
  await vaeF.click('#start'); await page.waitForTimeout(1500);
  const vae3 = await vaeF.evaluate(() => magentaState());
  check('Start audio plays the decoded loop', vae3.audioOn && vae3.playing, JSON.stringify({ audioOn: vae3.audioOn, playing: vae3.playing }));
  await page.screenshot({ path: SHOTS + '/demo-magenta.png' });
  await vaeF.click('#start');

  // RAVE output: stand-in decoder through onnxruntime-web in a worker, AudioWorklet playback, outputs steer the latent
  await page.selectOption('#hubSel', 'rave8'); await page.waitForTimeout(600);
  await page.selectOption('#outSel', 'rave'); await page.waitForTimeout(1200);
  const rvF = page.frames().find((f) => f.url().includes('outputs/rave'));
  await rvF.waitForFunction(() => window.raveState && (raveState().loaded || raveState().err), null, { timeout: 60000 }).catch(() => {});
  const rv0 = await rvF.evaluate(() => raveState());
  check('RAVE sketch loads the ONNX stand-in decoder in a worker', rv0.ortReady && rv0.loaded && rv0.meta.latent_size === 8 && !rv0.err, JSON.stringify({ model: rv0.modelName, meta: rv0.meta && rv0.meta.latent_size, err: rv0.err }));
  const rvNames = await page.evaluate(() => wek.outputs.map((o) => o.name));
  await rvF.click('#start'); await page.waitForTimeout(1500);
  const rv1 = await rvF.evaluate(() => raveState());
  check('decoded audio streams: blocks decoded, faster than real time, no underruns after priming', rv1.audioOn && rv1.blocks > 3 && rv1.rtFactor > 1 && rv1.peak > 0.05 && rv1.underruns === 0, JSON.stringify({ blocks: rv1.blocks, ms: +rv1.lastMs.toFixed(1), rt: +rv1.rtFactor.toFixed(1), peak: +rv1.peak.toFixed(2), underruns: rv1.underruns, queueMs: Math.round(rv1.fill / 44100 * 1000) }));
  await page.evaluate(() => { wek.setOutputs([1, 0.9, 0.2, 0.5, 0.5, 0.5, 0.5, 0.5]); wek.bus.sendOutputs(wek.currentOutputs); }); await page.waitForTimeout(900);
  const rv2 = await rvF.evaluate(() => raveState());
  check('hub outputs steer the latent (output 1 → pitch = +range, output 3 → -0.6)', Math.abs(rv2.z[0] - 1) < 0.05 && Math.abs(rv2.z[2] + 0.6) < 0.05 && rv2.blocks > rv1.blocks, JSON.stringify({ z: rv2.z.map((v) => +v.toFixed(2)), names: rvNames.slice(0, 3) }));
  await page.screenshot({ path: SHOTS + '/demo-rave.png' });
  await rvF.click('#start');

  // Google's bucket unreachable (the artifact sandbox blocks outside fetches) -> the copy next to the sketch loads
  ckptOffline = true;
  { const p3 = await ctx.newPage(); const errs = []; p3.on('pageerror', (e) => errs.push(e.message));
    await p3.goto(`http://localhost:${PORT}/sketches/outputs/magenta/index.html`);
    await p3.waitForFunction(() => window.magentaState && magentaState().modelState !== 'loading' && magentaState().notes > 0, null, { timeout: 60000 }).catch(() => {});
    const lc = await p3.evaluate(() => magentaState());
    check('with the bucket blocked the local checkpoint copy (renamed shards) loads', lc.modelState === 'loaded' && lc.src === 'ckpt/drums_2bar_lokl_small' && lc.notes > 0 && errs.length === 0, JSON.stringify(lc) + ' ' + errs.join('|'));
    await p3.close(); }
  // Neither source -> procedural decoder keeps the sketch usable
  { const p4 = await ctx.newPage(); const errs = []; p4.on('pageerror', (e) => errs.push(e.message));
    await p4.route(/\/ckpt\//, (route) => route.abort());
    await p4.goto(`http://localhost:${PORT}/sketches/outputs/magenta/index.html`);
    await p4.waitForFunction(() => window.magentaState && magentaState().modelState !== 'loading' && magentaState().notes > 0, null, { timeout: 30000 }).catch(() => {});
    const fb = await p4.evaluate(() => magentaState());
    check('without any checkpoint the sketch falls back to a procedural decoder', fb.modelState === 'fallback' && fb.notes > 0 && errs.length === 0, JSON.stringify(fb) + ' ' + errs.join('|'));
    await p4.close(); }
  ckptOffline = false;

  // Starter version: mouse -> 2-output hub -> one of three ChucK programs, on its own page
  await page.goto(`http://localhost:${PORT}/starter/index.html`); await page.waitForTimeout(1500);
  const stIn = page.frames().find((f) => f.url().includes('starter/inputs/mouse')), stOut = page.frames().find((f) => f.url().includes('starter/outputs/chuck-tone'));
  check('starter page loads the mouse input and the ChucK tone output', !!stIn && !!stOut, page.frames().map((f) => f.url().split('/').slice(-3).join('/')).join(', '));
  await stOut.click('#start');
  await stOut.waitForFunction(() => chuckState().shred != null || document.getElementById('warn').textContent.startsWith('ChucK'), null, { timeout: 30000 });
  const sb = await page.locator('#inFrame').boundingBox();
  await page.mouse.move(sb.x + sb.width * 0.1, sb.y + sb.height * 0.1); await page.waitForTimeout(300);
  await page.evaluate(() => { wek.setOutputs([0.1, 0.2]); wek.startRecording(); }); await page.waitForTimeout(600); await page.evaluate(() => wek.stopRecording());
  await page.mouse.move(sb.x + sb.width * 0.9, sb.y + sb.height * 0.9); await page.waitForTimeout(300);
  await page.evaluate(() => { wek.setOutputs([0.9, 0.8]); wek.startRecording(); }); await page.waitForTimeout(600); await page.evaluate(() => wek.stopRecording());
  await page.evaluate(() => new Promise((res) => { wek.on('trained', res); wek.train(); }));
  await page.evaluate(() => wek.startRunning()); await page.waitForTimeout(800);
  const stv = await stOut.evaluate(async () => ({ s: chuckState(), w0: await chuckGetFloat('wek0'), w1: await chuckGetFloat('wek1') }));
  check('starter: trained mapping reaches ChucK globals wek0/wek1 (~0.9, ~0.8 at bottom-right)', stv.s.shred != null && stv.w0 > 0.7 && stv.w1 > 0.6, JSON.stringify(stv));
  const starterBad = [];
  for (const name of ['beat', 'pluck']) {
    await page.selectOption('#outSel', name); await page.waitForTimeout(1200);
    const f = page.frames().find((fr) => fr.url().includes('starter/outputs/chuck-' + name));
    await f.click('#start');
    await f.waitForFunction(() => chuckState().shred != null || /compile error|could not start/.test(document.getElementById('console').textContent + document.getElementById('warn').textContent), null, { timeout: 30000 }).catch(() => {});
    const r = await f.evaluate(async () => ({ shred: chuckState().shred, log: document.getElementById('console').textContent.trim().slice(-120), warn: document.getElementById('warn').textContent, w0: await chuckGetFloat('wek0') }));
    if (r.shred == null || !(r.w0 > 0.7)) starterBad.push(name + ': ' + JSON.stringify(r));
  }
  check('starter: beat and pluck programs compile and receive the running outputs', starterBad.length === 0, starterBad.join(' | ').slice(0, 300) || 'both ok');
  await page.screenshot({ path: SHOTS + '/starter.png' });
  await page.evaluate(() => wek.stopRunning());

  // Starter 2: mouse -> hub (hue, spin, twist + shape class) -> torus + ChucK chords at once; shapes + the other sounds
  await page.goto(`http://localhost:${PORT}/starter-2/index.html`); await page.waitForTimeout(1500);
  const s2Vis = page.frames().find((f) => f.url().includes('starter-2/outputs/torus')), s2Snd = page.frames().find((f) => f.url().includes('starter-2/outputs/chuck-chords'));
  check('starter 2 loads the torus and the ChucK chords output side by side', !!s2Vis && !!s2Snd, page.frames().map((f) => f.url().split('/').slice(-3).join('/')).join(', '));
  await s2Snd.click('#start');
  await s2Snd.waitForFunction(() => chuckState().shred != null || document.getElementById('warn').textContent.startsWith('ChucK'), null, { timeout: 30000 });
  const s2b = await page.locator('#inFrame').boundingBox();
  await page.mouse.move(s2b.x + s2b.width * 0.1, s2b.y + s2b.height * 0.1); await page.waitForTimeout(300);
  await page.evaluate(() => { wek.setOutputs([0.1, 0.2, 0.3, 0]); wek.startRecording(); }); await page.waitForTimeout(600); await page.evaluate(() => wek.stopRecording());
  await page.mouse.move(s2b.x + s2b.width * 0.9, s2b.y + s2b.height * 0.9); await page.waitForTimeout(300);
  await page.evaluate(() => { wek.setOutputs([0.9, 0.8, 0.7, 3]); wek.startRecording(); }); await page.waitForTimeout(600); await page.evaluate(() => wek.stopRecording());
  const s2stats = await page.evaluate(() => new Promise((res) => { wek.on('trained', res); wek.train(); }));
  await page.evaluate(() => wek.startRunning()); await page.waitForTimeout(900);
  const s2 = await s2Snd.evaluate(async () => ({ s: chuckState(), w0: await chuckGetFloat('wek0'), w2: await chuckGetFloat('wek2') }));
  const s2t = await s2Vis.evaluate(() => document.getElementById('st').textContent);
  check('starter 2: regression + classification train together; ChucK gets wek0..2 and wekClass 3; torus runs', s2stats.length === 4 && s2.s.shred != null && s2.w0 > 0.7 && s2.w2 > 0.5 && s2.s.cls === 3 && /hub: running/.test(s2t), JSON.stringify({ types: s2stats.map((x) => x.type), s2, s2t }));
  await page.selectOption('#visSel', 'shapes'); await page.waitForTimeout(1200);
  const s2sh = await page.frames().find((f) => f.url().includes('starter-2/outputs/shapes')).evaluate(() => ({ cls, hud: document.getElementById('st').textContent }));
  check('starter 2: shapes sketch reads the class output (star = class 3) beside the continuous outputs', s2sh.cls === 3 && !/no class/.test(s2sh.hud), JSON.stringify(s2sh));
  const s2bad = [];
  for (const name of ['arpeggio', 'bells']) {
    await page.selectOption('#outSel', name); await page.waitForTimeout(1200);
    const f = page.frames().find((fr) => fr.url().includes('starter-2/outputs/chuck-' + name));
    await f.click('#start');
    await f.waitForFunction(() => chuckState().shred != null || /compile error|could not start/.test(document.getElementById('console').textContent + document.getElementById('warn').textContent), null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const r = await f.evaluate(async () => ({ shred: chuckState().shred, cls: chuckState().cls, log: document.getElementById('console').textContent.trim().slice(-120), w0: await chuckGetFloat('wek0') }));
    if (r.shred == null || !(r.w0 > 0.7) || r.cls !== 3 || /error/.test(r.log)) s2bad.push(name + ': ' + JSON.stringify(r));
  }
  check('starter 2: arpeggio and bells compile and receive the outputs and the class', s2bad.length === 0, s2bad.join(' | ').slice(0, 300) || 'both ok');
  await page.screenshot({ path: SHOTS + '/starter-2.png' });
  await page.evaluate(() => wek.stopRunning());

  // standalone sketches: hub + all-in-one, for console errors
  for (const u of ['sketches/hub/index.html', 'sketches/all-in-one/index.html', 'sketches/outputs/synth/index.html']) {
    const p2 = await ctx.newPage(); const errs = []; p2.on('pageerror', (e) => errs.push(e.message)); p2.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await p2.goto(`http://localhost:${PORT}/${u}`); await p2.waitForTimeout(1200);
    check(`standalone ${u} runs without errors`, errs.length === 0, errs.join(' | ').slice(0, 200));
    if (u.includes('all-in-one')) await p2.screenshot({ path: SHOTS + '/all-in-one.png' });
    await p2.close();
  }
  console.log(results.join('\n'));
  console.log(errors.length ? '\nConsole/page errors:\n' + errors.join('\n') : '\nno console errors');
  await browser.close(); server.close();
  process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
