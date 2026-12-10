// Rules + classification parity against the Python analyzer (perft, notation, classify on cached analyses).
import fs from "fs";
import { execFileSync } from "child_process";
import { Board, perft, START_FEN } from "../web/js/board.js";
import { classify, vnLine } from "../web/js/analysis.js";
const py = code => JSON.parse(execFileSync("python3", ["-c", "import sys,json; sys.path.insert(0,'/home/serenity/wisdom/analyzer')\n" + code]).toString());
const fens = [START_FEN, "2bakar2/9/4b3C/2p1p4/1n4c1p/2P1P4/6cRP/1CN1B4/4A4/2BAK4 w - - 0 1", "r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/9/P1P1P1P1P/1CN3NC1/9/R1BAKAB1R b - - 0 1"];
let bad = 0;
const pyPerft = py(`from xqboard import Board, perft\nprint(json.dumps([perft(Board(f), 3) for f in ${JSON.stringify(fens)}]))`);
fens.forEach((f, i) => { const n = perft(new Board(f), 3); if (n !== pyPerft[i]) { bad++; console.log("perft", f, n, pyPerft[i]); } });
console.log("perft(3):", fens.map(f => perft(new Board(f), 3)).join(" "));
for (const key of ["4", "5", "252", "134277", "95"]) {
  const file = `/home/serenity/wisdom/analyzer/cache/analysis_${key}_d16.json`;
  const game = JSON.parse(execFileSync("curl", ["-s", `localhost:8765/api/game/${key}`]).toString());
  const pos = JSON.parse(fs.readFileSync(file, "utf8"));
  const pyc = py(`from analysis import classify\ng=json.load(open('/dev/stdin'))\np=json.load(open('${file}'))\nprint(json.dumps(classify(g,p)))`.replace("open('/dev/stdin')", `open('${process.env.TMPG}')`), fs.writeFileSync(process.env.TMPG, JSON.stringify(game)));
  const [jm, js] = classify(game, pos);
  const diff = jm.filter((m, i) => JSON.stringify(m && [m.cls, m.best, m.best_vn]) !== JSON.stringify(pyc[0][i] && [pyc[0][i].cls, pyc[0][i].best, pyc[0][i].best_vn]));
  const vnOk = game.fens.slice(0, -1).every((f, i) => vnLine(f, [game.moves[i]], 1)[0] === game.vn[i]);
  if (diff.length || !vnOk || JSON.stringify(js) !== JSON.stringify(pyc[1])) { bad++; console.log(key, "diff", diff.length, "vn", vnOk, JSON.stringify(js), JSON.stringify(pyc[1])); }
  else console.log(key, "ok", game.moves.length, "moves");
}
process.exit(bad ? 1 : 0);
