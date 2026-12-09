// Output sketch: a small Web Audio synth. Click once to start audio (browsers require a gesture).
let wekOut, ac, osc, osc2, filt, lfo, lfoGain, gain, started = false;
function setup() { createCanvas(windowWidth, windowHeight); wekOut = new WekOutput({ names: ['pitch', 'filter', 'vibrato'], smoothing: 0.7 }); textAlign(CENTER, CENTER); }
function startAudio() {
  if (started) return; started = true;
  ac = new (window.AudioContext || window.webkitAudioContext)();
  osc = ac.createOscillator(); osc.type = 'sawtooth'; osc2 = ac.createOscillator(); osc2.type = 'square'; osc2.detune.value = 7;
  filt = ac.createBiquadFilter(); filt.type = 'lowpass'; filt.Q.value = 6;
  lfo = ac.createOscillator(); lfoGain = ac.createGain(); lfo.connect(lfoGain); lfoGain.connect(osc.frequency); lfoGain.connect(osc2.frequency);
  gain = ac.createGain(); gain.gain.value = 0.12;
  osc.connect(filt); osc2.connect(filt); filt.connect(gain); gain.connect(ac.destination);
  osc.start(); osc2.start(); lfo.start();
}
function draw() {
  background(20, 22, 27);
  const pitch = wekOut.get(0, 0.4), cut = wekOut.get(1, 0.5), vib = wekOut.get(2, 0.2);
  if (started) {
    const f = 55 * Math.pow(2, pitch * 4); // 55 Hz .. 880 Hz
    osc.frequency.setTargetAtTime(f, ac.currentTime, 0.03); osc2.frequency.setTargetAtTime(f / 2, ac.currentTime, 0.03);
    filt.frequency.setTargetAtTime(120 * Math.pow(2, cut * 6), ac.currentTime, 0.03);
    lfo.frequency.setTargetAtTime(0.5 + vib * 12, ac.currentTime, 0.05); lfoGain.gain.setTargetAtTime(vib * f * 0.08, ac.currentTime, 0.05);
  }
  noStroke(); fill(94, 196, 255, 40);
  for (let i = 0; i < 48; i++) { const h = (sin(i * 0.4 + frameCount * (0.05 + vib * 0.3)) * 0.5 + 0.5) * height * 0.3 * (0.3 + cut); rect(i * width / 48, height / 2 - h / 2, width / 48 - 2, h, 3); }
  fill(232, 233, 238); textSize(16); text(started ? `${(55 * Math.pow(2, pitch * 4)).toFixed(0)} Hz` : 'click to start audio', width / 2, height * 0.85);
  const s = wekOut.status; document.getElementById('st').textContent = s ? `hub: ${s.state} · outputs ${wekOut.values.map((v) => v.toFixed(2)).join(' ')}` : 'hub: not found (open the Wekinator hub sketch)';
}
function mousePressed() { startAudio(); }
function touchStarted() { startAudio(); }
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
