/*
 * wekinator.js — an interactive machine learning hub for p5.js, after Rebecca Fiebrink's Wekinator.
 *
 * Shape of the system (same as the original):
 *   input sketch  --/wek/inputs-->  [ Wekinator hub: record -> train -> run ]  --/wek/outputs-->  output sketch
 *
 * This file holds the hub: the learners (kNN, neural network, linear / polynomial regression,
 * Gaussian naive Bayes, dynamic time warping), the record/train/run state machine, the
 * save/load format, and a DOM GUI modelled on Wekinator's main window.
 * Transport lives in wekinator-bus.js (loaded first).
 *
 * Quick use inside a p5 sketch (the hub as its own sketch):
 *
 *   let wek;
 *   function setup() {
 *     noCanvas();
 *     wek = new Wekinator({ inputs: 2, outputs: 3 });   // 3 continuous outputs in [0,1]
 *     new WekinatorGUI(wek);                            // record / train / run panel
 *   }
 *
 * Everything can also be driven programmatically or by control messages from input sketches:
 *   wek.startRecording(); wek.stopRecording(); wek.train(); wek.startRunning(); ...
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./wekinator-bus.js'));
  else { const W = factory(root.WekBus); root.Wekinator = W; root.WekinatorGUI = W.GUI; root.WekModels = W.models; }
})(typeof self !== 'undefined' ? self : this, function (WekBus) {
  'use strict';

  // ------------------------------------------------------------------------------------------
  // Small numeric helpers
  // ------------------------------------------------------------------------------------------
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const zeros = (n) => new Array(n).fill(0);
  const sq = (x) => x * x;
  let rngState = 12345;
  // Deterministic RNG so retraining with the same data gives the same model (helps debugging).
  function rand() { rngState = (rngState * 1664525 + 1013904223) >>> 0; return rngState / 4294967296; }
  function randn() { let u = 0, v = 0; while (u === 0) u = rand(); while (v === 0) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  /** Per-feature standardization (z-score). Wekinator normalizes inputs before training. */
  class Standardizer {
    fit(X) {
      const d = X[0].length, n = X.length;
      this.mean = zeros(d); this.std = zeros(d);
      for (const x of X) for (let j = 0; j < d; j++) this.mean[j] += x[j] / n;
      for (const x of X) for (let j = 0; j < d; j++) this.std[j] += sq(x[j] - this.mean[j]) / n;
      for (let j = 0; j < d; j++) { this.std[j] = Math.sqrt(this.std[j]); if (this.std[j] < 1e-9) this.std[j] = 1; }
      return this;
    }
    apply(x) { return x.map((v, j) => (v - this.mean[j]) / this.std[j]); }
    toJSON() { return { mean: this.mean, std: this.std }; }
    static fromJSON(o) { const s = new Standardizer(); s.mean = o.mean; s.std = o.std; return s; }
  }

  // ------------------------------------------------------------------------------------------
  // Learners. Each has: train(X, y) ; predict(x) -> number ; toJSON() ; static fromJSON()
  // Classifiers return a class index (0-based int). Regressors return a float.
  // ------------------------------------------------------------------------------------------

  /** k-nearest neighbours. Wekinator's default classifier (k = 1). Also works as a regressor. */
  class KNN {
    constructor(opts = {}) { this.k = opts.k || 1; this.mode = opts.mode || 'classification'; this.type = 'knn'; }
    train(X, y) {
      this.std = new Standardizer().fit(X);
      this.X = X.map((x) => this.std.apply(x)); this.y = y.slice();
      return { examples: X.length };
    }
    predict(x) {
      if (!this.X || !this.X.length) return 0;
      const z = this.std.apply(x);
      const d = this.X.map((xi, i) => { let s = 0; for (let j = 0; j < z.length; j++) s += sq(z[j] - xi[j]); return [s, i]; });
      d.sort((a, b) => a[0] - b[0]);
      const k = Math.min(this.k, d.length);
      if (this.mode === 'regression') { let s = 0; for (let i = 0; i < k; i++) s += this.y[d[i][1]]; return s / k; }
      const votes = new Map();
      for (let i = 0; i < k; i++) { const c = this.y[d[i][1]]; votes.set(c, (votes.get(c) || 0) + 1 / (1 + d[i][0])); }
      let best = 0, bestV = -1; for (const [c, v] of votes) if (v > bestV) { bestV = v; best = c; }
      return best;
    }
    toJSON() { return { type: 'knn', k: this.k, mode: this.mode, std: this.std, X: this.X, y: this.y }; }
    static fromJSON(o) { const m = new KNN(o); m.std = Standardizer.fromJSON(o.std); m.X = o.X; m.y = o.y; return m; }
  }

  /**
   * Multilayer perceptron trained with Adam. Wekinator's default regressor: one hidden layer
   * with as many nodes as inputs, sigmoid units, output scaled to the output range.
   * mode 'regression' => linear output on standardized target; 'classification' => softmax.
   */
  class NeuralNet {
    constructor(opts = {}) {
      this.type = 'nn';
      this.hidden = opts.hidden || null;      // array of layer sizes; null => [max(inputs,3)]
      this.epochs = opts.epochs || 400;
      this.lr = opts.lr || 0.01;
      this.l2 = opts.l2 == null ? 1e-4 : opts.l2;
      this.activation = opts.activation || 'tanh';
      this.mode = opts.mode || 'regression';
      this.numClasses = opts.numClasses || 0;
    }
    _act(v) { return this.activation === 'relu' ? Math.max(0, v) : this.activation === 'sigmoid' ? 1 / (1 + Math.exp(-v)) : Math.tanh(v); }
    _dact(a) { return this.activation === 'relu' ? (a > 0 ? 1 : 0) : this.activation === 'sigmoid' ? a * (1 - a) : 1 - a * a; }
    _init(sizes) {
      this.sizes = sizes; this.W = []; this.b = [];
      for (let l = 0; l < sizes.length - 1; l++) {
        const fanIn = sizes[l], fanOut = sizes[l + 1], s = Math.sqrt(2 / (fanIn + fanOut));
        this.W.push(Array.from({ length: fanOut }, () => Array.from({ length: fanIn }, () => randn() * s)));
        this.b.push(zeros(fanOut));
      }
    }
    _forward(x) {
      const acts = [x];
      let a = x;
      for (let l = 0; l < this.W.length; l++) {
        const W = this.W[l], b = this.b[l], out = new Array(W.length);
        const last = l === this.W.length - 1;
        for (let i = 0; i < W.length; i++) { let s = b[i]; const w = W[i]; for (let j = 0; j < a.length; j++) s += w[j] * a[j]; out[i] = last ? s : this._act(s); }
        if (last && this.mode === 'classification') { // softmax
          const mx = Math.max(...out); let sum = 0; for (let i = 0; i < out.length; i++) { out[i] = Math.exp(out[i] - mx); sum += out[i]; } for (let i = 0; i < out.length; i++) out[i] /= sum;
        }
        acts.push(out); a = out;
      }
      return acts;
    }
    train(X, y, onProgress) {
      const n = X.length, d = X[0].length;
      this.std = new Standardizer().fit(X);
      const Xs = X.map((x) => this.std.apply(x));
      let T;
      if (this.mode === 'classification') {
        this.numClasses = Math.max(this.numClasses, Math.max(...y) + 1);
        T = y.map((c) => { const t = zeros(this.numClasses); t[c] = 1; return t; });
      } else {
        this.yMean = y.reduce((a, b) => a + b, 0) / n;
        this.yStd = Math.sqrt(y.reduce((a, b) => a + sq(b - this.yMean), 0) / n) || 1;
        T = y.map((v) => [(v - this.yMean) / this.yStd]);
      }
      const hidden = this.hidden || [Math.max(d, 3)];
      const outSize = this.mode === 'classification' ? this.numClasses : 1;
      this._init([d, ...hidden, outSize]);
      // Adam state
      const mW = this.W.map((W) => W.map((r) => zeros(r.length))), vW = this.W.map((W) => W.map((r) => zeros(r.length)));
      const mb = this.b.map((b) => zeros(b.length)), vb = this.b.map((b) => zeros(b.length));
      const b1 = 0.9, b2 = 0.999, eps = 1e-8;
      let loss = 0;
      const batch = Math.min(n, 32);
      let step = 0;
      const order = Array.from({ length: n }, (_, i) => i);
      for (let ep = 0; ep < this.epochs; ep++) {
        for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
        loss = 0;
        for (let s = 0; s < n; s += batch) {
          const idx = order.slice(s, s + batch);
          const gW = this.W.map((W) => W.map((r) => zeros(r.length))), gb = this.b.map((b) => zeros(b.length));
          for (const i of idx) {
            const acts = this._forward(Xs[i]);
            const out = acts[acts.length - 1];
            let delta = out.map((o, k) => o - T[i][k]); // dL/dz for MSE (linear) and softmax-CE alike
            if (this.mode === 'classification') loss -= Math.log(Math.max(out[y[i]], 1e-12)) / n; else loss += 0.5 * sq(delta[0]) / n;
            for (let l = this.W.length - 1; l >= 0; l--) {
              const aPrev = acts[l];
              for (let k = 0; k < delta.length; k++) { gb[l][k] += delta[k]; const g = gW[l][k]; for (let j = 0; j < aPrev.length; j++) g[j] += delta[k] * aPrev[j]; }
              if (l > 0) {
                const nd = zeros(aPrev.length);
                for (let j = 0; j < aPrev.length; j++) { let s2 = 0; for (let k = 0; k < delta.length; k++) s2 += this.W[l][k][j] * delta[k]; nd[j] = s2 * this._dact(aPrev[j]); }
                delta = nd;
              }
            }
          }
          step++;
          const c1 = 1 - Math.pow(b1, step), c2 = 1 - Math.pow(b2, step);
          for (let l = 0; l < this.W.length; l++) for (let k = 0; k < this.W[l].length; k++) {
            for (let j = 0; j < this.W[l][k].length; j++) {
              const g = gW[l][k][j] / idx.length + this.l2 * this.W[l][k][j];
              mW[l][k][j] = b1 * mW[l][k][j] + (1 - b1) * g; vW[l][k][j] = b2 * vW[l][k][j] + (1 - b2) * g * g;
              this.W[l][k][j] -= this.lr * (mW[l][k][j] / c1) / (Math.sqrt(vW[l][k][j] / c2) + eps);
            }
            const g = gb[l][k] / idx.length;
            mb[l][k] = b1 * mb[l][k] + (1 - b1) * g; vb[l][k] = b2 * vb[l][k] + (1 - b2) * g * g;
            this.b[l][k] -= this.lr * (mb[l][k] / c1) / (Math.sqrt(vb[l][k] / c2) + eps);
          }
        }
        if (onProgress && ep % 20 === 0) onProgress(ep / this.epochs, loss);
        if (loss < 1e-7) break;
      }
      this.loss = loss;
      return { examples: n, loss };
    }
    predictProba(x) { const acts = this._forward(this.std.apply(x)); return acts[acts.length - 1]; }
    predict(x) {
      if (!this.W) return 0;
      const out = this.predictProba(x);
      if (this.mode === 'classification') { let b = 0; for (let i = 1; i < out.length; i++) if (out[i] > out[b]) b = i; return b; }
      return out[0] * this.yStd + this.yMean;
    }
    toJSON() { return { type: 'nn', hidden: this.hidden, epochs: this.epochs, lr: this.lr, l2: this.l2, activation: this.activation, mode: this.mode, numClasses: this.numClasses, std: this.std, sizes: this.sizes, W: this.W, b: this.b, yMean: this.yMean, yStd: this.yStd }; }
    static fromJSON(o) { const m = new NeuralNet(o); Object.assign(m, { sizes: o.sizes, W: o.W, b: o.b, yMean: o.yMean, yStd: o.yStd }); m.std = Standardizer.fromJSON(o.std); return m; }
  }

  /** Linear (degree 1) or polynomial (degree 2) regression via ridge-regularized normal equations. */
  class LinearRegression {
    constructor(opts = {}) { this.type = opts.degree === 2 ? 'poly' : 'linear'; this.degree = opts.degree || 1; this.ridge = opts.ridge == null ? 1e-3 : opts.ridge; }
    _features(z) {
      const f = [1, ...z];
      if (this.degree >= 2) for (let i = 0; i < z.length; i++) for (let j = i; j < z.length; j++) f.push(z[i] * z[j]);
      return f;
    }
    train(X, y) {
      this.std = new Standardizer().fit(X);
      const F = X.map((x) => this._features(this.std.apply(x)));
      const p = F[0].length;
      // A = F^T F + ridge I, b = F^T y  ;  solve A w = b by Gauss-Jordan with partial pivoting
      const A = Array.from({ length: p }, () => zeros(p + 1));
      for (let r = 0; r < F.length; r++) { const f = F[r]; for (let i = 0; i < p; i++) { for (let j = 0; j < p; j++) A[i][j] += f[i] * f[j]; A[i][p] += f[i] * y[r]; } }
      for (let i = 1; i < p; i++) A[i][i] += this.ridge; // no penalty on bias
      for (let c = 0; c < p; c++) {
        let piv = c; for (let r = c + 1; r < p; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
        [A[c], A[piv]] = [A[piv], A[c]];
        const d = A[c][c] || 1e-12;
        for (let j = c; j <= p; j++) A[c][j] /= d;
        for (let r = 0; r < p; r++) if (r !== c) { const m = A[r][c]; if (m) for (let j = c; j <= p; j++) A[r][j] -= m * A[c][j]; }
      }
      this.w = A.map((row) => row[p]);
      let err = 0; for (let r = 0; r < F.length; r++) err += sq(this._dot(F[r]) - y[r]) / F.length;
      return { examples: X.length, loss: err };
    }
    _dot(f) { let s = 0; for (let i = 0; i < f.length; i++) s += f[i] * this.w[i]; return s; }
    predict(x) { return this.w ? this._dot(this._features(this.std.apply(x))) : 0; }
    toJSON() { return { type: this.type, degree: this.degree, ridge: this.ridge, std: this.std, w: this.w }; }
    static fromJSON(o) { const m = new LinearRegression(o); m.std = Standardizer.fromJSON(o.std); m.w = o.w; return m; }
  }

  /** Gaussian naive Bayes classifier. */
  class NaiveBayes {
    constructor() { this.type = 'nb'; }
    train(X, y) {
      const d = X[0].length; this.classes = [...new Set(y)].sort((a, b) => a - b);
      this.stats = {};
      for (const c of this.classes) {
        const Xc = X.filter((_, i) => y[i] === c); const n = Xc.length;
        const mean = zeros(d), vari = zeros(d);
        for (const x of Xc) for (let j = 0; j < d; j++) mean[j] += x[j] / n;
        for (const x of Xc) for (let j = 0; j < d; j++) vari[j] += sq(x[j] - mean[j]) / n;
        for (let j = 0; j < d; j++) vari[j] += 1e-6;
        this.stats[c] = { mean, vari, prior: Math.log(n / X.length) };
      }
      return { examples: X.length };
    }
    predict(x) {
      if (!this.stats) return 0;
      let best = 0, bestLL = -Infinity;
      for (const c of this.classes) {
        const s = this.stats[c]; let ll = s.prior;
        for (let j = 0; j < x.length; j++) ll += -0.5 * Math.log(2 * Math.PI * s.vari[j]) - sq(x[j] - s.mean[j]) / (2 * s.vari[j]);
        if (ll > bestLL) { bestLL = ll; best = c; }
      }
      return best;
    }
    toJSON() { return { type: 'nb', classes: this.classes, stats: this.stats }; }
    static fromJSON(o) { const m = new NaiveBayes(); m.classes = o.classes; m.stats = o.stats; return m; }
  }

  /**
   * Dynamic time warping gesture recognizer (Wekinator's DTW project type).
   * Templates are resampled to `length` points; matching uses a Sakoe-Chiba band.
   */
  class DTW {
    constructor(opts = {}) { this.type = 'dtw'; this.length = opts.length || 32; this.band = opts.band == null ? 0.25 : opts.band; this.templates = []; /* {cls, seq} */ this.threshold = opts.threshold == null ? 1.0 : opts.threshold; }
    static resample(seq, n) {
      if (seq.length === 0) return [];
      if (seq.length === 1) return Array.from({ length: n }, () => seq[0].slice());
      const out = [];
      for (let i = 0; i < n; i++) {
        const t = (i / (n - 1)) * (seq.length - 1), i0 = Math.floor(t), i1 = Math.min(i0 + 1, seq.length - 1), f = t - i0;
        out.push(seq[i0].map((v, j) => v + (seq[i1][j] - v) * f));
      }
      return out;
    }
    addTemplate(cls, seq) { if (seq.length < 2) return false; this.templates.push({ cls, seq: DTW.resample(seq, this.length) }); return true; }
    clear(cls) { this.templates = cls == null ? [] : this.templates.filter((t) => t.cls !== cls); }
    get classes() { return [...new Set(this.templates.map((t) => t.cls))].sort((a, b) => a - b); }
    distance(a, b) {
      const n = a.length, m = b.length, w = Math.max(Math.floor(this.band * Math.max(n, m)), Math.abs(n - m) + 1);
      const D = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(Infinity)); D[0][0] = 0;
      for (let i = 1; i <= n; i++) for (let j = Math.max(1, i - w); j <= Math.min(m, i + w); j++) {
        let c = 0; for (let k = 0; k < a[i - 1].length; k++) c += sq(a[i - 1][k] - b[j - 1][k]);
        D[i][j] = Math.sqrt(c) + Math.min(D[i - 1][j], D[i][j - 1], D[i - 1][j - 1]);
      }
      return D[n][m] / (n + m); // length-normalized
    }
    /** Returns { cls, distance, distances: {cls: minDist} } or null if no templates. */
    classify(seq) {
      if (!this.templates.length || seq.length < 2) return null;
      const q = DTW.resample(seq, this.length);
      const per = {}; let best = null;
      for (const t of this.templates) { const d = this.distance(q, t.seq); if (per[t.cls] == null || d < per[t.cls]) per[t.cls] = d; if (!best || d < best.distance) best = { cls: t.cls, distance: d }; }
      best.distances = per; return best;
    }
    toJSON() { return { type: 'dtw', length: this.length, band: this.band, threshold: this.threshold, templates: this.templates }; }
    static fromJSON(o) { const m = new DTW(o); m.templates = o.templates || []; return m; }
  }

  // ------------------------------------------------------------------------------------------
  // RapidLib learners (optional). RapidLib is Michael Zbyszynski's C++ library "inspired by Wekinator"
  // (BSD-3), the engine inside InteractML for Unreal. Its Emscripten build exposes Regression (an MLP),
  // Classification (kNN) and SeriesClassification (DTW). Load it with a <script> tag before this file:
  //   <script src="https://cdn.jsdelivr.net/npm/rapidlib@1.2.0/RapidLib.js"></script>
  // and these learners appear in the hub's model dropdowns. They are useful when a class wants numbers
  // that match InteractML's, or wants to compare two implementations of the same algorithm.
  // The JS build has no weight export, so toJSON stores the training data and fromJSON retrains.
  function rapidLib() {
    const g = typeof globalThis !== 'undefined' ? globalThis : window;
    if (g.RapidLib && g.RapidLib.Regression) return g.RapidLib;
    if (g.Module && g.Module.Regression && g.Module.SeriesClassification) return g.Module; // the asm.js build's default global
    return null;
  }
  const needRL = () => { const r = rapidLib(); if (!r) throw new Error('RapidLib is not loaded: add <script src="https://cdn.jsdelivr.net/npm/rapidlib@1.2.0/RapidLib.js"></script> before wekinator.js'); return r; };

  class RapidRegression {
    constructor(opts = {}) { this.type = 'rlnn'; this.hiddenNodes = opts.hiddenNodes || 0; this.epochs = opts.epochs || 0; this.X = []; this.y = []; this.model = null; }
    train(X, y) {
      const RL = needRL();
      this.X = X.map((x) => x.slice()); this.y = y.slice();
      this.model = new RL.Regression();
      if (this.hiddenNodes) this.model.setNumHiddenNodes(this.hiddenNodes);
      if (this.epochs) this.model.setNumEpochs(this.epochs);
      const ok = this.model.train(X.map((x, i) => ({ input: x, output: [y[i]] })));
      if (!ok) { this.model = null; throw new Error('RapidLib regression training failed'); }
      return { examples: X.length, engine: 'rapidlib' };
    }
    predict(x) { if (!this.model) return 0; const out = this.model.run(x); const v = out && out.length ? out[0] : 0; return Number.isFinite(v) ? v : 0; }
    toJSON() { return { type: 'rlnn', hiddenNodes: this.hiddenNodes, epochs: this.epochs, X: this.X, y: this.y }; }
    static fromJSON(o) { const m = new RapidRegression(o); if (o.X && o.X.length && rapidLib()) m.train(o.X, o.y); else { m.X = o.X || []; m.y = o.y || []; } return m; }
  }
  class RapidKNN {
    constructor(opts = {}) { this.type = 'rlknn'; this.k = opts.k || 1; this.X = []; this.y = []; this.model = null; }
    train(X, y) {
      const RL = needRL();
      this.X = X.map((x) => x.slice()); this.y = y.slice();
      this.model = new RL.Classification();
      const ok = this.model.train(X.map((x, i) => ({ input: x, output: [y[i]] })));
      if (!ok) { this.model = null; throw new Error('RapidLib classification training failed'); }
      if (this.k > 1) { try { this.model.setK(0, this.k); } catch (e) { /* older builds */ } }
      return { examples: X.length, engine: 'rapidlib' };
    }
    predict(x) { if (!this.model) return 0; const out = this.model.run(x); return out && out.length ? Math.round(out[0]) : 0; }
    toJSON() { return { type: 'rlknn', k: this.k, X: this.X, y: this.y }; }
    static fromJSON(o) { const m = new RapidKNN(o); if (o.X && o.X.length && rapidLib()) m.train(o.X, o.y); else { m.X = o.X || []; m.y = o.y || []; } return m; }
  }
  /** Same interface as DTW, backed by RapidLib's SeriesClassification. Templates and queries are resampled to
   *  `length` points first, so distances are comparable in scale to the built-in DTW (cost / (2 * length)). */
  class RapidDTW {
    constructor(opts = {}) { this.type = 'rldtw'; this.length = opts.length || 32; this.threshold = opts.threshold == null ? 1.0 : opts.threshold; this.templates = []; this.model = null; this._dirty = true; }
    addTemplate(cls, seq) { if (seq.length < 2) return false; this.templates.push({ cls, seq: DTW.resample(seq, this.length) }); this._dirty = true; return true; }
    clear(cls) { this.templates = cls == null ? [] : this.templates.filter((t) => t.cls !== cls); this._dirty = true; }
    get classes() { return [...new Set(this.templates.map((t) => t.cls))].sort((a, b) => a - b); }
    _fit() {
      const RL = needRL();
      this.model = new RL.SeriesClassification();
      this.model.train(this.templates.map((t) => ({ input: t.seq, label: String(t.cls) })));
      this._dirty = false;
    }
    classify(seq) {
      if (!this.templates.length || seq.length < 2) return null;
      if (this._dirty || !this.model) this._fit();
      const q = DTW.resample(seq, this.length);
      const label = this.model.run(q);
      const costs = this.model.getCosts(); // one per template, in training order
      const per = {}; let best = null;
      this.templates.forEach((t, i) => {
        const d = (costs[i] == null ? Infinity : costs[i]) / (2 * this.length);
        if (per[t.cls] == null || d < per[t.cls]) per[t.cls] = d;
        if (!best || d < best.distance) best = { cls: t.cls, distance: d };
      });
      if (best && label != null && per[+label] != null) best = { cls: +label, distance: per[+label] }; // trust RapidLib's own choice
      best.distances = per; return best;
    }
    toJSON() { return { type: 'rldtw', length: this.length, threshold: this.threshold, templates: this.templates }; }
    static fromJSON(o) { const m = new RapidDTW(o); m.templates = o.templates || []; return m; }
  }

  const models = { KNN, NeuralNet, LinearRegression, NaiveBayes, DTW, Standardizer, RapidRegression, RapidKNN, RapidDTW, rapidLib };

  /** Registry: model type id -> { label, kind, make(outputSpec) } */
  const MODEL_TYPES = {
    nn:      { label: 'Neural network',       kind: 'regression',     make: (o) => new NeuralNet(Object.assign({ mode: 'regression' }, o)) },
    linear:  { label: 'Linear regression',    kind: 'regression',     make: (o) => new LinearRegression(Object.assign({ degree: 1 }, o)) },
    poly:    { label: 'Polynomial regression',kind: 'regression',     make: (o) => new LinearRegression(Object.assign({}, o, { degree: 2 })) },
    knnreg:  { label: 'k-NN regression',      kind: 'regression',     make: (o) => new KNN(Object.assign({ k: 3 }, o, { mode: 'regression' })) },
    knn:     { label: 'k-nearest neighbour',  kind: 'classification', make: (o) => new KNN(Object.assign({ k: 1 }, o, { mode: 'classification' })) },
    nnc:     { label: 'Neural net classifier',kind: 'classification', make: (o) => new NeuralNet(Object.assign({}, o, { mode: 'classification', numClasses: o.classes })) },
    nb:      { label: 'Naive Bayes',          kind: 'classification', make: () => new NaiveBayes() },
    // optional, only offered when RapidLib.js is loaded (see rapidLib() above)
    rlnn:    { label: 'RapidLib neural net',  kind: 'regression',     available: () => !!rapidLib(), make: (o) => new RapidRegression(o) },
    rlknn:   { label: 'RapidLib k-NN',        kind: 'classification', available: () => !!rapidLib(), make: (o) => new RapidKNN(Object.assign({ k: 1 }, o)) },
  };
  const MODEL_FROM_JSON = { knn: KNN, knnreg: KNN, nn: NeuralNet, nnc: NeuralNet, linear: LinearRegression, poly: LinearRegression, nb: NaiveBayes, dtw: DTW, rlnn: RapidRegression, rlknn: RapidKNN, rldtw: RapidDTW };
  const DTW_FROM_JSON = { dtw: DTW, rldtw: RapidDTW };

  // ------------------------------------------------------------------------------------------
  // The hub
  // ------------------------------------------------------------------------------------------
  class Wekinator {
    /**
     * @param {object} opts
     * @param {number|string[]} [opts.inputs=2]      count or names
     * @param {number|Array}    [opts.outputs=1]     count (all continuous 0..1) or specs:
     *          { name, type:'regression', min:0, max:1, model:'nn' }
     *          { name, type:'classification', classes:4, model:'knn' }
     * @param {boolean} [opts.dtw=false]            DTW gesture project instead of classification/regression
     * @param {number}  [opts.gestures=2]           number of gesture classes for a DTW project
     * @param {object}  [opts.bus]                  WekBus options (channel, websocket, relay) or a WekBus instance
     * @param {boolean} [opts.recordOnInput=true]   while recording, each incoming input vector becomes an example
     */
    constructor(opts = {}) {
      const inputs = opts.inputs == null ? 2 : opts.inputs;
      this.inputNames = Array.isArray(inputs) ? inputs.slice() : Array.from({ length: inputs }, (_, i) => 'input-' + (i + 1));
      this.dtwMode = !!opts.dtw;
      this.outputs = [];
      const outs = opts.outputs == null ? (this.dtwMode ? [] : 1) : opts.outputs;
      const specs = Array.isArray(outs) ? outs : Array.from({ length: outs }, () => ({}));
      specs.forEach((s, i) => this._addOutput(s, i));
      this.events = {};
      this.examples = [];            // { inputs:[], outputs:[], round:int }
      this.recordingRound = 0;
      this.state = 'idle';           // idle | recording | running
      this.recordOnInput = opts.recordOnInput !== false;
      this.currentInputs = zeros(this.inputNames.length);
      this.currentOutputs = this.outputs.map((o) => o.value);
      this.lastInputTime = 0;
      this.smoothing = opts.smoothing || 0;
      this.trained = false;
      this.inputSelection = null;    // per-output arrays of input indices (null => all)

      // DTW project state
      // dtwEngine: 'builtin' (default) or 'rapidlib' (needs RapidLib.js loaded)
      this.dtwEngine = opts.dtwEngine === 'rapidlib' ? 'rapidlib' : 'builtin';
      this.dtw = this.dtwEngine === 'rapidlib' ? new RapidDTW(opts.dtwOptions || {}) : new DTW(opts.dtwOptions || {});
      this.gestures = Array.from({ length: opts.gestures || 2 }, (_, i) => ({ name: 'gesture-' + (i + 1), count: 0 }));
      this.dtwRecording = null;      // { cls, seq }
      this.dtwBuffer = [];           // recent inputs for continuous matching
      this.dtwMaxLen = opts.dtwMaxLen || 120;
      this.dtwLastMatch = null;
      this.dtwCooldown = 0;
      this.dtwContinuous = opts.dtwContinuous !== false; // match a sliding window while running
      this.gestureSeq = null;

      // Transport
      this._ownsBus = !(opts.bus instanceof WekBus);
      this.bus = this._ownsBus ? new WekBus(Object.assign({ relay: true }, opts.bus || {})) : opts.bus;
      this._unsub = [this.bus.onInputs((args) => this.setInputs(args)), this.bus.onControl((cmd, args) => this.handleControl(cmd, args))];
      this.bus.control('hello'); // ask peers to re-announce their names
      this._statusTimer = setInterval(() => this.broadcastStatus(), 500);
    }

    _addOutput(spec, i) {
      const type = spec.type === 'classification' || spec.classes ? 'classification' : 'regression';
      const o = {
        name: spec.name || 'output-' + (i + 1), type, min: spec.min == null ? 0 : spec.min, max: spec.max == null ? 1 : spec.max,
        classes: spec.classes || 2, modelType: spec.model || (type === 'classification' ? 'knn' : 'nn'), modelOptions: spec.modelOptions || {},
        model: null, enabled: true, value: type === 'classification' ? 0 : (spec.min == null ? 0 : spec.min), trainStats: null,
      };
      if (type === 'regression' && spec.min == null && spec.max == null) o.value = 0;
      this.outputs.push(o);
      return o;
    }

    // ---- events: 'inputs', 'outputs', 'examples', 'state', 'trained', 'gesture', 'change' ----
    on(ev, fn) { (this.events[ev] = this.events[ev] || []).push(fn); return this; }
    off(ev, fn) { if (this.events[ev]) this.events[ev] = this.events[ev].filter((f) => f !== fn); return this; }
    emit(ev, ...a) { (this.events[ev] || []).forEach((f) => { try { f(...a); } catch (e) { console.error(e); } }); if (ev !== 'change') this.emit('change', ev); }

    // ---- configuration ----
    setInputNames(names) {
      if (names.length !== this.inputNames.length) { // input count changed: data is no longer valid
        this.inputNames = names.slice(); this.currentInputs = zeros(names.length); this.deleteAllExamples();
      } else this.inputNames = names.slice();
      this.emit('config');
    }
    setOutputNames(names) { names.forEach((n, i) => { if (this.outputs[i]) this.outputs[i].name = n; }); this.emit('config'); }
    setModelType(i, type, options) {
      const o = this.outputs[i]; if (!o || !MODEL_TYPES[type]) return;
      if (MODEL_TYPES[type].kind !== o.type) { o.type = MODEL_TYPES[type].kind; }
      o.modelType = type; o.modelOptions = options || {}; o.model = null; o.trainStats = null;
      this.trained = this.outputs.every((x) => x.model);
      this.emit('config');
    }
    setOutputType(i, type, extra = {}) {
      const o = this.outputs[i]; if (!o) return;
      o.type = type; Object.assign(o, extra);
      o.modelType = type === 'classification' ? 'knn' : 'nn'; o.model = null; o.value = type === 'classification' ? 0 : o.min;
      this.emit('config');
    }
    /** Restrict output i to a subset of inputs (Wekinator's "select inputs for output"). null => all. */
    selectInputsForOutput(i, indices) { this.inputSelection = this.inputSelection || this.outputs.map(() => null); this.inputSelection[i] = indices ? indices.slice() : null; this.emit('config'); }
    _inputsFor(i, x) { const sel = this.inputSelection && this.inputSelection[i]; return sel ? sel.map((j) => x[j]) : x; }
    setEnabled(i, enabled) { if (this.outputs[i]) { this.outputs[i].enabled = !!enabled; this.emit('config'); } }

    // ---- data in ----
    /** Feed the current feature vector (from the bus, or directly from a sketch in the same page). */
    setInputs(values) {
      const v = Array.from(values, Number);
      if (v.length !== this.inputNames.length) {
        // Adapt to whatever the input sketch sends (names are regenerated).
        this.setInputNames(Array.from({ length: v.length }, (_, i) => (this.inputNames[i] || 'input-' + (i + 1))));
      }
      this.currentInputs = v; this.lastInputTime = performance.now();
      this.emit('inputs', v);
      if (this.dtwMode) {
        if (this.dtwRecording) this.dtwRecording.seq.push(v.slice());
        if (this.gestureSeq) { this.gestureSeq.push(v.slice()); return; } // explicit segmentation: no continuous matching
        this.dtwBuffer.push(v.slice()); if (this.dtwBuffer.length > this.dtwMaxLen) this.dtwBuffer.shift();
        if (this.state === 'running' && this.dtwContinuous) this._dtwMatch();
        return;
      }
      if (this.state === 'recording' && this.recordOnInput) this.recordExample();
      else if (this.state === 'running') this.compute();
    }
    /** Set the target output values used while recording (Wekinator's output sliders / class boxes). */
    setOutputs(values) {
      values.forEach((v, i) => { const o = this.outputs[i]; if (!o) return; o.value = o.type === 'classification' ? clamp(Math.round(v), 0, o.classes - 1) : v; });
      if (this.state !== 'running') { this.currentOutputs = this.outputs.map((o) => o.value); this.bus.sendOutputs(this.currentOutputs); this.emit('outputs', this.currentOutputs); }
    }
    setOutput(i, v) { const vals = this.outputs.map((o) => o.value); vals[i] = v; this.setOutputs(vals); }
    randomizeOutputs() {
      this.setOutputs(this.outputs.map((o) => o.type === 'classification' ? Math.floor(Math.random() * o.classes) : o.min + Math.random() * (o.max - o.min)));
    }

    // ---- recording ----
    startRecording() { if (this.dtwMode) return; this.recordingRound++; this._setState('recording'); }
    stopRecording() { if (this.state === 'recording') this._setState('idle'); }
    toggleRecording() { this.state === 'recording' ? this.stopRecording() : this.startRecording(); }
    /** Add one example with the current inputs and current target outputs. */
    recordExample(inputs, outputs) {
      const x = (inputs || this.currentInputs).slice(), y = (outputs || this.outputs.map((o) => o.value)).slice();
      this.examples.push({ inputs: x, outputs: y, round: this.recordingRound });
      this.emit('examples', this.examples.length);
    }
    deleteLastRecording() {
      if (!this.examples.length) return;
      const r = this.examples[this.examples.length - 1].round;
      this.examples = this.examples.filter((e) => e.round !== r);
      this.emit('examples', this.examples.length);
    }
    deleteAllExamples() {
      this.stopRunning();
      this.examples = []; this.outputs.forEach((o) => { o.model = null; o.trainStats = null; }); this.trained = false;
      if (this.dtwMode) { this.dtw.clear(); this.gestures.forEach((g) => (g.count = 0)); }
      this.emit('examples', 0);
    }
    deleteExamplesForOutput(i, value) {
      this.examples = this.examples.filter((e) => !(value == null || e.outputs[i] === value)); this.emit('examples', this.examples.length);
    }

    // ---- training ----
    /** Train every enabled output's model. Synchronous (small data trains in milliseconds). */
    train(onProgress) {
      if (this.dtwMode) { this.trained = this.dtw.templates.length > 0; this.emit('trained', {}); return this.trained; }
      if (!this.examples.length) return false;
      const wasRunning = this.state === 'running';
      const stats = [];
      this.outputs.forEach((o, i) => {
        if (!o.enabled) return;
        const X = this.examples.map((e) => this._inputsFor(i, e.inputs));
        const y = this.examples.map((e) => o.type === 'classification' ? Math.round(e.outputs[i]) : e.outputs[i]);
        const def = MODEL_TYPES[o.modelType] || MODEL_TYPES[o.type === 'classification' ? 'knn' : 'nn'];
        const m = def.make(Object.assign({ classes: o.classes }, o.modelOptions));
        const t0 = performance.now();
        const s = m.train(X, y, onProgress ? (p, l) => onProgress(i, p, l) : null);
        o.model = m; o.trainStats = Object.assign({ ms: Math.round(performance.now() - t0), type: o.modelType }, s);
        if (o.type === 'classification' && o.model) { // training accuracy
          let ok = 0; X.forEach((x, k) => { if (m.predict(x) === y[k]) ok++; }); o.trainStats.accuracy = ok / X.length;
        } else if (o.model) { let se = 0; X.forEach((x, k) => (se += sq(m.predict(x) - y[k]))); o.trainStats.rmse = Math.sqrt(se / X.length); }
        stats.push(o.trainStats);
      });
      this.trained = this.outputs.some((o) => o.model);
      this.emit('trained', stats);
      if (wasRunning) this.compute();
      return true;
    }

    // ---- running ----
    startRunning() { if (!this.trained) return false; this._setState('running'); this.compute(); return true; }
    stopRunning() { if (this.state === 'running') this._setState('idle'); }
    toggleRunning() { this.state === 'running' ? this.stopRunning() : this.startRunning(); }
    /** Compute outputs for the current inputs and broadcast them. */
    compute(inputs) {
      const x = inputs || this.currentInputs;
      const out = this.outputs.map((o, i) => {
        if (!o.model || !o.enabled) return o.value;
        let v = o.model.predict(this._inputsFor(i, x));
        if (o.type === 'regression') { v = clamp(v, Math.min(o.min, o.max), Math.max(o.min, o.max)); if (this.smoothing > 0 && this.currentOutputs[i] != null) v = this.currentOutputs[i] + (v - this.currentOutputs[i]) * (1 - this.smoothing); }
        return v;
      });
      this.currentOutputs = out;
      this.bus.sendOutputs(out);
      this.emit('outputs', out);
      return out;
    }

    // ---- DTW project ----
    startDtwRecording(cls) { if (!this.dtwMode || cls == null) return; this.dtwRecording = { cls, seq: [] }; this._setState('recording'); }
    stopDtwRecording() {
      if (!this.dtwRecording) return;
      const r = this.dtwRecording; this.dtwRecording = null;
      if (this.dtw.addTemplate(r.cls, r.seq)) { this.gestures[r.cls] && this.gestures[r.cls].count++; this.examples.push({ dtw: true, cls: r.cls, length: r.seq.length, round: ++this.recordingRound }); this.trained = true; this.emit('examples', this.examples.length); }
      this._setState('idle');
    }
    deleteDtwGesture(cls) { this.dtw.clear(cls); if (this.gestures[cls]) this.gestures[cls].count = 0; this.examples = this.examples.filter((e) => e.cls !== cls); this.trained = this.dtw.templates.length > 0; this.emit('examples', this.examples.length); }
    setDtwThreshold(t) { this.dtw.threshold = t; this.emit('config'); }
    /** Swap the DTW engine ('builtin' | 'rapidlib') keeping recorded templates and threshold. */
    setDtwEngine(engine) {
      const want = engine === 'rapidlib' ? 'rapidlib' : 'builtin';
      if (want === this.dtwEngine) return;
      if (want === 'rapidlib' && !rapidLib()) throw new Error('RapidLib is not loaded');
      const old = this.dtw; const nu = want === 'rapidlib' ? new RapidDTW({ length: old.length, threshold: old.threshold }) : new DTW({ length: old.length, threshold: old.threshold });
      nu.templates = old.templates.map((t) => ({ cls: t.cls, seq: t.seq })); if (nu._dirty != null) nu._dirty = true;
      this.dtw = nu; this.dtwEngine = want; this.emit('config');
    }
    _dtwMatch() {
      if (this.dtwCooldown > 0) { this.dtwCooldown--; return; }
      if (this.dtwBuffer.length < 4) return;
      // Match the most recent window at a few lengths (gestures vary in duration).
      let best = null;
      for (const frac of [0.35, 0.6, 1.0]) {
        const n = Math.max(4, Math.floor(this.dtwBuffer.length * frac));
        const r = this.dtw.classify(this.dtwBuffer.slice(-n));
        if (r && (!best || r.distance < best.distance)) best = r;
      }
      this.dtwLastMatch = best;
      this.emit('dtwDistance', best);
      if (best && best.distance < this.dtw.threshold) {
        this.dtwCooldown = 15; this.dtwBuffer = [];
        this.currentOutputs = [best.cls];
        this.bus.send('/wek/outputs/dtw', [best.cls, best.distance]);
        this.bus.sendOutputs([best.cls]);
        this.emit('gesture', best);
      }
    }
    /**
     * Explicit segmentation, driven by the input sketch (e.g. mouse press / release):
     *   startGesture(cls)  with a class => record a template for that class
     *   startGesture()     without      => collect; endGesture() classifies if running
     */
    startGesture(cls) {
      if (!this.dtwMode) return;
      if (cls != null && cls >= 0) this.startDtwRecording(cls); else this.gestureSeq = [];
    }
    endGesture() {
      if (this.dtwRecording) return this.stopDtwRecording();
      const seq = this.gestureSeq; this.gestureSeq = null;
      if (seq && seq.length > 3 && this.state === 'running') return this.classifyGesture(seq);
      return null;
    }
    /** Classify a complete gesture sequence explicitly (e.g. on mouse release). */
    classifyGesture(seq) {
      const r = this.dtw.classify(seq); this.dtwLastMatch = r; this.emit('dtwDistance', r);
      if (r && r.distance < this.dtw.threshold) { this.currentOutputs = [r.cls]; this.bus.send('/wek/outputs/dtw', [r.cls, r.distance]); this.bus.sendOutputs([r.cls]); this.emit('gesture', r); return r; }
      return null;
    }

    // ---- control messages (Wekinator 2.x OSC API) ----
    handleControl(cmd, args) {
      switch (cmd) {
        case 'startRecording': return this.startRecording();
        case 'stopRecording': return this.stopRecording();
        case 'train': return this.train();
        case 'startRunning': return this.startRunning();
        case 'stopRunning': return this.stopRunning();
        case 'outputs': return this.setOutputs(args);
        case 'setInputNames': return this.setInputNames(args.map(String));
        case 'setOutputNames': return this.setOutputNames(args.map(String));
        case 'deleteAllExamples': return this.deleteAllExamples();
        case 'deleteLastRecording': return this.deleteLastRecording();
        case 'enableModelRunning': return args.forEach((i) => this.setEnabled(i, true));
        case 'disableModelRunning': return args.forEach((i) => this.setEnabled(i, false));
        case 'selectInputsForOutput': return this.selectInputsForOutput(args[0], args.slice(1));
        case 'startDtwRecording': return this.startDtwRecording(args[0]);
        case 'stopDtwRecording': return this.stopDtwRecording();
        case 'startGesture': return this.startGesture(args[0]);
        case 'endGesture': return this.endGesture();
        case 'setDtwThreshold': return this.setDtwThreshold(+args[0]);
        case 'randomize': return this.randomizeOutputs();
        case 'hello': return this.broadcastStatus();
        default: return undefined;
      }
    }
    broadcastStatus() { this.bus.send('/wekinator/status', [this.status()]); }
    status() {
      return { state: this.state, inputs: this.inputNames.length, inputNames: this.inputNames, outputs: this.outputs.map((o) => ({ name: o.name, type: o.type, min: o.min, max: o.max, classes: o.classes })), examples: this.examples.length, trained: this.trained, dtw: this.dtwMode, receivingInputs: performance.now() - this.lastInputTime < 1000 };
    }
    _setState(s) { if (this.state === s) return; this.state = s; this.emit('state', s); this.broadcastStatus(); }

    // ---- persistence (Wekinator saves projects; this is the JSON equivalent) ----
    toJSON() {
      return {
        format: 'wekinator-p5/1', dtw: this.dtwMode, inputNames: this.inputNames, smoothing: this.smoothing, inputSelection: this.inputSelection,
        outputs: this.outputs.map((o) => ({ name: o.name, type: o.type, min: o.min, max: o.max, classes: o.classes, modelType: o.modelType, modelOptions: o.modelOptions, enabled: o.enabled, value: o.value, model: o.model ? o.model.toJSON() : null })),
        examples: this.examples, gestures: this.gestures, dtwModel: this.dtwMode ? this.dtw.toJSON() : null,
      };
    }
    fromJSON(j) {
      if (typeof j === 'string') j = JSON.parse(j);
      this.stopRunning(); this.stopRecording();
      this.dtwMode = !!j.dtw; this.inputNames = j.inputNames; this.currentInputs = zeros(this.inputNames.length); this.smoothing = j.smoothing || 0; this.inputSelection = j.inputSelection || null;
      this.outputs = j.outputs.map((o) => Object.assign({}, o, { model: o.model && MODEL_FROM_JSON[o.model.type] ? MODEL_FROM_JSON[o.model.type].fromJSON(o.model) : null, trainStats: null }));
      this.examples = j.examples || []; this.recordingRound = this.examples.reduce((m, e) => Math.max(m, e.round || 0), 0);
      if (j.gestures) this.gestures = j.gestures; if (j.dtwModel) { this.dtw = (DTW_FROM_JSON[j.dtwModel.type] || DTW).fromJSON(j.dtwModel); this.dtwEngine = j.dtwModel.type === 'rldtw' ? 'rapidlib' : 'builtin'; }
      this.trained = this.dtwMode ? this.dtw.templates.length > 0 : this.outputs.some((o) => o.model);
      this.currentOutputs = this.outputs.map((o) => o.value);
      this.emit('config'); this.emit('examples', this.examples.length); this.emit('trained', []);
    }
    save(key = 'wekinator-project') { try { localStorage.setItem(key, JSON.stringify(this)); return true; } catch (e) { return false; } }
    load(key = 'wekinator-project') { try { const s = localStorage.getItem(key); if (!s) return false; this.fromJSON(s); return true; } catch (e) { return false; } }
    /** Detach from the bus (and close it if this hub created it). Call before replacing a hub. */
    dispose() { this.stopRunning(); this.stopRecording(); clearInterval(this._statusTimer); this._unsub.forEach((u) => u()); this.events = {}; if (this._ownsBus) this.bus.close(); }
  }

  // ------------------------------------------------------------------------------------------
  // GUI — a DOM panel modelled on Wekinator's main window.
  // ------------------------------------------------------------------------------------------
  const CSS = `
.wek{--bg:#1d1f24;--panel:#262931;--line:#3a3e49;--fg:#e8e9ee;--dim:#9a9fae;--acc:#5ec4ff;--rec:#ff5c6c;--run:#5bd98a;--warn:#ffc857;
 font:13px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:10px;
 width:380px;max-width:100%;box-sizing:border-box;user-select:none;box-shadow:0 8px 30px rgba(0,0,0,.35)}
.wek *{box-sizing:border-box}
.wek-title{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line);font-weight:600}
.wek-title .wek-dot{width:9px;height:9px;border-radius:50%;background:var(--dim)}
.wek-title .wek-dot.on{background:var(--run);box-shadow:0 0 8px var(--run)}
.wek-title .wek-state{margin-left:auto;font-weight:500;color:var(--dim);font-size:12px;text-transform:uppercase;letter-spacing:.06em}
.wek-title .wek-state.recording{color:var(--rec)} .wek-title .wek-state.running{color:var(--run)}
.wek-section{padding:10px 12px;border-bottom:1px solid var(--line)}
.wek-section h4{margin:0 0 8px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);font-weight:600;display:flex;justify-content:space-between}
.wek-row{display:flex;align-items:center;gap:8px;margin:4px 0}
.wek-row label{flex:0 0 92px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fg)}
.wek-meter{flex:1;height:8px;background:var(--panel);border-radius:4px;overflow:hidden;position:relative}
.wek-meter i{position:absolute;left:0;top:0;bottom:0;background:var(--acc);width:0;transition:width .05s linear}
.wek-val{flex:0 0 52px;text-align:right;font-variant-numeric:tabular-nums;color:var(--dim);font-size:12px}
.wek-row input[type=range]{flex:1;accent-color:var(--acc);margin:0;min-width:0}
.wek-row select{background:var(--panel);color:var(--fg);border:1px solid var(--line);border-radius:6px;padding:3px 6px;font-size:12px;max-width:150px}
.wek-row select.wek-model{flex:0 0 auto;max-width:120px}
.wek-classes{display:flex;gap:4px;flex:1;flex-wrap:wrap}
.wek-classes button{background:var(--panel);border:1px solid var(--line);color:var(--fg);border-radius:6px;padding:3px 8px;font-size:12px;cursor:pointer;min-width:26px}
.wek-classes button.sel{background:var(--acc);color:#10141a;border-color:var(--acc);font-weight:600}
.wek-buttons{display:flex;gap:8px;padding:12px}
.wek-btn{flex:1;padding:10px 6px;border-radius:8px;border:1px solid var(--line);background:var(--panel);color:var(--fg);font:inherit;font-weight:600;cursor:pointer;transition:background .15s,transform .05s}
.wek-btn:hover{filter:brightness(1.15)} .wek-btn:active{transform:scale(.98)} .wek-btn:disabled{opacity:.4;cursor:not-allowed}
.wek-btn.rec.on{background:var(--rec);border-color:var(--rec);color:#fff;animation:wekpulse 1s infinite}
.wek-btn.run.on{background:var(--run);border-color:var(--run);color:#10141a}
.wek-btn.train{background:#3b4558}
@keyframes wekpulse{0%,100%{box-shadow:0 0 0 0 rgba(255,92,108,.6)}50%{box-shadow:0 0 0 7px rgba(255,92,108,0)}}
.wek-small{display:flex;gap:6px;flex-wrap:wrap;padding:0 12px 12px}
.wek-small button{background:transparent;border:1px solid var(--line);color:var(--dim);border-radius:6px;padding:4px 8px;font-size:12px;cursor:pointer}
.wek-small button:hover{color:var(--fg);border-color:var(--dim)}
.wek-stat{font-size:12px;color:var(--dim);padding:0 12px 10px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
.wek-stat b{color:var(--fg);font-weight:600}
.wek-kbd{color:var(--dim);font-size:11px;padding:0 12px 10px}
.wek-kbd kbd{background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:0 5px;font-family:inherit}
.wek-ta{width:100%;height:80px;background:var(--panel);color:var(--fg);border:1px solid var(--line);border-radius:6px;font:11px/1.3 ui-monospace,Menlo,monospace;padding:6px;resize:vertical}
.wek-gest{display:flex;align-items:center;gap:8px;margin:6px 0}
.wek-gest .wek-gbtn{flex:1;padding:8px;border-radius:8px;border:1px solid var(--line);background:var(--panel);color:var(--fg);cursor:pointer;font:inherit}
.wek-gest .wek-gbtn.on{background:var(--rec);border-color:var(--rec);color:#fff}
.wek-gest .wek-gbtn.hit{background:var(--run);border-color:var(--run);color:#10141a}
.wek-gest .wek-count{flex:0 0 70px;color:var(--dim);font-size:12px;text-align:right}
.wek-gest .wek-x{background:transparent;border:0;color:var(--dim);cursor:pointer;font-size:14px}
.wek-warn{color:var(--warn);font-size:12px}
`;
  let cssInjected = false;
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  class WekinatorGUI {
    /**
     * @param {Wekinator} wek
     * @param {object} [opts]
     * @param {HTMLElement|string} [opts.parent=document.body]
     * @param {boolean} [opts.keys=true]      keyboard shortcuts: R record, T train, space run, D delete last, X randomize
     * @param {string}  [opts.title='Wekinator']
     */
    constructor(wek, opts = {}) {
      this.wek = wek; this.opts = Object.assign({ keys: true, title: 'Wekinator' }, opts);
      if (!cssInjected) { const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); cssInjected = true; }
      this.root = el('div', 'wek');
      const parent = typeof this.opts.parent === 'string' ? document.querySelector(this.opts.parent) : (this.opts.parent || document.body);
      parent.appendChild(this.root);
      this._build();
      wek.on('change', (ev) => { if (ev === 'inputs') this._updateInputs(); else if (ev === 'outputs') this._updateOutputs(); else if (ev === 'config') this._build(); else this._updateState(); });
      wek.on('dtwDistance', (r) => this._updateDtw(r));
      wek.on('gesture', (r) => this._flashGesture(r.cls));
      if (this.opts.keys) {
        this._onKey = (e) => {
          if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
          const k = e.key.toLowerCase();
          if (k === 'r' && !wek.dtwMode) wek.toggleRecording();
          else if (k === 't') wek.train();
          else if (k === ' ') { e.preventDefault(); wek.toggleRunning(); }
          else if (k === 'd') wek.deleteLastRecording();
          else if (k === 'x') wek.randomizeOutputs();
          else if (wek.dtwMode && /^[1-9]$/.test(k)) { const c = parseInt(k, 10) - 1; if (wek.gestures[c]) { if (wek.dtwRecording) wek.stopDtwRecording(); else wek.startDtwRecording(c); } }
        };
        window.addEventListener('keydown', this._onKey);
      }
      this._raf = () => { this._updateInputs(); this._updateState(); requestAnimationFrame(this._raf); };
      requestAnimationFrame(this._raf);
    }

    _build() {
      const w = this.wek, r = this.root; r.innerHTML = '';
      // title
      const title = el('div', 'wek-title'); this.dot = el('span', 'wek-dot'); title.appendChild(this.dot); title.appendChild(el('span', null, this.opts.title + (w.dtwMode ? ' · DTW' : '')));
      this.stateEl = el('span', 'wek-state', w.state); title.appendChild(this.stateEl); r.appendChild(title);
      // inputs
      const ins = el('div', 'wek-section'); const h = el('h4'); h.appendChild(el('span', null, `Inputs (${w.inputNames.length})`)); this.inHint = el('span', 'wek-warn', ''); h.appendChild(this.inHint); ins.appendChild(h);
      this.meters = w.inputNames.map((n) => { const row = el('div', 'wek-row'); row.appendChild(el('label', null, n)); const m = el('div', 'wek-meter'); const i = el('i'); m.appendChild(i); row.appendChild(m); const v = el('span', 'wek-val', '0.00'); row.appendChild(v); ins.appendChild(row); return { i, v }; });
      this.inMin = w.inputNames.map(() => Infinity); this.inMax = w.inputNames.map(() => -Infinity);
      r.appendChild(ins);
      if (w.dtwMode) this._buildDtw(); else this._buildOutputs();
      // buttons
      const btns = el('div', 'wek-buttons');
      if (!w.dtwMode) { this.recBtn = el('button', 'wek-btn rec', '● Record'); this.recBtn.onclick = () => w.toggleRecording(); btns.appendChild(this.recBtn); }
      this.trainBtn = el('button', 'wek-btn train', 'Train'); this.trainBtn.onclick = () => this._train(); btns.appendChild(this.trainBtn);
      this.runBtn = el('button', 'wek-btn run', '▶ Run'); this.runBtn.onclick = () => w.toggleRunning(); btns.appendChild(this.runBtn);
      r.appendChild(btns);
      const small = el('div', 'wek-small');
      const mk = (t, fn, titleTxt) => { const b = el('button', null, t); b.onclick = fn; if (titleTxt) b.title = titleTxt; small.appendChild(b); return b; };
      if (!w.dtwMode) { mk('Randomize', () => w.randomizeOutputs(), 'Random target outputs (X)'); mk('Delete last', () => w.deleteLastRecording(), 'Delete last recording round (D)'); }
      mk('Clear all', () => w.deleteAllExamples());
      mk('Save', () => { w.save(); this._toast('Saved to this browser'); }); mk('Load', () => { if (w.load()) this._toast('Loaded'); else this._toast('Nothing saved'); });
      mk('Export / Import…', () => this._toggleIO());
      r.appendChild(small);
      this.ioBox = el('div', 'wek-section'); this.ioBox.style.display = 'none';
      this.ta = el('textarea', 'wek-ta'); this.ta.placeholder = 'Project JSON. Copy to keep, paste to restore.'; this.ioBox.appendChild(this.ta);
      const iorow = el('div', 'wek-small'); iorow.style.padding = '8px 0 0';
      const cp = el('button', null, 'Copy'); cp.onclick = () => { this.ta.value = JSON.stringify(w); this.ta.select(); try { navigator.clipboard.writeText(this.ta.value).then(() => this._toast('Copied')); } catch (e) { this._toast('Select and copy manually'); } };
      const im = el('button', null, 'Import from text'); im.onclick = () => { try { w.fromJSON(this.ta.value); this._toast('Imported'); } catch (e) { this._toast('Invalid JSON'); } };
      iorow.appendChild(cp); iorow.appendChild(im); this.ioBox.appendChild(iorow); r.appendChild(this.ioBox);
      this.stat = el('div', 'wek-stat'); r.appendChild(this.stat);
      const kbd = el('div', 'wek-kbd'); kbd.innerHTML = w.dtwMode ? '<kbd>1</kbd>–<kbd>9</kbd> toggle gesture recording &nbsp; <kbd>space</kbd> run' : '<kbd>R</kbd> record &nbsp; <kbd>T</kbd> train &nbsp; <kbd>space</kbd> run &nbsp; <kbd>D</kbd> delete last &nbsp; <kbd>X</kbd> randomize'; r.appendChild(kbd);
      this._updateState(); this._updateOutputs();
    }

    _buildOutputs() {
      const w = this.wek; const sec = el('div', 'wek-section'); const h = el('h4'); h.appendChild(el('span', null, `Outputs (${w.outputs.length})`)); sec.appendChild(h);
      this.outRows = w.outputs.map((o, i) => {
        const row = el('div', 'wek-row'); const lab = el('label', null, o.name); lab.title = o.name; row.appendChild(lab);
        const ui = {};
        if (o.type === 'regression') {
          const s = el('input'); s.type = 'range'; s.min = Math.min(o.min, o.max); s.max = Math.max(o.min, o.max); s.step = (Math.abs(o.max - o.min) || 1) / 1000; s.value = o.value;
          s.oninput = () => { if (w.state !== 'running') w.setOutput(i, parseFloat(s.value)); }; row.appendChild(s); ui.slider = s;
          ui.val = el('span', 'wek-val', (+o.value).toFixed(2)); row.appendChild(ui.val);
        } else {
          const box = el('div', 'wek-classes'); ui.btns = [];
          for (let c = 0; c < o.classes; c++) { const b = el('button', c === o.value ? 'sel' : '', String(c + 1)); b.onclick = () => { if (w.state !== 'running') w.setOutput(i, c); }; box.appendChild(b); ui.btns.push(b); }
          row.appendChild(box);
        }
        const sel = el('select', 'wek-model'); sel.title = 'Learning algorithm for this output';
        for (const [id, def] of Object.entries(MODEL_TYPES)) if (def.kind === o.type && (!def.available || def.available() || id === o.modelType)) { const op = el('option', null, def.label); op.value = id; if (id === o.modelType) op.selected = true; sel.appendChild(op); }
        sel.onchange = () => w.setModelType(i, sel.value); row.appendChild(sel);
        sec.appendChild(row);
        return ui;
      });
      this.root.appendChild(sec);
    }

    _buildDtw() {
      const w = this.wek; const sec = el('div', 'wek-section'); const h = el('h4'); h.appendChild(el('span', null, `Gestures (${w.gestures.length})`)); sec.appendChild(h);
      this.gestRows = w.gestures.map((g, c) => {
        const row = el('div', 'wek-gest'); const b = el('button', 'wek-gbtn', `${c + 1} · ${g.name}`);
        b.onmousedown = b.ontouchstart = (e) => { e.preventDefault(); w.startDtwRecording(c); };
        b.onmouseup = b.onmouseleave = b.ontouchend = () => { if (w.dtwRecording && w.dtwRecording.cls === c) w.stopDtwRecording(); };
        b.title = 'Hold to record a gesture example'; row.appendChild(b);
        const cnt = el('span', 'wek-count', ''); row.appendChild(cnt); const x = el('button', 'wek-x', '✕'); x.title = 'Delete examples for this gesture'; x.onclick = () => w.deleteDtwGesture(c); row.appendChild(x);
        sec.appendChild(row); return { b, cnt };
      });
      const tr = el('div', 'wek-row'); tr.appendChild(el('label', null, 'Match threshold')); const s = el('input'); s.type = 'range'; s.min = 0.02; s.max = 3; s.step = 0.01; s.value = w.dtw.threshold; const v = el('span', 'wek-val', (+s.value).toFixed(2));
      s.oninput = () => { w.dtw.threshold = parseFloat(s.value); v.textContent = (+s.value).toFixed(2); }; tr.appendChild(s); tr.appendChild(v); sec.appendChild(tr);
      if (rapidLib()) { // engine choice only when RapidLib.js is loaded
        const er = el('div', 'wek-row'); er.appendChild(el('label', null, 'DTW engine')); const es = el('select', 'wek-model');
        [['builtin', 'Built-in DTW'], ['rapidlib', 'RapidLib DTW']].forEach(([id, lab]) => { const op = el('option', null, lab); op.value = id; if (id === w.dtwEngine) op.selected = true; es.appendChild(op); });
        es.onchange = () => w.setDtwEngine(es.value); er.appendChild(es); sec.appendChild(er);
      }
      const dr = el('div', 'wek-row'); dr.appendChild(el('label', null, 'Distance')); const m = el('div', 'wek-meter'); this.dtwBar = el('i'); m.appendChild(this.dtwBar); dr.appendChild(m); this.dtwVal = el('span', 'wek-val', '–'); dr.appendChild(this.dtwVal); sec.appendChild(dr);
      this.root.appendChild(sec);
    }

    _train() {
      const w = this.wek;
      if (!w.dtwMode && !w.examples.length) { this._toast('Record some examples first'); return; }
      this.trainBtn.textContent = 'Training…'; this.trainBtn.disabled = true;
      setTimeout(() => { w.train(); this.trainBtn.textContent = 'Train'; this.trainBtn.disabled = false; this._updateState(); }, 10);
    }
    _updateInputs() {
      const w = this.wek;
      w.currentInputs.forEach((v, j) => {
        const m = this.meters[j]; if (!m) return;
        this.inMin[j] = Math.min(this.inMin[j], v); this.inMax[j] = Math.max(this.inMax[j], v);
        const lo = Math.min(0, this.inMin[j]), hi = Math.max(1, this.inMax[j]);
        m.i.style.width = (100 * clamp((v - lo) / (hi - lo || 1), 0, 1)) + '%'; m.v.textContent = Math.abs(v) < 100 ? v.toFixed(2) : v.toFixed(0);
      });
      const live = performance.now() - w.lastInputTime < 1000;
      this.dot.className = 'wek-dot' + (live ? ' on' : ''); this.inHint.textContent = live ? '' : 'no input sketch';
    }
    _updateOutputs() {
      const w = this.wek; if (w.dtwMode || !this.outRows) return;
      w.outputs.forEach((o, i) => {
        const ui = this.outRows[i]; const v = w.state === 'running' ? w.currentOutputs[i] : o.value;
        if (ui.slider) { ui.slider.value = v; ui.val.textContent = (+v).toFixed(2); ui.slider.disabled = w.state === 'running'; }
        else ui.btns.forEach((b, c) => { b.className = c === Math.round(v) ? 'sel' : ''; });
      });
    }
    _updateState() {
      const w = this.wek; this.stateEl.textContent = w.state; this.stateEl.className = 'wek-state ' + w.state;
      if (this.recBtn) { this.recBtn.className = 'wek-btn rec' + (w.state === 'recording' ? ' on' : ''); this.recBtn.textContent = w.state === 'recording' ? '■ Stop recording' : '● Record'; }
      this.runBtn.className = 'wek-btn run' + (w.state === 'running' ? ' on' : ''); this.runBtn.textContent = w.state === 'running' ? '■ Stop' : '▶ Run'; this.runBtn.disabled = !w.trained;
      const parts = [`<span>examples <b>${w.examples.length}</b></span>`];
      if (!w.dtwMode) { const st = w.outputs.filter((o) => o.trainStats); if (st.length) parts.push(`<span>trained <b>${st.map((o) => o.trainStats.accuracy != null ? (100 * o.trainStats.accuracy).toFixed(0) + '%' : 'rmse ' + o.trainStats.rmse.toFixed(3)).join(' · ')}</b></span>`); else parts.push('<span>not trained</span>'); }
      if (this.toastMsg) parts.push(`<span style="color:var(--acc)">${this.toastMsg}</span>`);
      this.stat.innerHTML = parts.join('');
      if (w.dtwMode && this.gestRows) this.gestRows.forEach((g, c) => { g.cnt.textContent = w.gestures[c].count + ' ex.'; g.b.classList.toggle('on', !!(w.dtwRecording && w.dtwRecording.cls === c)); });
      this._updateOutputs();
    }
    _updateDtw(r) { if (!this.dtwBar) return; if (!r) { this.dtwVal.textContent = '–'; this.dtwBar.style.width = '0%'; return; } this.dtwVal.textContent = r.distance.toFixed(2); this.dtwBar.style.width = (100 * clamp(1 - r.distance / (this.wek.dtw.threshold * 2), 0, 1)) + '%'; this.dtwBar.style.background = r.distance < this.wek.dtw.threshold ? 'var(--run)' : 'var(--acc)'; }
    _flashGesture(c) { const g = this.gestRows && this.gestRows[c]; if (!g) return; g.b.classList.add('hit'); setTimeout(() => g.b.classList.remove('hit'), 300); }
    _toggleIO() { const show = this.ioBox.style.display === 'none'; this.ioBox.style.display = show ? '' : 'none'; if (show) this.ta.value = JSON.stringify(this.wek); }
    _toast(msg) { this.toastMsg = msg; this._updateState(); clearTimeout(this._tt); this._tt = setTimeout(() => { this.toastMsg = null; this._updateState(); }, 2000); }
    remove() { if (this._onKey) window.removeEventListener('keydown', this._onKey); this.root.remove(); this._raf = () => {}; }
  }

  Wekinator.GUI = WekinatorGUI;
  Wekinator.models = models;
  Wekinator.MODEL_TYPES = MODEL_TYPES;
  Wekinator.rapidLib = rapidLib;
  Wekinator.Bus = WekBus;
  return Wekinator;
});
