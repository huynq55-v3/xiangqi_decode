// Node transport for the wasm engine (tests): createNodeEngine(nnuePath) -> Engine
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { Engine } from "../web/js/engine.js";
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

export async function createNodeEngine(nnue = path.join(here, "../vendor/net/pikafish.nnue"), opts = {}) {
  const Pikafish = require(path.join(here, "../engine/dist/pikafish.js"));
  let listener = () => {};
  const M = await Pikafish({ print: l => listener(l), printErr: () => {} });
  M.FS.writeFile("/pikafish.nnue", fs.readFileSync(nnue));
  M.callMain([]);
  const e = new Engine({ send: c => M.ccall("uci_send", null, ["string"], [c]), onLine: fn => { listener = fn; } });
  await e.init({ threads: opts.threads || 1, hash: opts.hash || 64 });
  return e;
}
