// Replay recorded engine answers through the JS explainer; texts must equal the Python ones.
import fs from "fs";
import { Explainer } from "../web/js/explain.js";
const data = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const engine = {
  async analyse(fen, depth, multipv) {
    const k = `${fen}|${depth}|${multipv ?? "None"}`;
    if (!(k in data.calls)) throw new Error("missing engine call " + k);
    return data.calls[k];
  },
};
let ok = 0;
for (const c of data.cases) {
  const res = await new Explainer(engine, 16).explain(c.fen, c.move, c.best, c.cls, c.ref);
  const same = JSON.stringify(res.text) === JSON.stringify(c.text) && JSON.stringify(res.lines) === JSON.stringify(c.lines);
  if (same) ok++;
  else {
    console.log("DIFF", c.id);
    c.text.forEach((t, i) => { if (t !== res.text[i]) console.log("  py:", t, "\n  js:", res.text[i]); });
    if (res.text.length !== c.text.length) console.log("  paragraphs", c.text.length, res.text.length);
    if (JSON.stringify(res.lines) !== JSON.stringify(c.lines)) console.log("  lines differ");
  }
}
console.log(`${ok}/${data.cases.length} identical`);
