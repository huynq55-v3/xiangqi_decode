// Move explanations, DecodeChess-style, from Pikafish + rule-checked predicates.
// Port of wisdom/analyzer/explain.py.
//
// Two layers, then Vietnamese text:
//  1. a pruned proof tree around the move: what it does at once, its threat (null move: let the mover
//     play again), the opponent's replies (forced? which tempting replies fail and how), the main line;
//  2. predicates on the position at the end of the main line (material, hanging / pinned pieces, king
//     shelter, blocked horses, trapped rooks, central cannon, advanced pawns), the important ones picked
//     by counterfactuals (put the missing advisor back, take the advanced pawn away, ...).
// Every statement in the text comes from one of these records, all checked by the rules or by Pikafish.
import { Board, sqName, uciToFt, isRed } from "./board.js";
import { VALUE, expected, vnLine, vnNotation, round } from "./analysis.js";

const NAME = { K: "Tướng", A: "Sĩ", B: "Tượng", N: "Mã", R: "Xe", C: "Pháo", P: "Tốt" };
const SIDE = red => (red ? "Đỏ" : "Đen");

// bump when the explanation output changes: saved explanations are keyed by it, so results written by an
// older (browser-cached) copy of this file are never shown by a newer one
export const EXPLAIN_VERSION = 6;

export const FORCED_GAP = 0.15;   // replies this much worse than the best one count as bad
export const THREAT_GAIN = 0.12;  // null-move gain that counts as a threat
export const CF_DROP = 0.07;      // counterfactual eval change that makes a predicate "important"

const up = p => p.toUpperCase();
const g = x => String(+(+x).toFixed(2));  // python's :g for our small numbers
const pct = x => Math.round(x * 100);

// ---------------------------------------------------------------- board helpers
export const pieces = (b, red) => { const o = []; for (let s = 0; s < 90; s++) if (b.sq[s] !== null && isRed(b.sq[s]) === red) o.push(s); return o; };
const fileNo = (sq, red) => (red ? 9 - (sq % 9) : (sq % 9) + 1);
export const label = (b, sq) => `${NAME[up(b.sq[sq])]} ${fileNo(sq, isRed(b.sq[sq]))}`;

// Pieces of byRed that can legally capture on sq.
export function capturers(b, sq, byRed) {
  const t = b.copy();
  t.red = byRed;
  return pieces(t, byRed).filter(f => t.legal(f, sq));
}

// Material the opponent wins by capturing the piece on sq (0 if it is safe).
export function hangingValue(b, sq) {
  const p = b.sq[sq], owner = isRed(p);
  if (up(p) === "K") return 0;
  const att = capturers(b, sq, !owner);
  if (!att.length) return 0;
  const v = VALUE[up(p)];
  if (!b.attacked(sq, owner)) return v;
  const cheapest = Math.min(...att.map(a => VALUE[up(b.sq[a])]));
  return Math.max(0, v - cheapest);
}

// Pieces of `red` that cannot move off their square without exposing their own king.
function pinned(b, red) {
  const out = [];
  if (b.inCheck(red)) return out;
  for (const s of pieces(b, red)) {
    if (up(b.sq[s]) === "K") continue;
    const t = b.copy();
    t.sq[s] = null;
    if (t.inCheck(red)) out.push(s);
  }
  return out;
}

function nMoves(b, sq) {
  const t = b.copy();
  t.red = isRed(b.sq[sq]);
  let n = 0;
  for (let d = 0; d < 90; d++) if (t.legal(sq, d)) n++;
  return n;
}

const material = (b, red) => pieces(b, red).reduce((s, x) => s + VALUE[up(b.sq[x])], 0);

// A cannon on the king's file with exactly one screen: it pins whatever stands in between.
function centralCannon(b, red) {
  const k = b.kingSq(!red);
  if (k === null) return null;
  for (const s of pieces(b, red)) if (up(b.sq[s]) === "C" && s % 9 === k % 9 && b.between(s, k) === 1) return s;
  return null;
}

// ---------------------------------------------------------------- predicates
const HOME = { R: [81, 89], r: [0, 8], N: [82, 88], n: [1, 7] };

// Rule-checked facts about a position, as records with a polarity (good for which side).
export function predicates(b) {
  const out = [];
  for (const red of [true, false]) {
    const side = SIDE(red);
    for (const s of pieces(b, red)) {
      const p = up(b.sq[s]);
      if (p !== "K") {
        const h = hangingValue(b, s);
        if (h >= 1) out.push({ key: `hang:${sqName(s)}`, good_for: !red, w: h, text: `${label(b, s)} của ${side} đang bị treo`, sq: s });
      }
      if (p === "N" && !HOME[b.sq[s]].includes(s) && nMoves(b, s) <= 1)
        out.push({ key: `horse:${sqName(s)}`, good_for: !red, w: 1.5, text: `${label(b, s)} của ${side} bị cản chân, gần như không có đường đi`, sq: s });
      if (p === "R" && !HOME[b.sq[s]].includes(s) && nMoves(b, s) <= 2)
        out.push({ key: `rook:${sqName(s)}`, good_for: !red, w: 2, text: `${label(b, s)} của ${side} bị bí, rất ít đường đi`, sq: s });
    }
    for (const s of pinned(b, red))
      out.push({ key: `pin:${sqName(s)}`, good_for: !red, w: 2, text: `${label(b, s)} của ${side} bị ghim (đi là lộ Tướng)`, sq: s });
    const nAdv = pieces(b, red).filter(s => up(b.sq[s]) === "A").length;
    const nEle = pieces(b, red).filter(s => up(b.sq[s]) === "B").length;
    if (nAdv + nEle <= 2) {
      const miss = [];
      if (nAdv < 2) miss.push(`${2 - nAdv} Sĩ`);
      if (nEle < 2) miss.push(`${2 - nEle} Tượng`);
      out.push({ key: `shelter:${side}`, good_for: !red, w: 2.5 - 0.5 * (nAdv + nEle), text: `Tướng ${side} thiếu ${miss.join(" và ")}, phòng thủ mỏng`, red });
    }
    const c = centralCannon(b, red);
    if (c !== null) out.push({ key: `cannon:${side}`, good_for: red, w: 1.5, text: `${label(b, c)} của ${side} nhắm thẳng Tướng đối phương`, sq: c });
    const pawns = pieces(b, red).filter(s => up(b.sq[s]) === "P");
    const row = s => Math.floor(s / 9);
    const deep = pawns.filter(s => (red ? row(s) <= 2 : row(s) >= 7));
    const crossed = pawns.filter(s => (red ? row(s) <= 4 : row(s) >= 5));
    if (deep.length) out.push({ key: `pawns_deep:${side}`, good_for: red, w: deep.length, text: `${side} có ${deep.length} Tốt áp sát cung Tướng`, sqs: deep });
    else if (crossed.length >= 2) out.push({ key: `pawns:${side}`, good_for: red, w: 0.5 * crossed.length, text: `${side} có ${crossed.length} Tốt đã qua hà`, sqs: crossed });
  }
  const diff = material(b, true) - material(b, false);
  if (Math.abs(diff) >= 1) {
    const lead = diff > 0;
    out.push({ key: "material", good_for: lead, w: Math.abs(diff), text: `${SIDE(lead)} hơn quân (${g(Math.abs(diff))} điểm vật chất)` });
  }
  return out;
}

