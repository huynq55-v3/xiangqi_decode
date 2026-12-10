// Game model, Vietnamese move notation, move classification and accuracy (chess.com-style).
// Port of wisdom/analyzer/analysis.py.
import { Board, START_FEN, sqName, uciToFt, isRed } from "./board.js";

// like python round(x, n): rounds the exact binary value (toFixed does the same)
export const round = (x, n) => Number(x.toFixed(n));

// ---------------------------------------------------------------- notation
const VN_LETTER = { K: "Tg", A: "S", B: "T", N: "M", R: "X", C: "P", P: "B" };
const LINEAR = "KRCP";  // moves along files/ranks: the number after . or / is a step count

// Vietnamese notation, e.g. P2-5, M8.7, X1/1, Xt.3 (t/g/s = front/middle/rear of several on one file).
export function vnNotation(board, f, t) {
  const p = board.sq[f];
  if (p === null) return "?";
  const red = isRed(p), k = p.toUpperCase();
  const fr = Math.floor(f / 9), fc = f % 9, tr = Math.floor(t / 9), tc = t % 9;
  const fileNo = c => (red ? 9 - c : c + 1);
  const forward = red ? tr < fr : tr > fr;
  const same = [];
  for (let r = 0; r < 10; r++) if (board.sq[r * 9 + fc] === p) same.push(r);
  if (!red) same.reverse();  // index 0 = most advanced piece
  let name;
  if (same.length >= 2 && !"KAB".includes(k)) {
    const pos = same.indexOf(fr);
    name = VN_LETTER[k] + (pos === 0 ? "t" : pos === same.length - 1 ? "s" : "g");
  } else name = VN_LETTER[k] + fileNo(fc);
  if (fr === tr) return `${name}-${fileNo(tc)}`;
  const action = forward ? "." : "/";
  return LINEAR.includes(k) ? `${name}${action}${Math.abs(tr - fr)}` : `${name}${action}${fileNo(tc)}`;
}

export function vnLine(fen, moves, limit = 6) {
  const b = new Board(fen), out = [];
  for (const m of moves.slice(0, limit)) {
    const [f, t] = uciToFt(m);
    if (!b.legal(f, t)) break;
    out.push(vnNotation(b, f, t));
    b.push(f, t);
  }
  return out;
}

// ---------------------------------------------------------------- games
// User input: optional FEN line, then moves as UCCI (h2e2) or ICCS (H2-E2), any separators.
export function parseText(text) {
  let fen = START_FEN;
  const lines = text.trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length && lines[0].includes("/")) {
    fen = lines.shift();
    if (fen.split(/\s+/).length < 2) fen += " w";
  }
  const toks = [...lines.join(" ").matchAll(/([a-iA-I])([0-9])\s*-?\s*([a-iA-I])([0-9])/g)];
  return [fen, toks.map(m => (m[1] + m[2] + m[3] + m[4]).toLowerCase())];
}

// Validate moves -> {start_fen, moves (uci), fens, vn, error}
export function buildGame(fen, moves) {
  const b = new Board(fen), fens = [b.fen()], uci = [], vn = [];
  let error = null;
  for (let i = 0; i < moves.length; i++) {
    const [f, t] = typeof moves[i] === "string" ? uciToFt(moves[i]) : moves[i];
    if (!(f >= 0 && f < 90 && t >= 0 && t < 90) || !b.legal(f, t)) { error = `nước ${i + 1} không hợp lệ`; break; }
    vn.push(vnNotation(b, f, t));
    uci.push(sqName(f) + sqName(t));
    b.push(f, t);
    fens.push(b.fen());
  }
  return { start_fen: fens[0], moves: uci, fens, vn, error };
}

// ---------------------------------------------------------------- evaluation
// Expected score for the side to move from a Pikafish line (WDL when present).
export function expected(line) {
  if (line.wdl) { const [w, d] = line.wdl; return (w + d / 2) / 1000; }
  if (line.mate !== null && line.mate !== undefined) return line.mate > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-0.00368208 * line.cp));
}

export function positionSummary(fen, lines, legalCount) {
  const red = /\s[wr]\b/.test(fen) || fen.split(/\s+/).length < 2;
  if (legalCount === 0) return { terminal: true, e: 0, red_e: red ? 0 : 1, red_cp: null, red_mate: 0, lines: [] };
  const top = lines[0], e = expected(top), sign = red ? 1 : -1;
  return {
    terminal: false, e, red_e: red ? e : 1 - e,
    red_cp: top.cp === null ? null : sign * top.cp,
    red_mate: top.mate === null ? null : sign * top.mate,
    lines: lines.map(l => ({ move: l.move, pv: l.pv, e: expected(l), cp: l.cp, mate: l.mate, depth: l.depth, vn: vnLine(fen, l.pv) })),
  };
}

