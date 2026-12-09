// Web Worker: runs the ONNX decoder (onnxruntime-web, WebAssembly backend) off the main thread.
// Messages in:  {type:'init', ortUrl, wasmDir} · {type:'load', url, meta} · {type:'decode', id, z:Float32Array, T}
// Messages out: {type:'ready'} · {type:'loaded', meta, inputName, outputName} · {type:'audio', id, samples, ms} · {type:'error', message}
let session = null, inputName = 'latent', outputName = 'audio', meta = null;
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      importScripts(m.ortUrl);
      ort.env.wasm.wasmPaths = m.wasmDir; ort.env.wasm.numThreads = 1; // threads need cross-origin isolation, which the p5 editor and most hosts don't set
      ort.env.logLevel = 'error';
      postMessage({ type: 'ready', version: ort.env.versions ? ort.env.versions.web : '' });
    } else if (m.type === 'load') {
      if (session) { try { await session.release(); } catch (_) {} session = null; }
      const buf = m.bytes || await (await fetch(m.url)).arrayBuffer();
      session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      inputName = session.inputNames[0]; outputName = session.outputNames[0];
      meta = Object.assign({ latent_size: 8, ratio: 512, sr: 44100, channels: 1, range: 1 }, m.meta || {});
      // warm up with one frame so the first real decode is not the slow one
      const t0 = performance.now();
      await session.run({ [inputName]: new ort.Tensor('float32', new Float32Array(meta.latent_size), [1, meta.latent_size, 1]) });
      postMessage({ type: 'loaded', meta, inputName, outputName, warmMs: Math.round(performance.now() - t0) });
    } else if (m.type === 'decode') {
      if (!session) return;
      const t0 = performance.now();
      const out = await session.run({ [inputName]: new ort.Tensor('float32', m.z, [1, meta.latent_size, m.T]) });
      const y = out[outputName]; const data = y.data; // [1, C, N] -> channel 0
      const C = y.dims[1] || 1, N = y.dims[2] || data.length;
      const mono = C === 1 ? new Float32Array(data) : new Float32Array(data.subarray(0, N));
      postMessage({ type: 'audio', id: m.id, samples: mono, ms: performance.now() - t0, T: m.T }, [mono.buffer]);
    }
  } catch (err) { postMessage({ type: 'error', message: String(err && err.message || err) }); }
};
