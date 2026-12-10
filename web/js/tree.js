// Main lines, no branching: the move played (and the engine's move, and in practice the master's move),
// each followed by the engine's best continuation, PLIES moves in all.
import { Board, uciToFt } from "./board.js";
import { vnLine } from "./analysis.js";

export const PLIES = 8;

const after = (fen, m) => { const b = new Board(fen), [f, t] = uciToFt(m); b.push(f, t); return b.fen(); };
// score from Red's side: + = Red better (cp in hundredths of a pawn, or mate in n)
const redScore = (fen, l) => {
  const s = new Board(fen).red ? 1 : -1;
  return l.mate != null ? { mate: s * l.mate } : { cp: s * l.cp };
};

export async function moveTree(engine, fen, played, depth, opt = {}, master = null, onUpdate = () => {}) {
  const lines = [];  // clickable lines: {fen, moves, vn}
  const top = async f => (new Board(f).legalMoves().length ? (await engine.analyse(f, depth, 1, opt))[0] || null : null);
  // first move, then the engine's PV; a short PV is extended from where it stops.
  // known = the root search when `first` is its best move (its PV already starts with `first`)
  async function line(first, known) {
    const moves = [first];
    let f = after(fen, first), score = null, l = known, pv = known ? known.pv.slice(1) : null;
    if (!l) { l = await top(f); if (l) { score = redScore(f, l); pv = l.pv; } }
    while (l && pv) {
      for (const m of pv) { if (moves.length >= PLIES) break; moves.push(m); f = after(f, m); }
      if (moves.length >= PLIES || !pv.length) break;
      l = await top(f);
      pv = l ? l.pv : null;
    }
    lines.push({ fen, moves, vn: vnLine(fen, moves, moves.length) });
    return { lid: lines.length - 1, score };
  }

  const root = await top(fen);
  const best = root ? root.move : null;
  const res = { tree: true, mainlines: true, fen, played, best, lines, pending: true };
  if (best === played) res.playedLine = { ...(await line(played, root)), score: redScore(fen, root) };
  else res.playedLine = await line(played, null);
  onUpdate(res);
  if (best && best !== played) { res.bestLine = { ...(await line(best, root)), score: redScore(fen, root) }; onUpdate(res); }
  if (master) {
    res.master = master;
    if (master !== played && master !== best) res.masterLine = await line(master, null);
  }
  res.pending = false;
  return res;
}
