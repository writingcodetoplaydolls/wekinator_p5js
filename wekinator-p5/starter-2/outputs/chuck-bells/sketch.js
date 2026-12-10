// Output sketch: ChucK "bells". The hub's continuous outputs arrive as the ChucK globals wek0, wek1, wek2 (0..1) and its class output as wekClass.
// Click Start audio, move in the input sketch, listen. Edit the code and click Run code to try your own version.
import { Chuck } from './webchuck/webchuck-client.js';   // WebChucK (ChucK compiled to WebAssembly)

const CODE = `// FM bells strike the whole chord whenever the class changes, and again every two seconds.
global float wek0; global float wek1; global float wek2; global int wekClass;
[[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 17]] @=> int chords[][];
NRev r => dac; 0.3 => r.mix;
fun void bell(int note) {
    SinOsc m => SinOsc c => ADSR e => r; 2 => c.sync;                     // two-operator FM
    Std.mtof(note) => float f; f => c.freq;
    f * (1.4 + wek2 * 2.0) => m.freq;                                     // inharmonic ratio = clang
    f * (0.5 + wek2 * 2.0) => m.gain;
    e.set(2::ms, (400 + wek1 * 3000)::ms, 0.0, 300::ms); 0.25 => e.gain;
    e.keyOn(); (500 + wek1 * 3000)::ms => now; e.keyOff(); 300::ms => now;
}
fun void strike() { chords[wekClass % 4] @=> int ch[]; for (0 => int i; i < 4; i++) { spork ~ bell(ch[i] + 48 + 12 * (wek0 * 2.99) $ int); 60::ms => now; } }
-1 => int last;
now => time next;
while (true) {
    if (wekClass != last || now >= next) { wekClass => last; now + 2::second => next; spork ~ strike(); }
    20::ms => now;
}`;

// The ChucK engine (webchuck.js + webchuck.wasm, about 5 MB) is loaded from the first of these that exists: the copy kept with the full
// ChucK composer, a copy in this sketch's own webchuck/ folder, else chuck.stanford.edu. (A path that is missing shows as a 404 in the console; harmless.)
const ENGINES = [new URL('../../../sketches/outputs/chuck/webchuck/', import.meta.url).href, new URL('./webchuck/', import.meta.url).href, 'https://chuck.stanford.edu/webchuck/src/'];

const $ = (id) => document.getElementById(id);
const wekOut = new WekOutput({ smoothing: 0.4 });   // no names: the hub keeps its own output-1 / output-2
const values = [0, 0, 0]; let cls = 0;
let chuck = null, shred = null;
$('editor').value = CODE;
window.chuckState = () => ({ chuck: !!chuck, shred, values: values.slice(), cls });          // used by the tests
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
function push() { if (chuck && shred != null) { values.forEach((v, i) => chuck.setFloat('wek' + i, v)); chuck.setInt('wekClass', cls); } }
wekOut.onOutputs((vals) => {
  const s = wekOut.status;
  let k = 0;
  vals.forEach((v, i) => { const o = s && s.outputs[i]; if (o && o.type === 'classification') cls = Math.round(v); else if (k < 3) { const lo = o ? o.min : 0, hi = o ? o.max : 1; values[k++] = Math.min(1, Math.max(0, (v - lo) / ((hi - lo) || 1))); } });
  push();
});
(function tick() {
  requestAnimationFrame(tick);
  const s = wekOut.status;
  $('map').innerHTML = values.map((v, i) => `<span>output ${i + 1} → wek${i}</span><i><b style="width:${(100 * v).toFixed(0)}%"></b></i><span>${v.toFixed(2)}</span>`).join('') + `<span>class → wekClass</span><i></i><span>${cls}</span>`;
  if (!s) $('warn').textContent = 'hub: not found (open the Wekinator hub sketch)'; else if ($('warn').textContent.startsWith('hub:')) $('warn').textContent = '';
})();