// ---------------------------------------------------------------- lines
export function play(fen, moves) {
  const b = new Board(fen), out = [];
  for (const m of moves) {
    const [f, t] = uciToFt(m);
    if (!b.legal(f, t)) break;
    out.push([m, b.red, b.sq[t]]);
    b.push(f, t);
  }
  return [b, out];
}

// What a line achieves for the side to move at fen: captured pieces both ways, net material, mate.
export function outcome(fen, line, plies = 6) {
  const red0 = new Board(fen).red;
  const [, steps] = play(fen, line.pv.slice(0, plies));
  const gained = steps.filter(s => s[2] && s[1] === red0).map(s => s[2]);
  const lost = steps.filter(s => s[2] && s[1] !== red0).map(s => s[2]);
  const net = gained.reduce((a, p) => a + VALUE[up(p)], 0) - lost.reduce((a, p) => a + VALUE[up(p)], 0);
  const mate = line.mate;
  return { gained, lost, net, mate_in: mate != null && mate > 0 ? mate : null, mated_in: mate != null && mate < 0 ? -mate : null };
}

export function piecesText(ps) {
  const c = new Map();
  for (const p of ps) c.set(NAME[up(p)], (c.get(NAME[up(p)]) || 0) + 1);
  return [...c].map(([k, n]) => (n > 1 ? `${n} ${k}` : k)).join(", ");
}

// Vietnamese summary of outcome() from the point of view of side `who`.
export function outcomeText(o, who) {
  if (o.mate_in) return `${who} chiếu hết sau ${o.mate_in} nước`;
  if (o.mated_in) return `${who} bị chiếu hết sau ${o.mated_in} nước`;
  if (!o.gained.length && !o.lost.length) return "";
  if (o.net >= 1) return o.lost.length ? `${who} ăn ${piecesText(o.gained)}, chỉ mất ${piecesText(o.lost)}` : `${who} ăn được ${piecesText(o.gained)}`;
  if (o.net <= -1) return o.gained.length ? `${who} mất ${piecesText(o.lost)}, chỉ ăn lại được ${piecesText(o.gained)}` : `${who} mất ${piecesText(o.lost)}`;
  return `hai bên đổi quân (${piecesText(o.gained)} lấy ${piecesText(o.lost)})`;
}

export function nullFen(fen) {
  const parts = fen.split(/\s+/);
  parts[1] = parts[1] === "w" || parts[1] === "r" ? "b" : "w";
  return parts.join(" ");
}

const fenOf = (b, f, t) => { const a = b.copy(); a.push(f, t); return a; };

// ---------------------------------------------------------------- explanation
export class Explainer {
  constructor(engine, depth = 14) {
    this.e = engine;
    this.depth = depth;
    this.reg = [];  // clickable lines of the current explanation
  }

  // Vietnamese notation of a line, each move as a token the page turns into a clickable move:
  // ⟦line|index|text⟧; the line (start FEN + UCI moves) is kept in this.reg.
  seq(fen, moves, limit = 6) {
    const vn = vnLine(fen, moves, limit);
    if (!vn.length) return vn;
    const lid = this.reg.length;
    const full = vnLine(fen, moves, moves.length);
    this.reg.push({ fen, moves: moves.slice(0, full.length), vn: full });
    return vn.map((x, i) => `⟦${lid}|${i}|${x}⟧`);
  }

  async lines(fen, multipv, depth = null) {
    if (!new Board(fen).legalMoves().length) return [];
    return this.e.analyse(fen, depth || this.depth, multipv, { priority: true, threads: 1 });
  }

  // Rule-based effects of a move: capture, check, new attacks, defences, pins, blocked horses.
  immediate(fen, move) {
    const b = new Board(fen), [f, t] = uciToFt(move), red = b.red;
    const a = b.copy(), cap = a.push(f, t), facts = [];
    if (cap) facts.push(`ăn ${NAME[up(cap)]}`);
    if (a.inCheck(!red)) facts.push("chiếu Tướng");
    const targets = [];
    for (const s of pieces(a, !red)) {
      if (up(a.sq[s]) === "K") continue;
      if (capturers(a, s, red).includes(t) && hangingValue(a, s) >= 1 && !capturers(b, s, red).includes(t)) targets.push(label(a, s));
    }
    if (targets.length) facts.push("tấn công " + targets.join(", "));
    const saved = pieces(b, red).filter(s => s !== f && up(b.sq[s]) !== "K" && hangingValue(b, s) >= 1 && a.sq[s] === b.sq[s] && hangingValue(a, s) === 0).map(s => label(b, s));
    if (pieces(b, red).filter(s => hangingValue(b, s) >= 1).includes(f) && hangingValue(a, t) === 0 && !cap)
      facts.push(`đưa ${NAME[up(b.sq[f])]} khỏi chỗ bị bắt`);
    if (saved.length) facts.push("bảo vệ " + saved.join(", "));
    const before = new Set(pinned(b, !red)), newPins = pinned(a, !red).filter(s => !before.has(s));
    if (newPins.length) facts.push("ghim " + newPins.map(s => label(a, s)).join(", "));
    const blocked = pieces(a, !red).filter(s => up(a.sq[s]) === "N" && b.sq[s] === a.sq[s] && nMoves(a, s) < nMoves(b, s) && nMoves(a, s) <= 1).map(s => label(a, s));
    if (blocked.length) facts.push("cản chân " + blocked.join(", "));
    if (hangingValue(a, t) >= 2 && !a.inCheck(!red)) facts.push(`để ${NAME[up(a.sq[t])]} ở chỗ có thể bị bắt`);
    return facts;
  }

