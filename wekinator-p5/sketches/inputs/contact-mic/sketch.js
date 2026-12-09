// Input sketch: contact microphone (piezo) -> 4 features, all 0..1:
//   level      loudness right now (dB scale)
//   onset      how sharply the level just rose: a tap or scrape start
//   brightness zero-crossing rate: a fingernail reads brighter than a palm, metal brighter than wood
//   ring       slow envelope: how much the surface is still vibrating
// A piezo disc into the mic or line input of the computer or an audio interface. The browser's voice processing
// (echo cancellation, noise suppression, automatic gain) is turned off, because it would eat exactly the transients
// we want. "hold peak" keeps each feature at its value from the moment of a hit for a short time, so a classifier in
// the hub sees the hit itself rather than its decay; set it to off for continuous, scraping gestures.
let wekIn, ac = null, analyser = null, src = null, stream = null, test = null, hp = null, gainNode = null;
const N = 1024, buf = new Float32Array(N), feat = [0, 0, 0, 0], shown = [0, 0, 0, 0];
let slowEnv = 0, fastEnv = 0, prevFast = 0, ringEnv = 0, onsetHold = 0, holdUntil = 0, hits = 0, waveHist = [];
function setup() {
  createCanvas(windowWidth, windowHeight); wekIn = new WekInput({ names: ['level', 'onset', 'brightness', 'ring'] }); colorMode(HSB, 360, 100, 100, 100);
  document.getElementById('start').onclick = start; document.getElementById('dev').onchange = () => { if (ac) start(); };
  document.getElementById('gain').oninput = (e) => { document.getElementById('gainv').textContent = e.target.value + ' dB'; if (gainNode) gainNode.gain.value = Math.pow(10, e.target.value / 20); };
}
async function listDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  const sel = document.getElementById('dev'), cur = sel.value; const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  sel.innerHTML = '<option value="">default microphone</option>'; for (const d of devs) { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || ('input ' + (sel.length)); sel.appendChild(o); }
  const o = document.createElement('option'); o.value = 'test'; o.textContent = 'built-in test taps'; sel.appendChild(o); sel.value = cur;
}
async function start() {
  const warn = document.getElementById('warn'); warn.textContent = '';
  if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 40; gainNode = ac.createGain(); gainNode.gain.value = Math.pow(10, document.getElementById('gain').value / 20); analyser = ac.createAnalyser(); analyser.fftSize = N; analyser.smoothingTimeConstant = 0; hp.connect(gainNode); gainNode.connect(analyser); }
  await ac.resume();
  if (src) { try { src.disconnect(); } catch (e) {} src = null; } if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } if (test) { test.stop(); test = null; }
  const want = document.getElementById('dev').value;
  if (want !== 'test') {
    try {
      const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }; if (want) audio.deviceId = { exact: want };
      stream = await navigator.mediaDevices.getUserMedia({ audio }); src = ac.createMediaStreamSource(stream); src.connect(hp); document.getElementById('start').textContent = 'listening'; await listDevices(); return;
    } catch (e) { warn.textContent = 'microphone unavailable (' + (e.message || e) + '); using the test taps'; document.getElementById('dev').value = 'test'; }
  }
  test = testTaps(); src = test.out; src.connect(hp); document.getElementById('start').textContent = 'test taps';
}
function testTaps() { // random taps on a resonant surface, soft and hard, so all four features move
  const g = ac.createGain(); g.gain.value = 0.5; let t = null;
  const tap = () => { if (!ac) return; const hard = Math.random() < 0.5; const n = ac.createBufferSource(), len = Math.floor(ac.sampleRate * 0.05), b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (hard ? 80 : 600)); n.buffer = b; const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = hard ? 2500 : 300; bp.Q.value = hard ? 2 : 12; n.connect(bp); bp.connect(g); n.start(); t = setTimeout(tap, 400 + Math.random() * 700); };
  tap(); return { out: g, stop: () => clearTimeout(t) };
}
function analyse() {
  analyser.getFloatTimeDomainData(buf);
  let sq = 0, zc = 0; for (let i = 0; i < N; i++) { sq += buf[i] * buf[i]; if (i && (buf[i] >= 0) !== (buf[i - 1] >= 0)) zc++; }
  const rms = Math.sqrt(sq / N), db = 20 * Math.log10(rms + 1e-6);
  const level = constrain((db + 60) / 60, 0, 1);                       // -60 dBFS .. 0
  fastEnv += (level - fastEnv) * 0.6; const rise = Math.max(0, fastEnv - prevFast); prevFast = fastEnv;
  onsetHold = Math.max(rise * 4, onsetHold * 0.8); const onset = constrain(onsetHold, 0, 1);
  const bright = constrain(Math.log2(1 + zc) / Math.log2(N / 2), 0, 1);
  ringEnv = level > ringEnv ? ringEnv + (level - ringEnv) * 0.5 : ringEnv * 0.97; const ring = constrain(ringEnv, 0, 1);
  const holdMs = +document.getElementById('hold').value, now = millis();
  if (rise > 0.08 && now > holdUntil) { hits++; holdUntil = now + holdMs; feat[0] = level; feat[1] = onset; feat[2] = bright; feat[3] = ring; }
  else if (now > holdUntil) { feat[0] = level; feat[1] = onset; feat[2] = bright; feat[3] = ring; }
  shown[0] = level; shown[1] = onset; shown[2] = bright; shown[3] = ring;
  waveHist.push(rms); if (waveHist.length > 300) waveHist.shift();
}
window.contactState = () => ({ running: !!analyser, hits, feat: feat.slice(), test: !!test });
function draw() {
  background(230, 15, 8);
  if (analyser) { analyse(); wekIn.send(feat); }
  const top = document.querySelector('.hud').getBoundingClientRect().bottom + 28, names = ['level', 'onset', 'brightness', 'ring'];
  noStroke(); textSize(12);
  names.forEach((n, i) => { fill(0, 0, 25); rect(20 + i * 160, top, 150, 10, 5); fill(i === 1 ? 10 : 140, 70, 95); rect(20 + i * 160, top, 150 * shown[i], 10, 5); fill(0, 0, 70); text(`${n} ${shown[i].toFixed(2)}${millis() < holdUntil ? ' (held)' : ''}`, 20 + i * 160, top - 6); });
  // waveform (rms history) and the raw buffer
  const h = height - top - 60, mid = top + 40 + h / 2;
  stroke(200, 40, 50); noFill(); beginShape(); for (let i = 0; i < waveHist.length; i++) vertex(20 + (width - 40) * i / 300, mid - Math.min(1, waveHist[i] * 3) * h * 0.45); endShape();
  stroke(140, 60, 90, 70); beginShape(); for (let i = 0; i < N; i += 4) vertex(20 + (width - 40) * i / N, mid - constrain(buf[i], -1, 1) * h * 0.45); endShape();
  const s = wekIn.status; document.getElementById('st').textContent = (analyser ? `${hits} hits · ` : '') + (s ? `hub: ${s.state} · ${s.examples} examples` : 'hub: not found (open the Wekinator hub sketch)');
}
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
