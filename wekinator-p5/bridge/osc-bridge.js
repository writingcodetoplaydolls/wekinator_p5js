#!/usr/bin/env node
/*
 * osc-bridge.js — WebSocket <-> UDP OSC bridge, so browser sketches using wekinator-bus.js can talk to
 * anything written for the original Wekinator (Processing, Max/MSP, SuperCollider, openFrameworks, Pd...).
 *
 *   npm install          (in this folder; only dependency is "ws")
 *   node osc-bridge.js [--ws 8025] [--listen 6448] [--send 12000] [--host 127.0.0.1]
 *
 * Defaults mirror Wekinator's: it listens for OSC on UDP 6448 (where input programs send /wek/inputs)
 * and sends OSC to UDP 12000 (where output programs expect /wek/outputs).
 *
 * In the browser:   new Wekinator({ bus: { websocket: 'ws://localhost:8025' } })
 *                   new WekInput({ websocket: 'ws://localhost:8025' })   // etc.
 *
 * Every OSC datagram received on UDP is forwarded to all WebSocket clients as JSON {addr, args};
 * every JSON message from a WebSocket client is encoded as OSC and sent to host:send.
 * Only float, int, string, double, true/false/nil types are handled (all Wekinator needs).
 */
const dgram = require('dgram');
const WebSocket = require('ws');

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : dflt; };
const WS_PORT = +opt('ws', 8025), LISTEN = +opt('listen', 6448), SEND = +opt('send', 12000), HOST = opt('host', '127.0.0.1');

// ---- OSC encode / decode ----
function pad4(n) { return (n + 4) & ~3; }
function encodeString(s) { const b = Buffer.from(s + '\0', 'utf8'); const out = Buffer.alloc(pad4(b.length - 1)); b.copy(out); return out; }
function encode(addr, args) {
  let tags = ',', parts = [];
  for (const a of args) {
    if (typeof a === 'number') { if (Number.isInteger(a) && Math.abs(a) < 2 ** 31 && opt('ints', '0') === '1') { tags += 'i'; const b = Buffer.alloc(4); b.writeInt32BE(a); parts.push(b); } else { tags += 'f'; const b = Buffer.alloc(4); b.writeFloatBE(a); parts.push(b); } }
    else if (typeof a === 'string') { tags += 's'; parts.push(encodeString(a)); }
    else if (a === true) tags += 'T'; else if (a === false) tags += 'F'; else if (a == null) tags += 'N';
    else { tags += 's'; parts.push(encodeString(JSON.stringify(a))); }
  }
  return Buffer.concat([encodeString(addr), encodeString(tags), ...parts]);
}
function readString(buf, off) { const end = buf.indexOf(0, off); const s = buf.toString('utf8', off, end); return [s, pad4(end)]; }
function decode(buf) {
  let off = 0, addr, tags; [addr, off] = readString(buf, off);
  if (addr === '#bundle') { // flatten bundles
    const msgs = []; off = 16; while (off < buf.length) { const len = buf.readInt32BE(off); off += 4; msgs.push(...decode(buf.subarray(off, off + len))); off += len; } return msgs;
  }
  [tags, off] = readString(buf, off);
  const args = [];
  for (const t of tags.slice(1)) {
    if (t === 'f') { args.push(buf.readFloatBE(off)); off += 4; }
    else if (t === 'i') { args.push(buf.readInt32BE(off)); off += 4; }
    else if (t === 'd') { args.push(buf.readDoubleBE(off)); off += 8; }
    else if (t === 's' || t === 'S') { let s; [s, off] = readString(buf, off); args.push(s); }
    else if (t === 'T') args.push(true); else if (t === 'F') args.push(false); else if (t === 'N') args.push(null);
    else if (t === 'b') { const n = buf.readInt32BE(off); off += 4 + pad4(n - 1); args.push(null); }
  }
  return [{ addr, args }];
}

// ---- wiring (only when run directly; require() gives you encode/decode) ----
if (require.main === module) main();
function main() {
const udp = dgram.createSocket('udp4');
const wss = new WebSocket.Server({ port: WS_PORT });
const clients = new Set();
wss.on('connection', (ws) => {
  clients.add(ws); log(`browser connected (${clients.size})`);
  ws.on('message', (data) => {
    try { const m = JSON.parse(data); if (typeof m.addr !== 'string') return; udp.send(encode(m.addr, m.args || []), SEND, HOST); } catch (e) { log('bad ws message: ' + e.message); }
  });
  ws.on('close', () => { clients.delete(ws); log(`browser disconnected (${clients.size})`); });
});
udp.on('message', (buf) => {
  let msgs; try { msgs = decode(buf); } catch (e) { return log('bad OSC packet: ' + e.message); }
  for (const m of msgs) { const s = JSON.stringify(m); for (const c of clients) if (c.readyState === 1) c.send(s); }
});
udp.bind(LISTEN, () => log(`UDP OSC in  : ${LISTEN}\nUDP OSC out : ${HOST}:${SEND}\nWebSocket   : ws://localhost:${WS_PORT}`));
}
function log(s) { if (opt('quiet', '0') !== '1') console.log('[osc-bridge] ' + s); }
module.exports = { encode, decode };
