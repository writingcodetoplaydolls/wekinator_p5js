// Output sketch: ChucK "beat". The hub's two outputs arrive as the ChucK globals wek0 and wek1 (both 0..1).
// Click Start audio, move in the input sketch, listen. Edit the code and click Run code to try your own version.
import { Chuck } from './webchuck/webchuck-client.js';   // WebChucK (ChucK compiled to WebAssembly)

const CODE = `// A drum machine with one drum. Output 1 is the tempo, output 2 is how bright the hits are.
global float wek0; global float wek1;
Noise n => LPF f => ADSR e => dac;
e.set(1::ms, 80::ms, 0.0, 10::ms);      // attack, decay, sustain, release
0.5 => n.gain;
while (true) {
    300.0 + wek1 * 5000.0 => f.freq;    // dull .. bright
    e.keyOn(); 80::ms => now; e.keyOff();
    60.0 / (60.0 + wek0 * 180.0) => float beat;   // 60 .. 240 beats per minute
    beat::second - 80::ms => now;
}`;

// The ChucK engine (webchuck.js + webchuck.wasm, about 5 MB) is loaded from the first of these that exists: the copy kept with the full
// ChucK composer, a copy in this sketch's own webchuck/ folder, else chuck.stanford.edu. (A path that is missing shows as a 404 in the console; harmless.)
const ENGINES = [new URL('../../../sketches/outputs/chuck/webchuck/', import.meta.url).href, new URL('./webchuck/', import.meta.url).href, 'https://chuck.stanford.edu/webchuck/src/'];

const $ = (id) => document.getElementById(id);
const wekOut = new WekOutput({ smoothing: 0.4 });   // no names: the hub keeps its own output-1 / output-2
const values = [0, 0];
let chuck = null, shred = null;
$('editor').value = CODE;
window.chuckState = () => ({ chuck: !!chuck, shred, values: values.slice() });          // used by the tests
window.chuckGetFloat = (n) => (chuck ? chuck.getFloat(n) : null);

function log(s) { const c = $('console'); c.textContent = (c.textContent + s + '\n').split('\n').slice(-6).join('\n'); }
async function engineLocation() {
  for (const where of ENGINES.slice(0, -1)) { try { const r = await fetch(where + 'webchuck.wasm', { method: 'HEAD' }); if (r.ok) return where; } catch (e) { /* not here */ } }
  return ENGINES[ENGINES.length - 1];
}
$('start').onclick = async () => {
  $('start').disabled = true; $('st').textContent = 'loading ChucK…';
  try {
    chuck = await Chuck.init([], undefined, 2, await engineLocation());
    if (chuck.context.state === 'suspended') await chuck.context.resume();
    chuck.chuckPrint = (s) => log(s);
    $('st').textContent = 'ChucK running'; $('run').disabled = false; $('start').textContent = 'audio on';
    runCode();
  } catch (e) { $('warn').textContent = 'ChucK could not start: ' + (e && e.message || e); $('start').disabled = false; $('st').textContent = 'audio off'; }
};
$('run').onclick = runCode;
async function runCode() {
  if (!chuck) return;
  if (shred != null) { await chuck.removeShred(shred).catch(() => {}); shred = null; }
  try { shred = await chuck.runCode($('editor').value); log('[running]'); } catch (e) { log('[compile error] ' + e); return; }
  push();
}
function push() { if (chuck && shred != null) { chuck.setFloat('wek0', values[0]); chuck.setFloat('wek1', values[1]); } }
wekOut.onOutputs((vals) => {
  const s = wekOut.status;
  vals.slice(0, 2).forEach((v, i) => { const o = s && s.outputs[i], lo = o ? o.min : 0, hi = o ? o.max : 1; values[i] = Math.min(1, Math.max(0, (v - lo) / ((hi - lo) || 1))); });
  push();
});
(function tick() {
  requestAnimationFrame(tick);
  const s = wekOut.status;
  $('map').innerHTML = values.map((v, i) => `<span>output ${i + 1} → wek${i}</span><i><b style="width:${(100 * v).toFixed(0)}%"></b></i><span>${v.toFixed(2)}</span>`).join('');
  if (!s) $('warn').textContent = 'hub: not found (open the Wekinator hub sketch)'; else if ($('warn').textContent.startsWith('hub:')) $('warn').textContent = '';
})();
