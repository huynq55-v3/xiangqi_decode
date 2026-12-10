// Web Worker hosting Pikafish (WebAssembly + pthreads). Downloads the net once (kept in the Cache API),
// writes it into the in-memory file system, starts the UCI loop and relays lines both ways.
const BASE = new URL("./engine/", self.location.href).href;
const NET_DIR = new URL("./engine/net/", self.location.href).href;
importScripts(BASE + "pikafish.js");
// Emscripten starts its pthreads from this same script: in that case pikafish.js has already set the
// thread up, and nothing below must run.
const IS_PTHREAD = self.name === "em-pthread";

// The net is split into parts (static hosts cap file sizes); the whole file is cached under its hash.
async function fetchNet() {
  const man = await (await fetch(NET_DIR + "manifest.json", { cache: "no-cache" })).json();
  const key = NET_DIR + "pikafish-" + man.sha256 + ".nnue";
  let cache = null;
  try { cache = await caches.open("xq-decode-net"); } catch (e) { /* no Cache API */ }
  const hit = cache && await cache.match(key);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const buf = new Uint8Array(man.size);
  let loaded = 0;
  for (const part of man.parts) {
    const r = await fetch(NET_DIR + part);
    if (!r.ok) throw new Error(`không tải được mạng NNUE (${r.status})`);
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf.set(value, loaded); loaded += value.length;
      postMessage({ type: "progress", loaded, total: man.size });
    }
  }
  if (loaded !== man.size) throw new Error("mạng NNUE tải về bị thiếu");
  if (cache) {
    try {
      for (const k of await cache.keys()) await cache.delete(k);  // drop older nets
      await cache.put(key, new Response(buf));
    } catch (e) { /* quota */ }
  }
  return buf;
}

let M = null, pending = [];
if (!IS_PTHREAD) onmessage = e => {
  if (e.data.type !== "cmd") return;
  if (M) M.ccall("uci_send", null, ["string"], [e.data.cmd]); else pending.push(e.data.cmd);
};

if (!IS_PTHREAD) (async () => {
  try {
    if (!self.crossOriginIsolated) throw new Error("trang chưa bật cross-origin isolation (cần cho đa luồng WebAssembly)");
    const dbg = message => postMessage({ type: "debug", message });
    const net = await fetchNet();
    dbg("net " + net.length);
    M = await Pikafish({
      locateFile: f => BASE + f,
      mainScriptUrlOrBlob: BASE + "pikafish.js",
      print: line => postMessage({ type: "line", line }),
      printErr: line => postMessage({ type: "line", line: "info string stderr " + line }),
    });
    dbg("module ready");
    M.FS.writeFile("/pikafish.nnue", net);
    M.callMain([]);
    dbg("main started");
    for (const c of pending) M.ccall("uci_send", null, ["string"], [c]);
    pending = [];
    postMessage({ type: "ready" });
  } catch (err) {
    postMessage({ type: "error", message: String(err && err.message || err) });
  }
})();