  // Null move: what would the mover do if allowed to move again? -> record or null.
  async threat(fenAfter, moverRed) {
    const a = new Board(fenAfter);
    if (a.inCheck(a.red)) return null;  // the move gives check: the threat is the check itself
    const base = await this.lines(fenAfter, 1);
    if (!base.length) return null;
    const eBase = 1 - expected(base[0]);
    const nf = nullFen(fenAfter);
    const nl = await this.lines(nf, 1, Math.max(10, this.depth - 2));
    if (!nl.length) return null;
    const eNull = expected(nl[0]), o = outcome(nf, nl[0], 4);
    if (eNull - eBase < THREAT_GAIN && !o.mate_in) return null;
    const toks = this.seq(nf, nl[0].pv, 4);
    // which of the threatening side's moves actually take something: "P4-9 ăn Pháo 1"
    const steps = [], x = new Board(nf);
    nl[0].pv.slice(0, toks.length).forEach((m, k) => {
      const [f, t] = uciToFt(m);
      if (k % 2 === 0) steps.push({ vn: toks[k], takes: x.sq[t] ? label(x, t) : null });
      x.push(f, t);
    });
    while (steps.length && !steps[steps.length - 1].takes) steps.pop();  // stop at the last capture
    return { gain: round(eNull - eBase, 3), line: nl[0].pv.slice(0, 4), line_vn: toks, steps, outcome: o, text: outcomeText(o, SIDE(moverRed)) };
  }

  // Opponent node: best reply, forced?, and tempting replies that fail (with their refutation).
  async replies(fen, limitAlt = 2) {
    const b = new Board(fen), legal = b.legalMoves();
    if (!legal.length) return null;
    const ls = await this.lines(fen, 6);
    const best = ls[0], eBest = expected(best);
    const forced = legal.length === 1 || (ls.length > 1 && eBest - expected(ls[1]) >= FORCED_GAP);
    const byMove = Object.fromEntries(ls.map(l => [l.move, l]));
    // tempting = captures, checks, and what a shallow search likes
    const cands = [];
    for (const [f, t] of legal) {
      const m = sqName(f) + sqName(t);
      if (m === best.move) continue;
      let score = 0;
      if (b.sq[t]) score += 1 + VALUE[up(b.sq[t])];
      const a = fenOf(b, f, t);
      if (a.inCheck(a.red)) score += 3;
      // a capture or check that just loses the piece (rook takes advisor, gets taken) tempts nobody
      const gain = b.sq[t] ? VALUE[up(b.sq[t])] : 0;
      if (score && hangingValue(a, t) - gain >= 2) continue;
      if (score) cands.push([score, m]);
    }
    const shallow = await this.e.analyse(fen, 6, 4, { priority: true, threads: 1 });
    shallow.forEach((l, i) => { if (l.move !== best.move) cands.push([4 - i + 0.5, l.move]); });
    cands.sort((x, y) => y[0] - x[0] || (y[1] > x[1] ? 1 : y[1] < x[1] ? -1 : 0));
    const seen = new Set(), alts = [];
    for (const [score, m] of cands) {
      if (seen.has(m)) continue;
      seen.add(m);
      if (alts.length >= limitAlt || seen.size > 8) break;
      let eM, refut, mate;
      if (byMove[m]) { eM = expected(byMove[m]); refut = byMove[m].pv; mate = byMove[m].mate; }
      else {
        const [f, t] = uciToFt(m);
        const rl = await this.lines(fenOf(b, f, t).fen(), 1, Math.max(10, this.depth - 2));
        if (!rl.length) continue;
        eM = 1 - expected(rl[0]);
        refut = [m, ...rl[0].pv];
        mate = rl[0].mate == null ? null : -rl[0].mate;
      }
      if (eBest - eM >= FORCED_GAP) {
        const o = outcome(fen, { pv: refut, mate }, 6);
        alts.push({
          move: m, vn: this.seq(fen, [m], 1)[0], drop: round(eBest - eM, 3), refutation_vn: this.seq(fen, refut, 6), outcome: o,
          why: b.sq[uciToFt(m)[1]] ? "ăn quân" : score >= 3 ? "chiếu" : "trông tự nhiên",
        });
      }
    }
    return { best: best.move, best_vn: this.seq(fen, [best.move], 1)[0], e: round(eBest, 3), mate: best.mate, forced, line: best.pv, alts, n_legal: legal.length };
  }

