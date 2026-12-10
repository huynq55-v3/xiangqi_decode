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
const topOf = async (engine, f, depth, opt) =>
  (new Board(f).legalMoves().length ? (await engine.analyse(f, depth, 1, opt))[0] || null : null);

export async function extendLine(engine, fen, seedMoves, depth, opt = {}, plies = PLIES) {
  const moves = [], b = new Board(fen);
  let pv = seedMoves || [];
  while (moves.length < plies) {
    let added = 0;
    for (const m of pv) {
      if (moves.length >= plies) break;
      const [fr, to] = uciToFt(m);
      if (!b.legal(fr, to)) break;
      b.push(fr, to);
      moves.push(m);
      added++;
    }
    if (moves.length >= plies || !added) break;
    const l = await topOf(engine, b.fen(), depth, opt);
    if (!l || !l.pv || !l.pv.length) break;
    pv = l.pv;
  }
  return moves;
}

export async function moveTree(engine, fen, played, depth, opt = {}, master = null, onUpdate = () => {}, plies = PLIES) {
  const lines = [];  // clickable lines: {fen, moves, vn}
  const top = f => topOf(engine, f, depth, opt);
  // first move, then the engine's PV; a short PV is extended from where it stops.
  // known = the root search when `first` is its best move (its PV already starts with `first`)
  async function line(first, known) {
    let score = null, seed;
    if (known) {
      seed = [first, ...known.pv.slice(1)];
    } else {
      const f1 = after(fen, first), l = await top(f1);
      if (!l) {
        const moves = [first];
        lines.push({ fen, moves, vn: vnLine(fen, moves, 1) });
        return { lid: lines.length - 1, score: null };
      }
      score = redScore(f1, l);
      seed = [first, ...l.pv];
    }
    const moves = await extendLine(engine, fen, seed, depth, opt, plies);
    lines.push({ fen, moves, vn: vnLine(fen, moves, moves.length) });
    return { lid: lines.length - 1, score };
  }

  const root = await top(fen);
  const best = root ? root.move : null;
  const res = { tree: true, mainlines: true, plies, fen, played, best, lines, pending: true };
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
