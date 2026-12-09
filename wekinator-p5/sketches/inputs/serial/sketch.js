// Input sketch: sensors on a microcontroller -> features, over Web Serial (Chrome / Edge / Opera, HTTPS or localhost).
// The board prints one line per reading: numbers separated by commas, e.g. "23.5,512,0". An optional line
// "# names: distance,pressure,light" names the channels. Every channel is auto-scaled to 0..1 from the smallest
// and largest values seen (press "reset ranges" after you have moved each sensor through its range), so any
// sensor works: ultrasonic or time-of-flight distance, FSR or load-cell pressure, bend, light, potentiometers,
// a micro:bit's accelerometer printed with serial.writeLine, Teensy, ESP32, Bela, Bare Conductive...
// No board? "simulate sensors" gives a distance sensor (move the mouse towards it) and a pressure pad (hold the button).
const MAXCH = 8, ARDUINO = `// Wekinator for p5.js: serial sensors. Upload, then click "connect board" in the sketch (115200 baud).
const int TRIG = 9, ECHO = 10;      // HC-SR04 ultrasonic distance sensor
const int FSR = A0, SPARE = A1;     // force-sensitive resistor (10k pulldown), any other analog sensor
void setup() { Serial.begin(115200); pinMode(TRIG, OUTPUT); pinMode(ECHO, INPUT); Serial.println("# names: distance,pressure,spare"); }
void loop() {
  digitalWrite(TRIG, LOW); delayMicroseconds(2); digitalWrite(TRIG, HIGH); delayMicroseconds(10); digitalWrite(TRIG, LOW);
  long us = pulseIn(ECHO, HIGH, 25000);          // 25 ms timeout = about 4 m
  float cm = us ? us / 58.0 : 400.0;
  Serial.print(cm); Serial.print(','); Serial.print(analogRead(FSR)); Serial.print(','); Serial.println(analogRead(SPARE));
  delay(20);                                      // 50 readings a second
}
// micro:bit (MakeCode): forever { serial.writeLine("" + input.acceleration(Dimension.X) + "," + input.acceleration(Dimension.Y) + "," + input.lightLevel()) }`;
let wekIn, port = null, reader = null, names = [], raw = [], lo = [], hi = [], feat = [], lines = 0, lastLine = '', sim = false, pressSince = 0, press = 0;
function setup() {
  createCanvas(windowWidth, windowHeight); wekIn = new WekInput({ names: ['serial'] });
  document.getElementById('ino').textContent = ARDUINO;
  document.getElementById('connect').onclick = connect;
  document.getElementById('sim').onclick = () => { if (port) disconnect(); sim = !sim; document.getElementById('sim').textContent = sim ? 'stop simulation' : 'simulate sensors'; setChannels(['distance', 'pressure']); if (sim) { lo = [2, 0]; hi = [120, 1]; } };
  document.getElementById('reset').onclick = () => { lo = raw.map((v) => v); hi = raw.map((v) => v); };
  if (!navigator.serial) document.getElementById('warn').textContent = 'Web Serial is not available here (needs Chrome or Edge, HTTPS, and a page that is not a sandboxed frame: use "open in tab"). Simulation still works.';
}
function setChannels(nm) { names = nm.slice(0, MAXCH); raw = names.map(() => 0); lo = names.map(() => Infinity); hi = names.map(() => -Infinity); feat = names.map(() => 0); wekIn.names = names; wekIn.control('setInputNames', names); }
async function connect() {
  const warn = document.getElementById('warn'); warn.textContent = '';
  if (port) { await disconnect(); return; }
  if (!navigator.serial) { warn.textContent = 'Web Serial is not available in this browser.'; return; }
  try {
    port = await navigator.serial.requestPort(); await port.open({ baudRate: +document.getElementById('baud').value });
    sim = false; document.getElementById('sim').textContent = 'simulate sensors'; document.getElementById('connect').textContent = '⏏ disconnect'; lines = 0; names = [];
    readLoop();
  } catch (e) { warn.textContent = 'could not open the port: ' + (e.message || e); port = null; }
}
async function disconnect() { try { if (reader) await reader.cancel(); } catch (e) {} try { if (port) await port.close(); } catch (e) {} port = null; reader = null; document.getElementById('connect').textContent = '⚡ connect board'; }
async function readLoop() {
  const decoder = new TextDecoderStream(); port.readable.pipeTo(decoder.writable).catch(() => {}); reader = decoder.readable.getReader();
  let buf = '';
  try { while (true) { const { value, done } = await reader.read(); if (done) break; buf += value; let i; while ((i = buf.indexOf('\n')) >= 0) { handleLine(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } } }
  catch (e) { document.getElementById('warn').textContent = 'serial read stopped: ' + (e.message || e); }
  if (port) await disconnect();
}
function handleLine(line) {
  if (!line) return; lastLine = line;
  if (line[0] === '#') { const m = line.match(/names?\s*:\s*(.+)/i); if (m) setChannels(m[1].split(',').map((s) => s.trim())); return; }
  const vals = line.split(/[,\s;]+/).map(Number).filter((v) => !Number.isNaN(v)); if (!vals.length) return;
  if (vals.length !== names.length) setChannels(vals.map((_, i) => (names[i] && names.length === vals.length) ? names[i] : 'ch' + (i + 1)));
  lines++; vals.forEach((v, i) => { if (i < MAXCH) { raw[i] = v; lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); } });
}
function simulate() {
  const [sx, sy] = sensorPos(); raw[0] = constrain(dist(mouseX, mouseY, sx, sy) / 4, 2, 120);                       // "cm" from the sensor icon
  if (mouseIsPressed && hit()) press = min(1, press + 0.04); else press = max(0, press - 0.08); raw[1] = press;
  lines++; raw.forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); });
}
function sensorPos() { return [60, height * 0.6]; }
function padRect() { return { x: width - 60 - min(width * 0.25, 220), y: height * 0.45, w: min(width * 0.25, 220), h: min(width * 0.25, 220) * 0.75 }; }
function hit() { const r = padRect(); return mouseX > r.x && mouseX < r.x + r.w && mouseY > r.y && mouseY < r.y + r.h; }
function draw() {
  background(20, 22, 27);
  if (sim) simulate();
  for (let i = 0; i < raw.length; i++) feat[i] = hi[i] > lo[i] ? constrain((raw[i] - lo[i]) / (hi[i] - lo[i]), 0, 1) : 0;
  if (sim || port) wekIn.send(feat);
  const top = document.querySelector('.hud').getBoundingClientRect().bottom + 24;
  noStroke(); textSize(12);
  for (let i = 0; i < names.length; i++) { const y = top + i * 30; fill(42, 46, 56); rect(140, y, width - 400, 10, 5); fill(94, 196, 255); rect(140, y, (width - 400) * feat[i], 10, 5); fill(232, 233, 238); textAlign(RIGHT); text(names[i], 130, y + 10); textAlign(LEFT); fill(154, 159, 174); text(`${raw[i].toFixed(2)}  (range ${isFinite(lo[i]) ? lo[i].toFixed(1) : '–'} … ${isFinite(hi[i]) ? hi[i].toFixed(1) : '–'}) → ${feat[i].toFixed(2)}`, width - 250, y + 10); }
  if (sim) {
    const [sx, sy] = sensorPos(); fill(94, 196, 255); rect(sx - 14, sy - 20, 28, 40, 4); stroke(94, 196, 255, 60); noFill(); for (let r = 1; r < 6; r++) arc(sx, sy, r * 90, r * 90, -0.5, 0.5); noStroke();
    fill(154, 159, 174); text('distance sensor: move the mouse towards it', sx + 24, sy + 40);
    const r = padRect(); fill(255, 92, 108, 60 + 180 * press); rect(r.x, r.y, r.w, r.h, 12); fill(154, 159, 174); text('pressure pad: hold the mouse button on it', r.x, r.y - 10);
  }
  const s = wekIn.status;
  document.getElementById('st').textContent = (port ? `board connected · ${lines} lines · last "${lastLine.slice(0, 40)}" · ` : sim ? 'simulating · ' : 'no board · ') + (s ? `hub: ${s.state} · ${s.examples} examples` : 'hub: not found (open the Wekinator hub sketch)');
}
window.serialHandleLine = handleLine; // lets a test (or the console) feed lines without a board
function windowResized() { resizeCanvas(windowWidth, windowHeight); }