  // Predicates at the end of the main line + counterfactual importance from redView's side.
  async leaf(fen, redView) {
    const b = new Board(fen), preds = predicates(b);
    const base = await this.lines(fen, 1, Math.max(10, this.depth - 4));
    if (!base.length) return { preds, important: [], e: null };
    const e0 = b.red === redView ? expected(base[0]) : 1 - expected(base[0]);
    for (const p of preds) {
      if (p.key !== "material") continue;
      const eLead = p.good_for === redView ? e0 : 1 - e0;
      if (eLead < 0.35) {
        p.text = `${SIDE(p.good_for)} tạm hơn ${g(p.w)} điểm vật chất nhưng thế cờ lại bất lợi (chỉ khoảng ${pct(eLead)}%)`;
        p.good_for = !p.good_for;
      }
    }
    const favorable = preds.filter(p => p.good_for === redView).sort((x, y) => y.w - x.w).slice(0, 4);
    const important = [];
    // counterfactuals for shelter and advanced pawns; hanging/pinned/material are concrete already
    for (const p of favorable) {
      let t = null;
      if (p.key.startsWith("shelter:")) {
        t = b.copy();
        const victim = p.red;
        const home = victim ? [[9, 3], [9, 5], [9, 2], [9, 6]] : [[0, 3], [0, 5], [0, 2], [0, 6]];
        const kinds = victim ? ["A", "A", "B", "B"] : ["a", "a", "b", "b"];
        home.forEach(([r, c], i) => {
          const k = kinds[i];
          if (t.sq[r * 9 + c] === null && pieces(t, victim).filter(s => t.sq[s] === k).length < 2) t.sq[r * 9 + c] = k;
        });
      } else if (p.key.startsWith("pawns_deep:") || p.key.startsWith("pawns:")) {
        t = b.copy();
        for (const s of p.sqs) t.sq[s] = null;
      }
      if (t !== null && !t.inCheck(!t.red)) {
        const cl = await this.lines(t.fen(), 1, Math.max(10, this.depth - 4));
        if (cl.length) {
          const e1 = t.red === redView ? expected(cl[0]) : 1 - expected(cl[0]);
          p.cf_drop = round(e0 - e1, 3);
          if (e0 - e1 >= CF_DROP) important.push(p);
          continue;
        }
      }
      if (/^(hang:|pin:|material|horse:|rook:|cannon:)/.test(p.key)) important.push(p);
    }
    return { preds, important: important.slice(0, 3), e: round(e0, 3) };
  }

  // A quiet move prepares threatMove. Why not play threatMove at once? Play it now, find the opponent's
  // best answer R and what R does; then check that after the quiet move the same R no longer works.
  async whyNotDirect(fen, quiet, threatMove) {
    const b = new Board(fen), me = b.red, [tf, tt] = uciToFt(threatMove);
    if (threatMove === quiet || !b.legal(tf, tt)) return null;
    const d = fenOf(b, tf, tt);
    const dl = await this.lines(d.fen(), 1), ql = await this.lines(fen, 1);
    if (!dl.length || !ql.length) return null;
    const eDirect = 1 - expected(dl[0]);
    let eQuiet = ql[0].move === quiet ? expected(ql[0]) : null;
    if (eQuiet === null) {
      const qq = await this.lines(fenOf(b, ...uciToFt(quiet)).fen(), 1);
      if (!qq.length) return null;
      eQuiet = 1 - expected(qq[0]);
    }
    if (eQuiet - eDirect < 0.03) return null;  // playing the threat at once is about as good
    const r = dl[0].move, [rf, rt] = uciToFt(r), rFacts = this.immediate(d.fen(), r);
    const rd = fenOf(d, rf, rt);
    const hit = pieces(rd, me).filter(s => up(rd.sq[s]) !== "K" && hangingValue(rd, s) >= 1 && hangingValue(d, s) === 0);
    const q = fenOf(b, ...uciToFt(quiet));
    const res = {
      threat_vn: this.seq(fen, [threatMove], 1)[0], reply_vn: this.seq(fen, [threatMove, r], 2)[1], reply_facts: rFacts,
      e_direct: round(eDirect, 3), e_quiet: round(eQuiet, 3), fixed: [],
    };
    if (q.legal(rf, rt)) {
      const q2 = fenOf(q, rf, rt);
      res.fixed = hit.filter(s => q2.sq[s] === q.sq[s] && hangingValue(q2, s) === 0).map(s => label(q, s));
      res.defended = hit.filter(s => q2.sq[s] === q.sq[s] && !res.fixed.includes(label(q, s)) && !rd.attacked(s, me) && q2.attacked(s, me)).map(s => label(q, s));
      // what if the opponent still plays R after the quiet move?
      const rl = await this.lines(q2.fen(), 1);
      if (rl.length) {
        const eRef = expected(rl[0]);
        if (eRef - eDirect >= FORCED_GAP) {
          const o = outcome(q2.fen(), rl[0], 6);
          const toks = this.seq(fen, [quiet, r, ...rl[0].pv], 7);  // one line: quiet move, same answer, refutation
          res.refute = { reply_vn: toks[1], line_vn: toks.slice(2), e: round(eRef, 3), text: outcomeText(o, SIDE(me)) };
        }
      }
    } else res.prevented = true;
    if (!rFacts.length && !res.fixed.length && !res.prevented) return null;
    return res;
  }

  // The punishing move captures on pt and nobody can take back safely: every recapturer is also the only
  // guard of another piece (an overloaded defender). -> record or null
  overload(fenAfter, pm) {
    const a = new Board(fenAfter), [pf, pt] = uciToFt(pm);
    if (a.sq[pt] === null) return null;
    const x = fenOf(a, pf, pt), recs = capturers(x, pt, x.red);
    if (!recs.length) return null;
    let found = null;
    for (const d of recs) {
      const y = fenOf(x, d, pt);
      const guards = pieces(y, x.red).filter(s => s !== pt && hangingValue(y, s) >= 2 && hangingValue(x, s) < 2);
      if (!guards.length) return null;  // this one can take back safely
      if (!found) found = [d, guards];
    }
    const [d, guards] = found;
    return { defender: label(x, d), d_sq: d, guards: guards.map(s => label(x, s)), guard_sqs: guards,
             taken: label(a, pt), recapture_vn: this.seq(fenAfter, [pm, sqName(d) + sqName(pt)], 2)[1] };
  }

