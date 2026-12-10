import { createNodeEngine } from "./node_engine.mjs";
const e = await createNodeEngine();
const t0 = Date.now();
console.log(JSON.stringify(await e.analyse("2bakar2/9/4b3C/2p1p4/1n4c1p/2P1P4/6cRP/1CN1B4/4A4/2BAK4 w - - 0 1", 16, 2)), Date.now() - t0, "ms");
process.exit(0);
