// Pikafish (WebAssembly) behind a small async API: analyse(fen, depth, multipv) -> lines, best first,
// side-to-move view: {move, pv, depth, cp, mate, wdl}. One engine, one search at a time; explanation
// searches (priority) jump ahead of the game analysis queue.

const INFO_RE = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+)( lowerbound| upperbound)?(?: wdl (\d+) (\d+) (\d+))?.*? pv (.+)$/;

export class Engine {
  // transport: {send(cmd), onLine(fn)} ; see browserTransport() / tools/node_engine.mjs
  constructor(transport) {
    this.t = transport;
    this.waiters = [];
    this.collect = null;
    this.queue = [];
    this.busy = false;
    this.multipv = 1;
    transport.onLine(line => this.line(line));
  }

  line(l) {
    if (this.collect) this.collect(l);
    this.waiters = this.waiters.filter(w => { if (l.startsWith(w.token)) { w.resolve(l); return false; } return true; });
  }

  wait(token) { return new Promise(resolve => this.waiters.push({ token, resolve })); }

  async init({ threads = 1, hash = 64, nnue = "/pikafish.nnue" } = {}) {
    this.t.send("uci");
    await this.wait("uciok");
    this.threads = threads;
    for (const [k, v] of [["EvalFile", nnue], ["Threads", threads], ["Hash", hash], ["MultiPV", 1], ["UCI_ShowWDL", "true"], ["ScoreType", "PawnValueNormalized"]])
      this.t.send(`setoption name ${k} value ${v}`);
    this.t.send("isready");
    await this.wait("readyok");
    // the net is loaded lazily: make sure it works now rather than on the first search
    await this.analyse("rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1", 1);
  }

  // run fn exclusively; priority jobs go to the front of the queue
  exclusive(fn, priority = false) {
    return new Promise((resolve, reject) => {
      const job = { fn, resolve, reject };
      priority ? this.queue.unshift(job) : this.queue.push(job);
      this.pump();
    });
  }

  async pump() {
    if (this.busy) return;
    const job = this.queue.shift();
    if (!job) return;
    this.busy = true;
    try { job.resolve(await job.fn()); } catch (e) { job.reject(e); }
    this.busy = false;
    this.pump();
  }

  newGame() {
    return this.exclusive(async () => { this.t.send("ucinewgame"); this.t.send("isready"); await this.wait("readyok"); });
  }

  // threads: explanations use 1 thread so the same position always gives the same text
  analyse(fen, depth, multipv = 1, { priority = false, threads = null } = {}) {
    return this.exclusive(() => this.search(fen, depth, multipv, threads), priority);
  }

  async search(fen, depth, multipv, threads) {
    if (threads && threads !== this.threads) {
      this.t.send(`setoption name Threads value ${threads}`);
      this.t.send("isready");
      await this.wait("readyok");
      this.threads = threads;
    }
    if (multipv !== this.multipv) { this.t.send(`setoption name MultiPV value ${multipv}`); this.multipv = multipv; }
    const lines = {};
    this.collect = l => {
      const m = INFO_RE.exec(l);
      if (!m || m[5]) return;  // skip fail-high / fail-low updates
      const v = +m[4], pv = m[9].trim().split(/\s+/);
      lines[+m[2]] = {
        move: pv[0], pv: pv.slice(0, 24), depth: +m[1],
        cp: m[3] === "cp" ? v : null, mate: m[3] === "mate" ? v : null,
        wdl: m[6] ? [+m[6], +m[7], +m[8]] : null,
      };
    };
    this.t.send(`position fen ${fen}`);
    this.t.send(`go depth ${depth}`);
    await this.wait("bestmove");
    this.collect = null;
    return Object.keys(lines).sort((a, b) => a - b).map(k => lines[k]);
  }
}

// Browser: the engine lives in a Web Worker (engine-worker.js) that loads the net and relays UCI lines.
const DEBUG = typeof location !== "undefined" && /[?&]debug\b/.test(location.search);
export function browserTransport(workerUrl, { onProgress } = {}) {
  const w = new Worker(workerUrl);
  let listener = () => {};
  const ready = new Promise((resolve, reject) => {
    w.onmessage = e => {
      const d = e.data;
      if (d.type === "line") { if (DEBUG) console.log("engine>", d.line); listener(d.line); }
      else if (d.type === "debug") { if (DEBUG) console.log("worker:", d.message); }
      else if (d.type === "progress") onProgress && onProgress(d.loaded, d.total);
      else if (d.type === "ready") resolve();
      else if (d.type === "error") reject(new Error(d.message));
    };
  });
  return { ready, send: cmd => { if (DEBUG) console.log("engine<", cmd); w.postMessage({ type: "cmd", cmd }); }, onLine: fn => { listener = fn; } };
}
