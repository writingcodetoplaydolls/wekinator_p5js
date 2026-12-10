/*
 * wekinator-bus.js — message transport for Wekinator-style input / output sketches.
 *
 * Wekinator's original design put three independent programs side by side:
 *   input sketch  --/wek/inputs-->  Wekinator  --/wek/outputs-->  output sketch
 * all talking OSC over UDP. This file keeps that shape in the browser.
 *
 * Messages are plain objects shaped like OSC: { addr: '/wek/inputs', args: [0.1, 0.9] }.
 *
 * Transports (all can be active at once; messages are de-duplicated by id):
 *   - BroadcastChannel  : other tabs / iframes on the same origin (p5 editor tabs, demo page frames)
 *   - postMessage       : parent <-> child iframes, even across origins
 *   - WebSocket         : a bridge (bridge/osc-bridge.js) that converts to real UDP OSC,
 *                         so Processing / Max / SuperCollider / openFrameworks sketches
 *                         written for the original Wekinator work unchanged.
 *
 * Minimal API for sketch authors:
 *
 *   const wekIn = new WekInput({ names: ['x', 'y'] });   // in an input sketch
 *   wekIn.send([mouseX / width, mouseY / height]);       // call once per frame
 *
 *   const wekOut = new WekOutput();                      // in an output sketch
 *   wekOut.onOutputs(values => { ... });                 // called whenever Wekinator sends
 *   wekOut.values                                        // or poll the latest values
 *
 * Addresses follow Wekinator 2.x:
 *   /wek/inputs  f...            features from an input sketch
 *   /wek/outputs f...            model outputs from Wekinator
 *   /wekinator/control/<cmd>     control messages (startRecording, train, startRunning, ...)
 *   /wekinator/status            hub state broadcast (an addition, not in the original)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WekBus = factory(), root.WekInput = root.WekBus.WekInput, root.WekOutput = root.WekBus.WekOutput;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  let nextId = 0;
  const peerId = Math.random().toString(36).slice(2, 10);

  class WekBus {
    /**
     * @param {object} [opts]
     * @param {string}  [opts.channel='wekinator']  BroadcastChannel name (lets several Wekinators coexist)
     * @param {boolean} [opts.broadcast=true]       use BroadcastChannel
     * @param {boolean} [opts.frames=true]          relay through window.parent / child iframes
     * @param {string}  [opts.websocket]            e.g. 'ws://localhost:8025' for the OSC bridge
     * @param {boolean} [opts.relay=false]          this page is a hub: forward frame messages to all other frames
     * @param {boolean} [opts.loopback=true]        also deliver sent messages to this bus's own listeners
     *                                              (lets a hub and sketches share one bus in one page)
     */
    constructor(opts = {}) {
      this.opts = Object.assign({ channel: 'wekinator', broadcast: true, frames: true, relay: false, loopback: true }, opts);
      this.listeners = [];     // { pattern, fn }
      this.seen = new Map();   // id -> timestamp, for de-duplication
      this.frames = new Set(); // child windows that have talked to us (when relay)
      this.ws = null;
      this.wsQueue = [];
      this.id = peerId;

      if (this.opts.broadcast && typeof BroadcastChannel !== 'undefined') {
        try {
          this.bc = new BroadcastChannel(this.opts.channel);
          this.bc.onmessage = (e) => this._receive(e.data, 'broadcast', null);
        } catch (e) { this.bc = null; }
      }
      if (this.opts.frames && typeof window !== 'undefined') {
        window.addEventListener('message', (e) => {
          const m = e.data;
          if (!m || m.__wek !== true) return;
          if (this.opts.relay && e.source && e.source !== window) this.frames.add(e.source);
          this._receive(m, 'frame', e.source);
        });
      }
      if (this.opts.websocket) this.connect(this.opts.websocket);
    }

    /** Connect (or reconnect) to a WebSocket OSC bridge. */
    connect(url) {
      if (typeof WebSocket === 'undefined') return;
      this.wsUrl = url;
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onopen = () => { this.wsQueue.forEach((s) => ws.send(s)); this.wsQueue = []; this.emitLocal('/wekbus/connected', [url]); };
      ws.onmessage = (e) => { try { const m = JSON.parse(e.data); m.__wek = true; this._receive(m, 'websocket', null); } catch (err) { /* ignore */ } };
      ws.onclose = () => { this.emitLocal('/wekbus/disconnected', [url]); if (this.wsUrl) setTimeout(() => this.wsUrl && this.connect(this.wsUrl), 2000); };
      ws.onerror = () => {};
    }
    disconnect() { this.wsUrl = null; if (this.ws) this.ws.close(); this.ws = null; }

    /** Send a message to everyone (including other transports). */
    send(addr, args = []) {
      const m = { __wek: true, id: peerId + ':' + (nextId++), from: peerId, addr, args: Array.isArray(args) ? args : [args], t: Date.now() };
      this._mark(m.id);
      this._forward(m, null);
      if (this.opts.loopback) this._dispatch(m);
      return m;
    }

    /** Deliver a message to local listeners only (no transport). */
    emitLocal(addr, args = []) { this._dispatch({ addr, args, from: peerId, local: true }); }

    /**
     * Listen. pattern may be an exact address, a prefix ending in '/' or '*', or a RegExp.
     * fn(args, message)
     */
    on(pattern, fn) { const l = { pattern, fn }; this.listeners.push(l); return () => this.off(l); }
    off(l) { this.listeners = this.listeners.filter((x) => x !== l && x.fn !== l); }

    /** Convenience listeners for the standard addresses. */
    onInputs(fn)  { return this.on('/wek/inputs', fn); }
    onOutputs(fn) { return this.on('/wek/outputs', fn); }
    onControl(fn) { return this.on(/^\/wekinator\/control\//, (args, m) => fn(m.addr.slice('/wekinator/control/'.length), args, m)); }

    sendInputs(values)  { return this.send('/wek/inputs', values); }
    sendOutputs(values) { return this.send('/wek/outputs', values); }
    control(cmd, args)  { return this.send('/wekinator/control/' + cmd, args || []); }

    close() { if (this.bc) this.bc.close(); this.disconnect(); this.listeners = []; }

    // ---- internals ----
    _mark(id) {
      const now = Date.now();
      this.seen.set(id, now);
      if (this.seen.size > 2000) for (const [k, t] of this.seen) if (now - t > 5000) this.seen.delete(k);
    }
    _receive(m, via, source) {
      if (!m || typeof m.addr !== 'string') return;
      if (m.id && this.seen.has(m.id)) return;
      if (m.id) this._mark(m.id);
      if (this.opts.relay) this._forward(m, source, via);
      this._dispatch(m);
    }
    _forward(m, exceptSource, via) {
      if (this.bc && via !== 'broadcast') { try { this.bc.postMessage(m); } catch (e) { /* ignore */ } }
      if (this.opts.frames && typeof window !== 'undefined') {
        if (window.parent && window.parent !== window && window.parent !== exceptSource) {
          try { window.parent.postMessage(m, '*'); } catch (e) { /* ignore */ }
        }
        if (this.opts.relay) {
          const children = new Set(this.frames);
          const iframes = document.querySelectorAll('iframe');
          iframes.forEach((f) => f.contentWindow && children.add(f.contentWindow));
          children.forEach((w) => { if (w !== exceptSource) { try { w.postMessage(m, '*'); } catch (e) { /* ignore */ } } });
        }
      }
      if (via !== 'websocket' && this.wsUrl) {
        const s = JSON.stringify({ addr: m.addr, args: m.args });
        if (this.ws && this.ws.readyState === 1) this.ws.send(s); else this.wsQueue.push(s);
        if (this.wsQueue.length > 200) this.wsQueue.shift();
      }
    }
    _dispatch(m) {
      for (const l of this.listeners.slice()) {
        const p = l.pattern;
        let ok = false;
        if (p instanceof RegExp) ok = p.test(m.addr);
        else if (typeof p === 'string') {
          if (p.endsWith('*')) ok = m.addr.startsWith(p.slice(0, -1));
          else if (p.endsWith('/')) ok = m.addr.startsWith(p);
          else ok = m.addr === p;
        }
        if (ok) { try { l.fn(m.args, m); } catch (e) { console.error('[WekBus] listener error', e); } }
      }
    }
  }

  /** Helper for input sketches. */
  class WekInput {
    /**
     * @param {object} [opts]  WekBus options plus:
     * @param {string[]} [opts.names]   input names, announced to the hub (/wekinator/control/setInputNames)
     * @param {number}   [opts.rate]    max messages per second (default 60)
     */
    constructor(opts = {}) {
      this.bus = opts.bus || new WekBus(opts);
      this.names = opts.names || null;
      this.minInterval = 1000 / (opts.rate || 60);
      this.lastSent = 0;
      this.status = null;
      this.bus.on('/wekinator/status', (args) => { this.status = args[0]; });
      // Announce names now and whenever a hub appears / asks.
      if (this.names) {
        this.bus.control('setInputNames', this.names);
        this.bus.on('/wekinator/control/hello', () => this.bus.control('setInputNames', this.names));
      }
    }
    /** Send a feature vector. Throttled to opts.rate. Returns true if sent. */
    send(values) {
      const now = performance.now();
      if (now - this.lastSent < this.minInterval) return false;
      this.lastSent = now;
      this.bus.sendInputs(Array.from(values, Number));
      return true;
    }
    /** Remote-control the hub from the input sketch (like Wekinator's control messages). */
    control(cmd, args) { return this.bus.control(cmd, args); }
    get hubState() { return this.status ? this.status.state : 'unknown'; }
  }

  /** Helper for output sketches. */
  class WekOutput {
    /**
     * @param {object} [opts]  WekBus options plus:
     * @param {string[]} [opts.names]      output names (announced via setOutputNames)
     * @param {number}   [opts.smoothing]  0..1: how much of the distance to the latest value remains after
     *                                     one 60 fps frame (0 = none, 0.5 = halves every 16 ms, 0.9 = slow glide).
     *                                     Time-based, so values converge even if the hub sends one message.
     */
    constructor(opts = {}) {
      this.bus = opts.bus || new WekBus(opts);
      this.values = [];        // smoothed, kept current by a frame tick (and by get())
      this.raw = [];           // latest values received
      this.smoothing = opts.smoothing || 0;
      this.callbacks = [];
      this.gestureCallbacks = [];
      this.names = opts.names || null;
      this.status = null;
      this.lastUpdate = 0;
      this._lastTick = 0;
      this.bus.onOutputs((args) => {
        this.raw = args.slice();
        if (!this.smoothing || this.values.length !== args.length) this.values = args.slice();
        this.lastUpdate = performance.now();
        this.callbacks.forEach((fn) => fn(this.values, this.raw));
      });
      this.bus.on('/wek/outputs/dtw', (args) => this.gestureCallbacks.forEach((fn) => fn(args[0], args[1])));
      this.bus.on('/wekinator/status', (args) => { this.status = args[0]; });
      if (this.names) {
        this.bus.control('setOutputNames', this.names);
        this.bus.on('/wekinator/control/hello', () => this.bus.control('setOutputNames', this.names));
      }
      if (typeof requestAnimationFrame === 'function') { const loop = () => { this._tick(); this._raf = requestAnimationFrame(loop); }; this._raf = requestAnimationFrame(loop); }
    }
    _tick() {
      const now = performance.now(), dt = this._lastTick ? now - this._lastTick : 16; this._lastTick = now;
      if (!this.smoothing || !this.raw.length) return;
      const keep = Math.pow(this.smoothing, dt / 16.67); // fraction of the gap left after dt
      for (let i = 0; i < this.raw.length; i++) this.values[i] = this.raw[i] + (this.values[i] - this.raw[i]) * keep;
    }
    onOutputs(fn) { this.callbacks.push(fn); return this; }
    /** DTW gesture matches: fn(gestureIndex, distance) */
    onGesture(fn) { this.gestureCallbacks.push(fn); return this; }
    /** Latest (smoothed) value of output i, or dflt if none received yet. */
    get(i, dflt = 0) { if (!this._raf) this._tick(); return this.values.length > i ? this.values[i] : dflt; }
    control(cmd, args) { return this.bus.control(cmd, args); }
    get hubState() { return this.status ? this.status.state : 'unknown'; }
    close() { if (this._raf) cancelAnimationFrame(this._raf); this.bus.close(); }
  }

  WekBus.WekInput = WekInput;
  WekBus.WekOutput = WekOutput;
  WekBus.peerId = peerId;
  return WekBus;
});
