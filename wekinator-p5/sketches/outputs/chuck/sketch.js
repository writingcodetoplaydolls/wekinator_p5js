// Output sketch: a ChucK composer. Write ChucK in the editor; Wekinator's outputs arrive as globals:
//   global float wek0; global float wek1; ...     continuous outputs, scaled to 0..1
//   global float wek[8];                           the same values as an array (declare one or the other)
//   global int   wekClass;                         a classification output, or the last DTW gesture
//   global Event wekGesture;                       broadcast when a DTW gesture is recognised
// Only globals your code declares are written, so declare what you use. The code runs in WebChucK
// (ChucK compiled to WebAssembly). A native-ChucK version that reads the same values over OSC through
// the bridge is in native/wek_osc_player.ck.
import { Chuck } from './webchuck/webchuck-client.js';   // WebChucK 1.2.11, bundled (npm: webchuck)

// WebChucK's engine (webchuck.js + webchuck.wasm). The copy in ./webchuck/ beside this sketch is used
// when present (the hosted demo needs it); otherwise WebChucK's own server.
const ENGINE_LOCAL = new URL('./webchuck/', import.meta.url).href;
const ENGINE_CDN = 'https://chuck.stanford.edu/webchuck/src/';

const PRESETS = {
  'drone (wek0 pitch · wek1 filter · wek2 detune)': `// Three saws through a low-pass filter. Move in the input sketch to play it.
global float wek0; global float wek1; global float wek2;
SawOsc a => LPF f => NRev r => dac; SawOsc b => f; SawOsc c => f;
0.18 => a.gain => b.gain => c.gain; 0.08 => r.mix; 4 => f.Q;
while (true) {
    55.0 * Math.pow(2.0, wek0 * 3.0) => float base;    // 55..440 Hz
    base => a.freq;
    base * (1.0 + 0.012 * wek2) => b.freq;
    base * 0.5 * (1.0 - 0.009 * wek2) => c.freq;
    200.0 * Math.pow(2.0, wek1 * 5.0) => f.freq;        // 200..6400 Hz
    10::ms => now;
}`,
  'arpeggiator (wek0 tempo · wek1 range · wek2 tone · wekClass scale)': `// A bouncing arpeggio. A classification output picks the scale.
global float wek0; global float wek1; global float wek2; global int wekClass;
[[0,4,7,11],[0,3,7,10],[0,2,4,7,9],[0,1,5,7,10]] @=> int scales[][];
Rhodey piano => NRev r => dac; 0.12 => r.mix; 0.5 => piano.gain;
0 => int step;
while (true) {
    scales[wekClass % scales.size()] @=> int sc[];
    (1.0 + wek1 * 3.0) $ int => int octaves;
    step % (sc.size() * octaves) => int i;
    48 + 12 * (i / sc.size()) + sc[i % sc.size()] => int note;
    Std.mtof(note) => piano.freq;
    0.3 + wek2 * 0.7 => piano.gain;
    1 => piano.noteOn;
    (60.0 / (60.0 + wek0 * 420.0))::second => now;   // 60..480 bpm
    step++;
}`,
  'texture (wek0 density · wek1 pitch · wek2 decay)': `// Resonant noise grains.
global float wek0; global float wek1; global float wek2;
Noise n => ResonZ z => ADSR e => NRev r => dac;
0.3 => r.mix; 30 => z.Q; 0.0 => e.gain;
while (true) {
    Std.mtof(40 + wek1 * 48 + Math.random2(-3, 3)) => z.freq;
    e.set(2::ms, (20 + wek2 * 400)::ms, 0.0, 10::ms);
    0.6 => e.gain; e.keyOn();
    (20 + (1.0 - wek0) * 300)::ms => now;
    e.keyOff();
}`,
  'gesture drums (wekGesture → hit · wekClass → instrument)': `// Each recognised DTW gesture plays a hit; the gesture class picks the instrument.
global int wekClass; global Event wekGesture;
Shakers s => JCRev r => dac; 0.05 => r.mix; 0.8 => s.gain;
Mandolin m => r; 0.6 => m.gain;
while (true) {
    wekGesture => now;                 // wait for a gesture
    if (wekClass == 0)      { 0 => s.which; 1 => s.noteOn; }
    else if (wekClass == 1) { 3 => s.which; 1 => s.noteOn; }
    else if (wekClass == 2) { Std.mtof(50 + Math.random2(0, 12)) => m.freq; 1 => m.noteOn; }
    else                    { 22 => s.which; 1 => s.noteOn; }
}`,
  'blank': `// Your composition. Declare the Wekinator globals you want:
global float wek0; global float wek1; global float wek2;
global int wekClass; global Event wekGesture;

SinOsc s => dac; 0.2 => s.gain;
while (true) {
    220.0 + wek0 * 660.0 => s.freq;
    10::ms => now;
}`,
};

const $ = (id) => document.getElementById(id);
const wekOut = new WekOutput({ names: ['wek0', 'wek1', 'wek2', 'wek3'], smoothing: 0.4 });
let chuck = null, shred = null, declared = { floats: new Set(), ints: new Set(), events: new Set(), arrays: new Set() }, analyser = null;
const values = { floats: {}, cls: 0 };
window.chuckState = () => ({ chuck: !!chuck, shred, declared: { floats: [...declared.floats], ints: [...declared.ints], events: [...declared.events] }, values });
window.chuckGetFloat = (n) => (chuck ? chuck.getFloat(n) : null); // handy in the console

