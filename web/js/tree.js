// Move tree: instead of prose, the played line and the engine's line (4 plies each), and at every node of
// those lines the engine's two best moves there, each with a 4-ply continuation.
import { Board, uciToFt } from "./board.js";
import { vnLine } from "./analysis.js";

export const PLIES = 4;

const after = (fen, m) => { const b = new Board(fen), [f, t] = uciToFt(m); b.push(f, t); return b.fen(); };
// score from Red's side: + = Red better (cp in hundredths of a pawn, or mate in n)
const redScore = (fen, l) => {
  const s = new Board(fen).red ? 1 : -1;
  return l.mate != null ? { mate: s * l.mate } : { cp: s * l.cp };
};

export async function moveTree(engine, fen, played, depth, opt = {}) {
  const lines = [];  // clickable lines: {fen, moves, vn}
  const reg = (f, moves) => {
    const vn = vnLine(f, moves, moves.length);
    lines.push({ fen: f, moves: moves.slice(0, vn.length), vn });
    return lines.length - 1;
  };
  const top2 = async f => (new Board(f).legalMoves().length ? (await engine.analyse(f, depth, 2, opt)).slice(0, 2) : []);
  const root = await top2(fen);
  // one main line: its first move, then the engine's best at each node. Nodes are the positions before moves
  // 2..4 (and the start, for the engine's line); the ① variation of a node is the main line itself from there,
  // so the tree never shows two different "best" continuations for one position.
  async function line(first, withRoot) {
    const raw = withRoot ? [{ fen, alts: root, at: 0 }] : [];
    const moves = [first];
    let f = after(fen, first), score = null;
    for (let k = 1; k < PLIES; k++) {
      const alts = await top2(f);
      if (k === 1) score = alts.length ? redScore(f, alts[0]) : null;
      if (!alts.length) break;
      raw.push({ fen: f, alts, at: k });
      moves.push(alts[0].move);
      f = after(f, alts[0].move);
    }
    const last = raw[raw.length - 1];
    const full = last && last.at === moves.length - 1 ? [...moves, ...last.alts[0].pv.slice(1)] : moves;
    const nodes = raw.map(n => ({
      afterIdx: n.at - 1,
      alts: n.alts.map((l, i) => ({ lid: reg(n.fen, i === 0 ? full.slice(n.at, n.at + PLIES) : l.pv.slice(0, PLIES)), score: redScore(n.fen, l) })),
    }));
    return { lid: reg(fen, moves), nodes, score };
  }

  const best = root.length ? root[0].move : null;
  const res = { tree: true, fen, played, best, lines };
  res.playedLine = await line(played, false);
  if (best && best !== played) res.bestLine = await line(best, true);
  return res;
}
