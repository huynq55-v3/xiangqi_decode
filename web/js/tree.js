// Move pyramid: a binary tree lying on its side. Column 1 = the first move (the one played, or the engine's),
// then at every node the engine's two best moves (MultiPV 2), down to 4 plies: 1, 2, 4, 8 moves per column.
import { Board, uciToFt } from "./board.js";
import { vnLine } from "./analysis.js";

export const PLIES = 4;

const after = (fen, m) => { const b = new Board(fen), [f, t] = uciToFt(m); b.push(f, t); return b.fen(); };
// score from Red's side: + = Red better (cp in hundredths of a pawn, or mate in n)
const redScore = (fen, l) => {
  const s = new Board(fen).red ? 1 : -1;
  return l.mate != null ? { mate: s * l.mate } : { cp: s * l.cp };
};

// Built level by level across all pyramids, so column 1-2 of every pyramid shows up first (onUpdate(res)
// after every engine call; res.pending until the end).
export async function moveTree(engine, fen, played, depth, opt = {}, master = null, onUpdate = () => {}) {
  const lines = [];  // clickable paths from the start position: {fen, moves, vn}
  const reg = moves => { lines.push({ fen, moves, vn: vnLine(fen, moves, moves.length) }); return lines.length - 1; };
  const top2 = async f => (new Board(f).legalMoves().length ? (await engine.analyse(f, depth, 2, opt)).slice(0, 2) : []);
  // node = {lid, score (position after its move, Red's side), children}; _f/_m are dropped at the end
  const mk = (f, path, move, score) => { const moves = [...path, move]; return { lid: reg(moves), score, children: [], _m: moves, _f: after(f, move) }; };

  const root = await top2(fen);
  const best = root.length ? root[0].move : null;
  const res = { tree: true, pyramid: true, fen, played, best, lines, pending: true };
  const scoreOf = m => { const i = root.findIndex(l => l.move === m); return i >= 0 ? redScore(fen, root[i]) : null; };
  res.playedTree = mk(fen, [], played, scoreOf(played));
  if (best && best !== played) res.bestTree = mk(fen, [], best, scoreOf(best));
  if (master) {
    res.master = master;
    if (master !== played && master !== best) res.masterTree = mk(fen, [], master, scoreOf(master));
  }
  onUpdate(res);
  let frontier = [res.playedTree, res.bestTree, res.masterTree].filter(Boolean);
  for (let level = 1; level < PLIES; level++) {
    const next = [];
    for (const n of frontier) {
      for (const l of await top2(n._f)) { const c = mk(n._f, n._m, l.move, redScore(n._f, l)); n.children.push(c); next.push(c); }
      if (!n.score && n.children.length) n.score = n.children[0].score;
      onUpdate(res);
    }
    frontier = next;
  }
  const strip = n => { if (!n) return; delete n._m; delete n._f; n.children.forEach(strip); };
  [res.playedTree, res.bestTree, res.masterTree].forEach(strip);
  res.pending = false;
  return res;
}
