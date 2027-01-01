const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const DEFAULT_LANG = 'en';
const DEFAULT_BEAM = 1; // Greedy full-context re-decode for lowest latency (tinyASR web demo default)
const DEFAULT_CONTEXT_SCORE = 1.3;
const MAX_CONTEXT_CHARS = 16000;
const HELPER_STACK_SIZE = 2 * 1024 * 1024;
const HELPER_SPIN_ITERS = 100000;

// Helper thread: shares WebAssembly.Memory with the coordinator and executes parallel slices.
if (!isMainThread && workerData && workerData.role === 'helper') {
  const { mod, memory, ctl, top, tls } = workerData;
  const ex = new WebAssembly.Instance(mod, {
    env: {
      memory,
      now: () => performance.now() / 1000,
      parallel_for: () => {
        throw new Error('Nested parallel_for is not supported');
      },
    },
  }).exports;

  ex.__stack_pointer.value = top;
  ex.__wasm_init_tls(tls);
  parentPort.postMessage('up');

  const runTask = ex.tinyasr_web_task;
  let lastStep = 0;

  while (true) {
    for (let k = 0; Atomics.load(ctl, 0) === lastStep; k++) {
      if (k > HELPER_SPIN_ITERS) {
        Atomics.wait(ctl, 0, lastStep);
      }
    }
    const step = Atomics.load(ctl, 0);
    if (step < 0) break;
    lastStep = step;

    const n = Atomics.load(ctl, 1);
    const task = Atomics.load(ctl, 4);
    const ctx = Atomics.load(ctl, 5);
    while (true) {
      const i = Atomics.add(ctl, 2, 1);
      if (i >= n) break;
      runTask(task, ctx, i);
    }
    Atomics.add(ctl, 3, 1);
    Atomics.notify(ctl, 3);
  }

  process.exit(0);
}