  // Pieces the move leaves capturable: for each capture, Pikafish's answer and what it leads to.
  async offers(fen, move) {
    const b = new Board(fen), red = b.red, [f, t] = uciToFt(move), a = fenOf(b, f, t);
    const own = b.sq[t] ? VALUE[up(b.sq[t])] : 0;  // material the move itself captured
    const out = [];
    for (const s of pieces(a, red)) {
      if (up(a.sq[s]) === "K" || hangingValue(a, s) < 2 || (s !== t && hangingValue(b, s) >= 2)) continue;
      for (const c of capturers(a, s, !red).slice(0, 2)) {
        const x = fenOf(a, c, s), ls = await this.lines(x.fen(), 1);
        if (!ls.length) continue;
        const l = ls[0], o = outcome(x.fen(), l, 8);
        const item = {
          piece: label(a, s), value: VALUE[up(a.sq[s])] - own, take_vn: this.seq(fen, [move, sqName(c) + sqName(s)], 2)[1],
          e: round(expected(l), 3), line_vn: this.seq(x.fen(), l.pv, 6), outcome: o, mate: l.mate,
        };
        if (!(o.net >= 1 || o.mate_in)) {
          const [end] = play(x.fen(), l.pv.slice(0, 8));
          item.leaf = (await this.leaf(end.fen(), red)).important.map(p => p.text);
        }
        out.push(item);
      }
    }
    return out.slice(0, 2);
  }

  // Why a bad move is bad: what it missed, what the punishing reply does, what the move allowed,
  // and the better move on its own terms.
  async verdict(fen, move, best, r1, cls, ref = null) {
    const b = new Board(fen), red = b.red, [f, t] = uciToFt(move), a = fenOf(b, f, t), after = a.fen();
    const [bf, bt] = uciToFt(best);
    const v = { cls, best_vn: this.seq(fen, [best], 1)[0] };
    let bl, punishLine;
    if (ref) {  // the game analysis is the reference (same numbers as the classification shown)
      bl = [ref.best_line];
      v.best_e = ref.best_e; v.played_e = ref.played_e;
      punishLine = ref.punish_line;
    } else {
      bl = await this.lines(fen, 1);
      v.best_e = bl.length ? round(expected(bl[0]), 3) : null;
      v.played_e = round(1 - r1.e, 3);
      punishLine = { move: r1.best, pv: r1.line, mate: r1.mate };
    }
    if (bl.length) v.best_line_vn = this.seq(fen, bl[0].pv, 5);

    // 1. missed: the best move wins material that is there right now
    if (b.sq[bt] !== null && isRed(b.sq[bt]) !== red) {
      v.missed = { label: label(b, bt), piece: NAME[up(b.sq[bt])], hanging: hangingValue(b, bt) >= 1 };
    } else if (bl.length) {
      const o = outcome(fen, bl[0], 4);
      if (o.net >= 1 || o.mate_in) v.missed_line = { vn: this.seq(fen, bl[0].pv, 4), text: outcomeText(o, SIDE(red)) };
    }

    // 2. the punishing reply: its own effects and threat
    const pm = punishLine.move, [pf, pt] = uciToFt(pm), ap = fenOf(a, pf, pt);
    v.punish = { vn: this.seq(after, [pm], 1)[0], facts: this.immediate(after, pm), threat: await this.threat(ap.fen(), !red), line_vn: this.seq(after, punishLine.pv, 8) };
    v.punish.overload = this.overload(after, pm);
    const th = v.punish.threat;
    if (!v.punish.facts.length && th) v.punish.why_not = await this.whyNotDirect(after, pm, th.line[0]);
    const o = outcome(after, punishLine, 12);
    v.punish.e = round(1 - v.played_e, 3);
    if (!(o.net >= 1 || o.mate_in)) {
      const [end] = play(after, punishLine.pv.slice(0, 8));
      v.punish.leaf = (await this.leaf(end.fen(), !red)).important.map(p => p.text);
    }
    if (o.net >= 1 || o.mate_in) v.punish.outcome = outcomeText(o, SIDE(!red));
    else if (o.net <= -1) v.punish.sacrifice = piecesText(o.lost);  // the punisher gives material back for the attack

    // 2b. tempo: in the punishing line the moved piece has to go back where it came from
    const pv = punishLine.pv;
    if (pv.length >= 2) {
      const [backF, backT] = uciToFt(pv[1]);
      const fr = Math.floor(f / 9), tr = Math.floor(t / 9), br = Math.floor(backT / 9);
      const undone = backT === f || (fr !== tr && backT % 9 === f % 9 && (br - tr) * (tr - fr) < 0 && Math.abs(br - tr) >= Math.abs(tr - fr));
      if (backF === t && undone) v.retreat = { vn: this.seq(after, pv.slice(0, 2), 2)[1], back_to_start: backT === f };
    }

    // 3. allowed: would the same reply be as strong if the mover had passed instead?
    const nb = new Board(nullFen(fen));
    if (nb.legal(pf, pt) && !new Board(fen).inCheck(red)) {
      nb.push(pf, pt);
      const nl = await this.lines(nb.fen(), 1, Math.max(10, this.depth - 2));
      if (nl.length) {
        const ePass = 1 - expected(nl[0]), eReply = 1 - v.played_e;
        v.allowed_gap = round(eReply - ePass, 3);
        if (eReply - ePass >= THREAT_GAIN) {
          const beforeKeys = new Set(predicates(b).map(p => p.key));
          const fresh = predicates(a).filter(p => !beforeKeys.has(p.key) && p.good_for !== red).map(p => p.text);
          const undefended = pieces(a, red).filter(s => s !== t && up(a.sq[s]) !== "K" && b.attacked(s, red) && !a.attacked(s, red)
            && ap.attacked(s, !red)).map(s => label(a, s));  // only if the opponent actually goes for it
          v.allowed = { new: fresh.slice(0, 3), undefended: undefended.slice(0, 3) };
        }
      }
    }

    // 4. the better move on its own terms (never borrowing moves from the played line)
    if (best !== move && bl.length) {
      const bb = fenOf(b, bf, bt), r2 = await this.replies(bb.fen(), 1), bo = outcome(fen, bl[0], 10);
      const bt_ = { facts: this.immediate(fen, best), threat: await this.threat(bb.fen(), red), line_vn: this.seq(fen, bl[0].pv, 8), e: v.best_e };
      if (bt_.line_vn.length > 1) bt_.reply_vn = bt_.line_vn[1];  // the reply of the best line itself
      if (r2 && bl[0].pv.length > 1 && r2.best === bl[0].pv[1]) bt_.forced = r2.forced;
      if (r2) {
        const alt = (r2.alts || []).find(x => bl[0].pv.length < 2 || x.move !== bl[0].pv[1]);
        const ao = alt && alt.outcome;
        if (alt && alt.refutation_vn && ao && (ao.net <= -1 || ao.mated_in))
          bt_.alt = { vn: alt.vn, ref_vn: alt.refutation_vn.slice(1, 4), reason: { "ăn quân": "tham ăn quân bằng", "chiếu": "chiếu bằng" }[alt.why] || "đi", outcome: outcomeText(ao, SIDE(!red)) };
      }
      if (bo.net >= 1 || bo.mate_in) bt_.outcome = outcomeText(bo, SIDE(red));
      else {
        const [end] = play(fen, bl[0].pv.slice(0, 8));
        bt_.leaf = (await this.leaf(end.fen(), red)).important.map(x => x.text);
      }
      const ov = v.punish.overload;
      if (ov && bb.legal(pf, pt) && bb.sq[pt] !== null) {
        // with the better move the defender is free: the same capture can be taken back
        const x2 = fenOf(bb, pf, pt);
        for (const d of capturers(x2, pt, x2.red)) {
          const y2 = fenOf(x2, d, pt);
          if (pieces(y2, x2.red).some(s => s !== pt && hangingValue(y2, s) >= 2 && hangingValue(x2, s) < 2)) continue;
          const toks = this.seq(fen, [best, pm, sqName(d) + sqName(pt)], 3);
          const fix = { pm_vn: toks[1], recapture_vn: toks[2], taken: label(bb, pt), defender: label(x2, d) };
          if (ov.guard_sqs.includes(t) && bf === f) {  // the guarded piece moved: who protects it now?
            const z = bb.copy();
            z.sq[bt] = red ? "p" : "P";
            fix.guard = label(bb, bt);
            fix.protectors = capturers(z, bt, red).filter(s => s !== d).map(s => label(bb, s));
          }
          bt_.fix = fix;
          break;
        }
      }
      v.better = bt_;
    }
    return v;
  }

