// Starts the bridge on free ports, then checks both directions with a fake OSC peer. Run: node test/bridge.test.js
const dgram = require('dgram'), { spawn } = require('child_process'), path = require('path');
const WebSocket = require('ws'); global.WebSocket = WebSocket; global.performance = global.performance || { now: () => Date.now() };
const { encode, decode } = require('../bridge/osc-bridge.js');
const WekBus = require('../lib/wekinator-bus.js');
const WS = 18025, LISTEN = 16448, SEND = 22000;
let fails = 0; const check = (n, c, i) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (i ? '  (' + i + ')' : '')); if (!c) fails++; };
(async () => {
  // encode/decode round trip
  const m = decode(encode('/wek/outputs', [0.25, 'hi', true, null, 3]))[0];
  check('OSC encode/decode round trip', m.addr === '/wek/outputs' && m.args[0] === 0.25 && m.args[1] === 'hi' && m.args[2] === true && m.args[3] === null && m.args[4] === 3, JSON.stringify(m));
  const bridge = spawn('node', [path.join(__dirname, '../bridge/osc-bridge.js'), '--ws', WS, '--listen', LISTEN, '--send', SEND, '--quiet', '1'], { stdio: 'inherit' });
  await new Promise((r) => setTimeout(r, 500));
  const peer = dgram.createSocket('udp4'); await new Promise((r) => peer.bind(SEND, r));
  const got = []; peer.on('message', (b) => got.push(...decode(b)));
  const bus = new WekBus({ broadcast: false, frames: false, websocket: 'ws://localhost:' + WS });
  const fromOsc = []; bus.onInputs((a) => fromOsc.push(a));
  await new Promise((r) => setTimeout(r, 300));
  bus.sendOutputs([0.5, 0.75]);
  await new Promise((r) => setTimeout(r, 300));
  check('browser bus -> bridge -> UDP /wek/outputs', got.length === 1 && got[0].addr === '/wek/outputs' && got[0].args[1] === 0.75, JSON.stringify(got));
  peer.send(encode('/wek/inputs', [0.1, 0.9]), LISTEN, '127.0.0.1');
  await new Promise((r) => setTimeout(r, 300));
  check('UDP /wek/inputs -> bridge -> browser bus', fromOsc.length === 1 && Math.abs(fromOsc[0][1] - 0.9) < 1e-6, JSON.stringify(fromOsc));
  bus.close(); peer.close(); bridge.kill();
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})();
