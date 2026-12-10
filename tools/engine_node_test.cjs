// Run the wasm Pikafish under node: node tools/engine_node_test.cjs <nnue> [depth]
const fs = require("fs"), path = require("path");
const Pikafish = require(path.join(__dirname, "../engine/dist/pikafish.js"));
const nnue = process.argv[2], depth = process.argv[3] || 14;
const out = [];
let resolveLine = null;
Pikafish({
  print: s => { if (process.env.V) console.log(">", s); out.push(s); if (resolveLine) resolveLine(s); },
  printErr: s => console.error("ERR", s),
}).then(async M => {
  M.FS.writeFile("/pikafish.nnue", fs.readFileSync(nnue));
  M.callMain([]);
  const send = c => M.ccall("uci_send", null, ["string"], [c]);
  const until = tok => new Promise(r => { const f = () => { const i = out.findIndex(l => l.startsWith(tok)); if (i >= 0) { const l = out[i]; out.splice(0, i + 1); r(l); } else setTimeout(f, 20); }; f(); });
  send("uci"); await until("uciok");
  for (const c of ["setoption name EvalFile value /pikafish.nnue", "setoption name Threads value " + (process.argv[4] || 1), "setoption name Hash value 64", "setoption name UCI_ShowWDL value true", "isready"]) send(c);
  await until("readyok");
  console.log("ready");
  const t0 = Date.now();
  send("position fen " + (process.env.FEN || "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1"));
  send("go depth " + depth);
  const bm = await until("bestmove");
  const info = out.filter(l => l.startsWith("info depth")).pop();
  console.log(bm, "|", (Date.now() - t0) + " ms");
  process.exit(0);
});