  async explain(fen, move, best = null, cls = null, ref = null) {
    this.reg = [];
    const b = new Board(fen), red = b.red, [f, t] = uciToFt(move), a = fenOf(b, f, t), after = a.fen();
    const res = { side: SIDE(red), move, vn: this.seq(fen, [move], 1)[0], cls, facts: this.immediate(fen, move), threat: await this.threat(after, red) };
    const bad = ["inaccuracy", "mistake", "blunder"].includes(cls);
    if (!bad) {
      res.offers = await this.offers(fen, move);
      if (!res.facts.length && res.threat) res.why_not = await this.whyNotDirect(fen, move, res.threat.line[0]);
    }
    // opponent's decision, then one more opponent decision along the main line
    const r1 = await this.replies(after);
    res.reply = r1;
    const main = [move];
    if (r1) {
      const pv = r1.line;
      main.push(...pv.slice(0, 2));
      if (pv.length >= 2) {
        const [bb, steps] = play(after, pv.slice(0, 2));
        if (steps.length === 2) {
          const node = bb.fen();
          res.reply2 = await this.replies(node, 1);
          if (res.reply2) main.push(...res.reply2.line.slice(0, 1));
        }
      }
    }
    const [lb] = play(fen, main);
    res.main_vn = this.seq(fen, main, 8);
    res.leaf = await this.leaf(lb.fen(), red);

    if (bad && best && best !== move && r1) res.verdict = await this.verdict(fen, move, best, r1, cls, ref);
    else if (best && best !== move) {  // not the best move: what the best move does instead
      const [bf, bt] = uciToFt(best), ba = fenOf(b, bf, bt);
      res.better = { move: best, vn: this.seq(fen, [best], 1)[0], facts: this.immediate(fen, best), threat: await this.threat(ba.fen(), red) };
      const bl = await this.lines(fen, 1);
      if (bl.length) { res.better.line_vn = this.seq(fen, bl[0].pv, 5); res.better.e = round(expected(bl[0]), 3); }
      if (r1) {
        res.played_e = round(1 - r1.e, 3);
        res.punish = { vn: this.seq(after, r1.line, 6), outcome: outcome(after, { pv: r1.line, mate: null }, 6) };
      }
    }
    res.text = render(res);
    res.lines = this.reg;
    return res;
  }
}

// ---------------------------------------------------------------- Vietnamese text
const after1 = (s, who) => (s.startsWith(who + " ") ? s.slice(who.length + 1) : s);

export function join(xs) {
  xs = xs.filter(Boolean);
  if (xs.length <= 1) return xs.join("");
  return xs.slice(0, -1).join(", ") + " và " + xs[xs.length - 1];
}

// 'P4-9 ăn Pháo 1' when the threat is a capture; otherwise the follow-up moves and their result.
function threatPhrase(th, what) {
  const o = th.outcome;
  if (th.steps && th.steps.length && !o.mate_in) {
    const s = th.steps.map(x => (x.takes ? `${x.vn} ăn ${x.takes}` : x.vn)).join(" rồi ");
    return s + (o.lost.length ? ` (${what})` : "");
  }
  return `${th.line_vn.filter((_, i) => i % 2 === 0).slice(0, 2).join(" rồi ")} để ${what}`;
}