// Engine coordinator thread: owns the tinyASR WASM module, model, Silero VAD, and streaming session.
if (!isMainThread && workerData && workerData.role === 'engine') {
  const { wasmDir, modelPath, vadPath } = workerData;
  const td = new TextDecoder();
  const te = new TextEncoder();

  let ex = null;
  let memory = null;
  let ctl = null;
  let helpers = [];
  let modelPtr = 0;
  let sessionPtr = 0;
  let lang = DEFAULT_LANG;
  let currentContext = '';
  let sessionId = 0;
  let threaded = false;

  // Coalesce audio chunks that arrive while a decode pass is running so we never drift behind.
  let pendingChunks = [];
  let pendingSamples = 0;
  let processing = false;

  const mem = () => new Uint8Array(memory.buffer);

  const readCStr = (ptr) => {
    if (!ptr) return '';
    const buf = mem();
    let end = ptr;
    while (buf[end] !== 0) end++;
    return td.decode(buf.subarray(ptr, end));
  };

  const putBytes = (u8) => {
    const ptr = ex.tinyasr_alloc(u8.length);
    mem().set(u8, ptr);
    return [ptr, u8.length];
  };

  const putStr = (str) => putBytes(te.encode(`${str}\0`));

  const freeBuf = ([ptr, len]) => {
    if (ptr) ex.tinyasr_dealloc(ptr, len);
  };

  function pickWasmBinary() {
    const canThread = typeof SharedArrayBuffer === 'function' && os.cpus().length >= 2;
    const candidates = canThread
      ? [
          { file: 'tinyasr-mt-relaxed.wasm', mt: true },
          { file: 'tinyasr-mt.wasm', mt: true },
          { file: 'tinyasr-relaxed.wasm', mt: false },
          { file: 'tinyasr.wasm', mt: false },
        ]
      : [
          { file: 'tinyasr-relaxed.wasm', mt: false },
          { file: 'tinyasr.wasm', mt: false },
        ];

    for (const c of candidates) {
      const fullPath = path.join(wasmDir, c.file);
      if (!fs.existsSync(fullPath)) continue;
      const bytes = fs.readFileSync(fullPath);
      if (WebAssembly.validate(bytes)) {
        return { ...c, bytes };
      }
    }
    throw new Error(`No compatible tinyASR WebAssembly binary found in ${wasmDir}`);
  }

  async function initRuntime() {
    const t0 = performance.now();
    const chosen = pickWasmBinary();
    const mod = new WebAssembly.Module(chosen.bytes);
    threaded = chosen.mt;

    if (threaded) {
      const cpuCount = os.cpus().length;
      const totalThreads = Math.min(4, Math.max(2, Math.floor(cpuCount / 2)));
      const numHelpers = totalThreads - 1;

      memory = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true });
      ctl = new Int32Array(new SharedArrayBuffer(64));

      let runTask = null;
      const parallelFor = (n, task, ctx) => {
        if (n <= 1 || numHelpers === 0) {
          for (let i = 0; i < n; i++) runTask(task, ctx, i);
          return;
        }
        Atomics.store(ctl, 1, n);
        Atomics.store(ctl, 2, 0);
        Atomics.store(ctl, 3, 0);
        Atomics.store(ctl, 4, task);
        Atomics.store(ctl, 5, ctx);
        Atomics.store(ctl, 0, Atomics.load(ctl, 0) + 1);
        Atomics.notify(ctl, 0, numHelpers);

        while (true) {
          const i = Atomics.add(ctl, 2, 1);
          if (i >= n) break;
          runTask(task, ctx, i);
        }

        while (true) {
          const done = Atomics.load(ctl, 3);
          if (done >= numHelpers) break;
          Atomics.wait(ctl, 3, done);
        }
      };

      const inst = new WebAssembly.Instance(mod, {
        env: {
          memory,
          now: () => performance.now() / 1000,
          parallel_for: parallelFor,
        },
      });
      ex = inst.exports;
      runTask = ex.tinyasr_web_task;

      const tlsSize = Number(ex.__tls_size.value);
      const tlsAlign = Math.max(16, Number(ex.__tls_align.value));
      const upPromises = [];

      for (let i = 0; i < numHelpers; i++) {
        const stackBase = ex.tinyasr_alloc(HELPER_STACK_SIZE);
        const top = (stackBase + HELPER_STACK_SIZE) & ~15;
        const tlsRaw = ex.tinyasr_alloc(tlsSize + tlsAlign);
        const tls = (tlsRaw + tlsAlign - 1) & ~(tlsAlign - 1);
        const worker = new Worker(__filename, {
          workerData: { role: 'helper', mod, memory, ctl, top, tls },
        });
        upPromises.push(
          new Promise((resolve, reject) => {
            worker.once('message', resolve);
            worker.once('error', reject);
          })
        );
        helpers.push(worker);
      }
      await Promise.all(upPromises);
    } else {
      const inst = new WebAssembly.Instance(mod, {
        env: { now: () => performance.now() / 1000 },
      });
      ex = inst.exports;
      memory = ex.memory;
    }

    const modelBytes = fs.readFileSync(modelPath);
    const vadBytes = fs.readFileSync(vadPath);
    const mBuf = putBytes(modelBytes);
    const vBuf = putBytes(vadBytes);
    const errPtr = ex.tinyasr_alloc(512);
    mem()[errPtr] = 0;

    modelPtr = ex.tinyasr_load(mBuf[0], mBuf[1], vBuf[0], vBuf[1], errPtr, 512);
    const loadErr = readCStr(errPtr);
    freeBuf(mBuf);
    freeBuf(vBuf);
    ex.tinyasr_dealloc(errPtr, 512);

    if (!modelPtr) {
      throw new Error(loadErr || 'Failed to load tinyASR model');
    }

    const threadsUsed = threaded ? helpers.length + 1 : 1;
    if (threaded) {
      ex.tinyasr_set_parallel_for(modelPtr, ex.tinyasr_web_parallel_for(), 0, threadsUsed);
    }

    createSession(currentContext);

    parentPort.postMessage({
      type: 'ready',
      threads: threadsUsed,
      wasm: chosen.file,
      version: ex.tinyasr_version(),
      loadMs: Math.round(performance.now() - t0),
    });
  }

  function freeSession() {
    if (sessionPtr && ex) {
      ex.tinyasr_session_free(sessionPtr);
      sessionPtr = 0;
    }
  }

  function applyContext(contextText) {
    if (!sessionPtr || !ex) return;
    const trimmed = typeof contextText === 'string' ? contextText.trim().slice(0, MAX_CONTEXT_CHARS) : '';
    const empty = putStr('');
    if (!trimmed) {
      ex.tinyasr_session_set_context(sessionPtr, empty[0], empty[0], empty[0], DEFAULT_CONTEXT_SCORE);
      freeBuf(empty);
      return;
    }
    const desc = putStr(trimmed);
    ex.tinyasr_session_set_context(sessionPtr, empty[0], desc[0], empty[0], DEFAULT_CONTEXT_SCORE);
    freeBuf(desc);
    freeBuf(empty);
  }

  function createSession(contextText = currentContext) {
    freeSession();
    pendingChunks = [];
    pendingSamples = 0;
    currentContext = typeof contextText === 'string' ? contextText : '';
    sessionId += 1;

    const langBuf = putStr(lang);
    const errPtr = ex.tinyasr_alloc(512);
    mem()[errPtr] = 0;
    sessionPtr = ex.tinyasr_session_new(modelPtr, langBuf[0], ex.tinyasr_clock(), DEFAULT_BEAM, 0, errPtr, 512);
    const err = readCStr(errPtr);
    freeBuf(langBuf);
    ex.tinyasr_dealloc(errPtr, 512);

    if (!sessionPtr) {
      throw new Error(err || `Failed to start tinyASR session for "${lang}"`);
    }

    applyContext(currentContext);
  }

  function emitTinyAsrEvents(rawJson, latencyMs, sid) {
    if (!rawJson || rawJson === '[]') return;
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return;
    }
    if (!Array.isArray(parsed) || parsed.length === 0) return;
    parentPort.postMessage({
      type: 'events',
      sessionId: sid,
      events: parsed,
      latencyMs,
    });
  }

  function drainPendingAudio() {
    if (processing || !sessionPtr || pendingSamples === 0) return;
    processing = true;

    try {
      while (pendingSamples > 0 && sessionPtr) {
        let samples;
        if (pendingChunks.length === 1) {
          samples = pendingChunks[0];
        } else {
          samples = new Float32Array(pendingSamples);
          let off = 0;
          for (const ch of pendingChunks) {
            samples.set(ch, off);
            off += ch.length;
          }
        }
        pendingChunks = [];
        pendingSamples = 0;

        const sid = sessionId;
        const byteLen = samples.length * 4;
        const pcmPtr = ex.tinyasr_alloc(byteLen);
        new Float32Array(memory.buffer, pcmPtr, samples.length).set(samples);

        const t0 = performance.now();
        const outPtr = ex.tinyasr_session_push(sessionPtr, pcmPtr, samples.length);
        const latencyMs = Math.round(performance.now() - t0);
        const json = readCStr(outPtr);
        ex.tinyasr_dealloc(pcmPtr, byteLen);

        emitTinyAsrEvents(json, latencyMs, sid);
      }
    } finally {
      processing = false;
    }
  }

  async function shutdown() {
    pendingChunks = [];
    pendingSamples = 0;
    freeSession();

    if (threaded && ctl && helpers.length > 0) {
      Atomics.store(ctl, 0, -1);
      Atomics.notify(ctl, 0, helpers.length);
      await Promise.all(
        helpers.map(
          (w) =>
            new Promise((resolve) => {
              const timer = setTimeout(() => {
                w.terminate().catch(() => {});
                resolve();
              }, 1000);
              w.once('exit', () => {
                clearTimeout(timer);
                resolve();
              });
            })
        )
      );
      helpers = [];
    }

    if (modelPtr && ex) {
      ex.tinyasr_free(modelPtr);
      modelPtr = 0;
    }

    parentPort.postMessage({ type: 'stopped' });
    process.exit(0);
  }

  parentPort.on('message', (msg) => {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'audio' && msg.samples) {
      const chunk = msg.samples instanceof Float32Array ? msg.samples : new Float32Array(msg.samples);
      if (chunk.length === 0 || !sessionPtr) return;
      pendingChunks.push(chunk);
      pendingSamples += chunk.length;
      drainPendingAudio();
      return;
    }

    if (msg.type === 'reset') {
      try {
        createSession(typeof msg.context === 'string' ? msg.context : currentContext);
        parentPort.postMessage({ type: 'reset-done', sessionId });
      } catch (err) {
        parentPort.postMessage({ type: 'error', error: err?.message || 'Failed to reset tinyASR session' });
      }
      return;
    }

    if (msg.type === 'context') {
      currentContext = typeof msg.context === 'string' ? msg.context : '';
      applyContext(currentContext);
      return;
    }

    if (msg.type === 'finish') {
      if (!sessionPtr) return;
      const sid = sessionId;
      const t0 = performance.now();
      const outPtr = ex.tinyasr_session_finish(sessionPtr);
      const latencyMs = Math.round(performance.now() - t0);
      emitTinyAsrEvents(readCStr(outPtr), latencyMs, sid);
      return;
    }

    if (msg.type === 'stop') {
      shutdown().catch(() => process.exit(0));
    }
  });

  initRuntime().catch((err) => {
    parentPort.postMessage({ type: 'error', error: err?.message || 'Failed to initialize tinyASR' });
  });
}