export const VALUE = { P: 1, A: 2, B: 2, N: 4, C: 4.5, R: 9, K: 0 };

// Largest material the side NOT victimRed can win at once by a capture (crude SEE: one recapture).
export function hanging(board, victimRed) {
  const b = board.copy();
  b.red = !victimRed;
  let best = 0;
  const ours = [], theirs = [];
  for (let s = 0; s < 90; s++) {
    const p = b.sq[s];
    if (p === null) continue;
    if (isRed(p) === victimRed) { if (p.toUpperCase() !== "K") ours.push(s); } else theirs.push(s);
  }
  for (const t of ours) for (const f of theirs) {
    if (!b.legal(f, t)) continue;
    let gain = VALUE[b.sq[t].toUpperCase()];
    const cap = b.push(f, t);
    if (b.attacked(t, victimRed)) gain -= VALUE[b.sq[t].toUpperCase()];
    b.pop(f, t, cap);
    best = Math.max(best, gain);
  }
  return best;
}

// Does the move leave material en prise (beyond what it captured)?
export function isSacrifice(fen, move) {
  const b = new Board(fen), [f, t] = uciToFt(move), mover = b.red;
  const before = hanging(b, mover), captured = b.sq[t] ? VALUE[b.sq[t].toUpperCase()] : 0;
  b.push(f, t);
  const after = hanging(b, mover);
  return after - captured >= 2 && after > before;
}

// Material for the side that just moved (the one NOT to move at fenAfter) along the reply line.
export function regains(fenAfter, replyPv, plies = 8) {
  const b = new Board(fenAfter), moverRed = !b.red;
  let net = 0;
  for (const m of replyPv.slice(0, plies)) {
    const [f, t] = uciToFt(m);
    if (!b.legal(f, t)) break;
    if (b.sq[t]) { const v = VALUE[b.sq[t].toUpperCase()]; net += b.red === moverRed ? v : -v; }
    b.push(f, t);
  }
  return net;
}

export const CLASSES = ["brilliant", "best", "excellent", "good", "inaccuracy", "mistake", "blunder"];

// Lichess accuracy formula on win% (0..1) of the mover before / after the move.
export function moveAccuracy(before, after) {
  const d = Math.max(0, before - after) * 100;
  return Math.max(0, Math.min(100, 103.1668100711649 * Math.exp(-0.04354415386753951 * d) - 3.166924740191411));
}

// positions[i] analyses fens[i] -> [per-move list (null where not yet analysable), per-side summary]
export function classify(game, positions) {
  const out = [];
  game.moves.forEach((mv, i) => {
    const a = positions[i], b = positions[i + 1];
    if (!a || !b || a.terminal) { out.push(null); return; }
    const eBest = a.e, eAfter = 1 - b.e, loss = Math.max(0, eBest - eAfter), best = a.lines[0].move;
    let cls;
    if (mv === best || loss <= 0) {
      cls = "best";
      if (eBest < 0.98 && eAfter >= 0.4 && isSacrifice(game.fens[i], mv)) {
        // a real sacrifice: if the opponent's best reply takes material, it is not won straight back
        const reply = b.lines.length ? b.lines[0].pv : [];
        const taken = reply.length && new Board(game.fens[i + 1]).sq[uciToFt(reply[0])[1]] !== null;
        const cap = new Board(game.fens[i]).sq[uciToFt(mv)[1]];
        const own = cap ? VALUE[cap.toUpperCase()] : 0;
        if (!taken || own + regains(game.fens[i + 1], reply) <= -2) cls = "brilliant";
      }
    } else if (loss <= 0.02) cls = "excellent";
    else if (loss <= 0.05) cls = "good";
    else if (loss <= 0.10) cls = "inaccuracy";
    else if (loss <= 0.20) cls = "mistake";
    else cls = "blunder";
    out.push({
      cls, loss: round(loss, 4), acc: round(moveAccuracy(eBest, eAfter), 1), best,
      best_vn: a.lines[0].vn[0] || best, best_line_vn: a.lines[0].vn,
    });
  });
  const summary = {}, redFirst = !/\sb\b/.test(game.start_fen);
  for (const side of ["red", "black"]) {
    const mine = out.filter((m, i) => m && ((i % 2 === 0) === redFirst) === (side === "red"));
    const counts = Object.fromEntries(CLASSES.map(c => [c, 0]));
    mine.forEach(m => counts[m.cls]++);
    let accuracy = null;
    if (mine.length) {
      const accs = mine.map(m => m.acc), mean = accs.reduce((s, a) => s + a, 0) / accs.length;
      const harmonic = accs.length / accs.reduce((s, a) => s + 1 / Math.max(a, 1), 0);
      accuracy = round((mean + harmonic) / 2, 1);
    }
    summary[side] = { accuracy, counts };
  }
  return [out, summary];
}