function whyNotText(w, who, other, quietVn) {
  let s = `${who} chưa đi ${w.threat_vn} ngay vì ${other} sẽ đáp ${w.reply_vn}`;
  if (w.reply_facts.length) s += ` (${join(w.reply_facts)})`;
  if (w.refute) {
    const rf = w.refute;
    s += `; còn sau ${quietVn}, nếu ${other} vẫn đi ${rf.reply_vn} thì ${who} có ${rf.line_vn.slice(0, 3).join(" ")}`;
    s += rf.text.startsWith(who + " ") ? ` và ${after1(rf.text, who)}.` : `, khoảng ${pct(rf.e)}% cơ hội.`;
  } else if (w.prevented) s += `; sau ${quietVn} thì ${w.reply_vn} không còn đi được.`;
  else if (w.fixed.length) s += `; ${quietVn} đã bảo vệ trước ${join(w.fixed)}.`;
  else if (w.defended && w.defended.length) s += `; ${quietVn} đặt sẵn quân bảo vệ ${join(w.defended)}, nên nếu bị ăn thì ăn lại được.`;
  else s += `; ${quietVn} chuẩn bị trước cho điều đó.`;
  s += ` (Đi ${w.threat_vn} ngay: ${who} khoảng ${pct(w.e_direct)}%, đi ${quietVn} trước: khoảng ${pct(w.e_quiet)}%.)`;
  return s;
}

const CLS_VN = { inaccuracy: "không chính xác", mistake: "sai lầm", blunder: "sai lầm nghiêm trọng" };

function renderVerdict(r, v, me, opp) {
  const paras = [];
  let s = r.vn + (r.facts.length ? ` (${join(r.facts)})` : "") + ` là nước ${CLS_VN[v.cls]}`;
  if (v.best_e != null) s += `: ${me} tụt từ khoảng ${pct(v.best_e)}% xuống ${pct(v.played_e)}% cơ hội`;
  s += ".";
  const m = v.missed;
  if (m) s += ` Lẽ ra ${me} nên ăn ${m.label} bằng ${v.best_vn}` + (m.hanging ? ` (${m.piece} đang bị treo).` : ".");
  else if (v.missed_line) s += ` Lẽ ra ${me} nên đi ${v.best_vn}: sau ${v.missed_line.vn.join(" ")}, ${v.missed_line.text}.`;
  else s += ` Nước tốt hơn là ${v.best_vn}.`;
  paras.push(s);

  const p = v.punish;
  let th = p.threat, lead;
  if (p.facts.length) { s = `Sau ${r.vn}, ${opp} đáp ngay ${p.vn}: ${join(p.facts)}`; lead = ", đồng thời dọa"; }
  else { s = `Sau ${r.vn}, ${opp} đáp ${p.vn}`; lead = ", dọa"; }
  const st = (th && th.steps) || [];
  if (st.length === 1 && st[0].takes && p.facts.join(" ").includes(`tấn công ${st[0].takes}`)) th = null;  // already said
  if (th && th.text) s += `${lead} ${threatPhrase(th, after1(th.text, opp))}`;
  s += ".";
  const ov = p.overload;
  if (ov) s += ` ${me} không ăn lại được: ${ov.defender} vừa phải giữ ${ov.taken} vừa phải giữ ${join(ov.guards)}, nếu ăn lại bằng ${ov.recapture_vn} thì ${join(ov.guards)} mất chỗ dựa.`;
  if (p.why_not) s += " " + whyNotText(p.why_not, opp, me, p.vn);
  if (v.retreat) s += ` Cách đáp tốt nhất của ${me} lại là lui quân về (${v.retreat.vn}): ${r.vn} chỉ làm mất thời gian, ${opp} được đi thêm ${p.vn} miễn phí.`;
  const al = v.allowed;
  if (al && (al.new.length || al.undefended.length)) {
    const bits = [];
    if (al.undefended.length) bits.push(`${join(al.undefended)} không còn được bảo vệ`);
    bits.push(...al.new);
    s += ` Chính ${r.vn} tạo điều kiện cho nước này: ${join(bits)}.`;
  } else if (v.allowed_gap != null && v.allowed_gap < THREAT_GAIN && m) {
    s += ` Thế cờ vốn đã khó; ăn ${m.piece} là cách giữ trận, ${r.vn} bỏ lỡ cơ hội đó.`;
  }
  const line = p.line_vn.slice(0, 8).join(" ");
  if (p.outcome) s += ` Diễn biến ${line}: ${p.outcome}.`;
  else if (p.leaf && p.leaf.length) s += ` Diễn biến ${line}; khi đó ${join(p.leaf)}.`;
  else if (p.sacrifice) s += ` Diễn biến ${line}: ${opp} sẵn sàng trả lại ${p.sacrifice} để giữ thế công, vẫn khoảng ${pct(p.e)}% cơ hội.`;
  else s += ` Diễn biến: ${line}, ${opp} khoảng ${pct(p.e)}% cơ hội.`;
  paras.push(s);

  const bt = v.better;
  if (bt) {
    s = `Còn nếu ${me} đi ${v.best_vn}` + (bt.facts.length ? ` (${join(bt.facts)})` : "");
    const bth = bt.threat;
    if (bth && (bth.outcome.net >= 1 || bth.outcome.mate_in)) s += `, dọa ${threatPhrase(bth, after1(bth.text, me))}`;
    if (bt.reply_vn) s += bt.forced ? ` thì ${opp} gần như buộc phải đáp ${bt.reply_vn}.` : ` thì cách đáp tốt nhất của ${opp} là ${bt.reply_vn}.`;
    else s += ".";
    const fx = bt.fix;
    if (fx) {  // what the better move fixes, said of its own position (no moves borrowed from the played line)
      s += fx.protectors && fx.protectors.length ? ` ${fx.guard} đứng ở chỗ có ${join(fx.protectors)} bảo vệ nên ${fx.defender} rảnh tay giữ ${fx.taken}.`
        : ` ${fx.defender} không còn phải gánh hai việc, giữ được ${fx.taken}.`;
    }
    if (bt.alt) s += ` Nếu ${opp} ${bt.alt.reason} ${bt.alt.vn} thì sau ${bt.alt.ref_vn.join(" ")}, ${bt.alt.outcome}.`;
    s += ` Diễn biến ${bt.line_vn.join(" ")}`;
    if (bt.outcome) s += `: ${bt.outcome}`;
    else if (bt.leaf && bt.leaf.length) s += `; khi đó ${join(bt.leaf)}`;
    s += `. ${me} giữ khoảng ${pct(bt.e)}% cơ hội, so với ${pct(v.played_e)}% sau ${r.vn}.`;
    paras.push(s);
  }
  if (v.best_line_vn && !bt) paras.push(`Máy tính đề nghị: ${v.best_line_vn.join(" ")}.`);
  return paras;
}