// presets
for (const k of Object.keys(PRESETS)) { const o = document.createElement('option'); o.value = k; o.textContent = k; $('preset').appendChild(o); }
$('editor').value = PRESETS[Object.keys(PRESETS)[0]];
$('preset').onchange = () => { $('editor').value = PRESETS[$('preset').value]; if (chuck) runCode(); };
$('editor').addEventListener('keydown', (e) => { if (e.key === 'Tab') { e.preventDefault(); const t = e.target, s = t.selectionStart; t.value = t.value.slice(0, s) + '    ' + t.value.slice(t.selectionEnd); t.selectionStart = t.selectionEnd = s + 4; } });

function log(s) { const c = $('console'); c.textContent = (c.textContent + s + '\n').split('\n').slice(-40).join('\n'); c.scrollTop = c.scrollHeight; }

async function engineLocation() {
  try { const r = await fetch(ENGINE_LOCAL + 'webchuck.wasm', { method: 'HEAD' }); if (r.ok) return ENGINE_LOCAL; } catch (e) { /* no local copy */ }
  return ENGINE_CDN;
}

$('start').onclick = async () => {
  $('start').disabled = true; $('st').textContent = 'loading ChucK…';
  try {
    const where = await engineLocation();
    chuck = await Chuck.init([], undefined, 2, where);
    if (chuck.context.state === 'suspended') await chuck.context.resume();
    chuck.chuckPrint = (s) => log(s);
    analyser = chuck.context.createAnalyser(); analyser.fftSize = 256; chuck.connect(analyser);
    $('st').textContent = 'ChucK running (' + (where === ENGINE_LOCAL ? 'local engine' : 'engine from chuck.stanford.edu') + ')';
    $('run').disabled = false; $('stop').disabled = false; $('start').textContent = 'audio on';
    runCode();
  } catch (e) { $('warn').textContent = 'ChucK could not start: ' + (e && e.message || e); $('start').disabled = false; $('st').textContent = 'audio off'; }
};
$('run').onclick = () => runCode();
$('stop').onclick = async () => { if (chuck && shred != null) { await chuck.removeShred(shred).catch(() => {}); shred = null; log('[stopped]'); } };

function scanGlobals(code) {
  const d = { floats: new Set(), ints: new Set(), events: new Set(), arrays: new Set() };
  for (const m of code.matchAll(/global\s+float\s+(\w+)\s*\[/g)) d.arrays.add(m[1]);
  for (const m of code.matchAll(/global\s+float\s+(\w+)\s*;/g)) d.floats.add(m[1]);
  for (const m of code.matchAll(/global\s+int\s+(\w+)\s*;/g)) d.ints.add(m[1]);
  for (const m of code.matchAll(/global\s+Event\s+(\w+)\s*;/g)) d.events.add(m[1]);
  return d;
}
async function runCode() {
  if (!chuck) return;
  const code = $('editor').value;
  if (shred != null) { await chuck.removeShred(shred).catch(() => {}); shred = null; }
  declared = scanGlobals(code);
  try { shred = await chuck.runCode(code); log('[shred ' + shred + ' running]'); } catch (e) { log('[compile error] ' + e); shred = null; return; }
  pushAll();
}
function pushAll() {
  if (!chuck || shred == null) return;
  for (const [k, v] of Object.entries(values.floats)) if (declared.floats.has(k)) chuck.setFloat(k, v);
  if (declared.arrays.has('wek')) chuck.setFloatArray('wek', Array.from({ length: 8 }, (_, i) => values.floats['wek' + i] || 0));
  if (declared.ints.has('wekClass')) chuck.setInt('wekClass', values.cls);
}
function renderMap() {
  const rows = []; const s = wekOut.status;
  Object.keys(values.floats).sort().forEach((k) => rows.push(`<span>${k}</span><i><b style="width:${(100 * values.floats[k]).toFixed(0)}%"></b></i><span>${values.floats[k].toFixed(2)}${declared.floats.has(k) || declared.arrays.has('wek') ? '' : ' <small style="color:var(--dim)">(not declared)</small>'}</span>`));
  rows.push(`<span>wekClass</span><i></i><span>${values.cls}${declared.ints.has('wekClass') ? '' : ' <small style="color:var(--dim)">(not declared)</small>'}</span>`);
  $('map').innerHTML = rows.join('');
  if (!s) { if (!$('warn').textContent) $('warn').textContent = 'hub: not found (open the Wekinator hub sketch)'; } else if ($('warn').textContent.startsWith('hub:')) $('warn').textContent = '';
}
wekOut.onOutputs((vals) => {
  const s = wekOut.status;
  vals.forEach((v, i) => {
    const spec = s && s.outputs[i];
    if (spec && spec.type === 'classification') { values.cls = Math.round(v); }
    else { const lo = spec ? spec.min : 0, hi = spec ? spec.max : 1; values.floats['wek' + i] = Math.min(1, Math.max(0, (v - lo) / ((hi - lo) || 1))); }
  });
  if (s && s.dtw) values.cls = Math.round(vals[0]);
  pushAll();
});
wekOut.onGesture((cls) => { values.cls = cls; if (chuck && shred != null) { if (declared.ints.has('wekClass')) chuck.setInt('wekClass', cls); if (declared.events.has('wekGesture')) chuck.broadcastEvent('wekGesture'); } });

const buf = new Uint8Array(128);
(function tick() {
  requestAnimationFrame(tick);
  renderMap();
  if (analyser) { analyser.getByteTimeDomainData(buf); let p = 0; for (const b of buf) p = Math.max(p, Math.abs(b - 128)); $('level').firstChild.style.width = Math.min(100, p * 1.6) + '%'; }
})();
