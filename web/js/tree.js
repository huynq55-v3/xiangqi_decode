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

export async function moveTree(engine, fen, played, depth, opt = {}, master = null) {
  const lines = [];  // clickable paths from the start position: {fen, moves, vn}
  const reg = moves => { lines.push({ fen, moves, vn: vnLine(fen, moves, moves.length) }); return lines.length - 1; };
  const top2 = async f => (new Board(f).legalMoves().length ? (await engine.analyse(f, depth, 2, opt)).slice(0, 2) : []);

  // node = {lid, score (position after its move, Red's side), children}
  async function grow(f, path, move, score, level) {
    const moves = [...path, move], node = { lid: reg(moves), score, children: [] };
    if (level < PLIES) {
      const f2 = after(f, move);
      for (const l of await top2(f2)) node.children.push(await grow(f2, moves, l.move, redScore(f2, l), level + 1));
      if (!node.score && node.children.length) node.score = node.children[0].score;
    }
    return node;
  }

  const root = await top2(fen);
  const best = root.length ? root[0].move : null;
  const res = { tree: true, pyramid: true, fen, played, best, lines };
  res.playedTree = await grow(fen, [], played, played === best ? redScore(fen, root[0]) : null, 1);
  if (best && best !== played) res.bestTree = await grow(fen, [], best, redScore(fen, root[0]), 1);
  // practice: the move the master actually played in the game
  if (master) {
    res.master = master;
    if (master !== played && master !== best)
      res.masterTree = await grow(fen, [], master, root[1] && root[1].move === master ? redScore(fen, root[1]) : null, 1);
  }
  return res;
}