export function render(r) {
  const me = r.side, opp = me === "Đỏ" ? "Đen" : "Đỏ", paras = [], v = r.verdict;
  if (v) paras.push(...renderVerdict(r, v, me, opp));

  let s = `${me} đi ${r.vn}` + (r.facts.length ? `: ${join(r.facts)}.` : ".");
  let th = r.threat;
  if (v) { s = null; th = null; }
  if (th && !(th.outcome.net >= 1 || th.outcome.mate_in) && (th.outcome.gained.length || th.gain < 0.2)) th = null;  // an even exchange is no threat
  if (th) {
    const what = after1(th.text, me) || `hơn hẳn (thêm ${pct(th.gain)}% cơ hội)`;
    s += ` Nước này tạo đe dọa: nếu ${opp} không đối phó, ${me} sẽ đi ${threatPhrase(th, what).replace(" để ", " và ")}.`;
    if (r.why_not) s += " " + whyNotText(r.why_not, me, opp, r.vn);
  }
  const offers = r.offers || [];
  if (offers.length && s) {
    const kind = offers[0].piece.split(" ")[0];
    s = s.replace(`, để ${kind} ở chỗ có thể bị bắt`, "").replace(`: để ${kind} ở chỗ có thể bị bắt`, "");
  }
  if (s) paras.push(s);
  for (const off of offers) {
    const o = off.outcome, head = r.cls === "brilliant" ? "bỏ" : "để";
    s = `${me} ${head} ${off.piece}: nếu ${opp} ăn bằng ${off.take_vn}, ${me} đi ${off.line_vn.slice(0, 4).join(" ")}`;
    const total = o.net - off.value;  // counting the offered piece itself
    if (o.mate_in) s += ` và chiếu hết sau ${o.mate_in} nước.`;
    else if (total >= 1) s += `, ăn lại ${piecesText(o.gained)} và rốt cuộc lời ${g(total)} điểm vật chất.`;
    else if (total > -2 && o.gained.length) s += `, ăn lại được ${piecesText(o.gained)} nên chỉ là đổi quân.`;
    else if (off.e >= 0.6) s += `; ${opp} hơn quân nhưng ${me} vẫn có khoảng ${pct(off.e)}% cơ hội${off.leaf && off.leaf.length ? ": " + join(off.leaf) : ""}.`;
    else s += ` (${me} khoảng ${pct(off.e)}% cơ hội).`;
    paras.push(s);
  }

  const rp = v ? null : r.reply;
  if (rp) {
    if (rp.n_legal === 1) s = `${opp} chỉ còn một nước hợp lệ là ${rp.best_vn}.`;
    else if (rp.forced) s = `${opp} gần như buộc phải đi ${rp.best_vn}; các nước khác đều kém hẳn.`;
    else s = `Cách đáp tốt nhất của ${opp} là ${rp.best_vn}.`;
    for (const alt of rp.alts) {
      const o = outcomeText(alt.outcome, opp), ao = alt.outcome;
      const reason = { "ăn quân": "tham ăn quân bằng", "chiếu": "chiếu bằng" }[alt.why] || "đi";
      const drop = `${opp} mất khoảng ${pct(alt.drop)}% cơ hội`;
      let tail;
      if (o && ao.net >= 1 && !ao.mate_in) tail = `, ${opp} tuy ${after1(o, opp)} nhưng thế cờ xấu đi rõ (${drop})`;
      else if (o && (Math.abs(ao.net) >= 1 || ao.mate_in || ao.mated_in)) tail = `, ${o}`;
      else if (o) tail = `, ${o} nhưng thế cờ xấu đi rõ (${drop})`;
      else tail = `, ${drop}`;
      s += ` Nếu ${opp} ${reason} ${alt.vn} thì sau ${alt.refutation_vn.slice(1, 4).join(" ")}${tail}.`;
    }
    paras.push(s);
  }

  const rp2 = v ? null : r.reply2;
  if (rp2 && r.main_vn.length >= 3) {
    const strong = rp2.alts.filter(a => a.outcome.net >= 1 || a.outcome.mate_in || a.outcome.mated_in);
    if (rp2.forced || strong.length) {
      s = `Sau ${r.main_vn.slice(1, 3).join(" ")}, ${opp} ` + (rp2.forced ? "lại gần như buộc phải đi " : "nên đi ") + rp2.best_vn + ".";
      for (const alt of strong) s += ` Nếu ${alt.vn} thì ${outcomeText(alt.outcome, opp)}.`;
      paras.push(s);
    }
  }

  const lf = v ? null : r.leaf;
  if (lf) {
    const imp = lf.important.map(p => p.text);
    s = `Diễn biến chính: ${r.main_vn.join(" ")}.`;
    if (imp.length) s += " Khi đó: " + join(imp) + ".";
    if (lf.e != null) s += ` ${me} có khoảng ${pct(lf.e)}% cơ hội (điểm kỳ vọng).`;
    paras.push(s);
  }

  const bt = r.better;
  if (bt) {
    s = `Nước tốt hơn là ${bt.vn}` + (bt.facts.length ? `: ${join(bt.facts)}` : "");
    if (bt.threat && bt.threat.text && bt.threat.text.startsWith(me)) s += `, đe dọa ${after1(bt.threat.text, me)}`;
    if (bt.e != null && r.played_e != null) s += ` (giữ khoảng ${pct(bt.e)}% cơ hội, so với ${pct(r.played_e)}% sau nước đã đi)`;
    s += ".";
    if (bt.line_vn) s += ` Máy tính tiếp: ${bt.line_vn.join(" ")}.`;
    const pu = r.punish;
    if (pu) {
      const o = outcomeText(pu.outcome, opp);
      if (o) s += ` Sau ${r.vn}, ${opp} có ${pu.vn.slice(0, 4).join(" ")} và ${o}.`;
    }
    paras.push(s);
  }
  return paras;
}
