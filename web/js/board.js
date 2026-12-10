// Xiangqi rules: FEN, legality, attacks. Port of wisdom/analyzer/xqboard.py (same square numbering:
// sq = row * 9 + col, row 0 = Black's back rank, col 0 = file a).

export const START_FEN = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1";

const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
// horse: [leg dr, leg dc, dest dr, dest dc]
const HORSE = [];
for (const [lr, lc] of ORTHO) for (const s of [-1, 1])
  HORSE.push([lr, lc, lr * 2 + (lr === 0 ? s : 0), lc * 2 + (lc === 0 ? s : 0)]);

export const sqName = sq => String.fromCharCode(97 + (sq % 9)) + (9 - Math.floor(sq / 9));
export const nameSq = s => (9 - +s[1]) * 9 + (s.charCodeAt(0) - 97);
export const uciToFt = m => [nameSq(m.slice(0, 2)), nameSq(m.slice(2, 4))];
export const ftToUci = (f, t) => sqName(f) + sqName(t);
export const isRed = p => p === p.toUpperCase();
const inPalace = (r, c, red) => c >= 3 && c <= 5 && (red ? r >= 7 && r <= 9 : r >= 0 && r <= 2);
const sign = x => (x > 0) - (x < 0);

export class Board {
  constructor(fen = START_FEN) {
    this.sq = new Array(90).fill(null);
    if (fen === null) return;
    const parts = fen.trim().split(/\s+/);
    let r = 0, c = 0;
    for (const ch of parts[0]) {
      if (ch === "/") { r++; c = 0; }
      else if (ch >= "0" && ch <= "9") c += +ch;
      else this.sq[r * 9 + c++] = ch;
    }
    this.red = parts.length < 2 || parts[1] === "w" || parts[1] === "r";
  }

  copy() { const b = new Board(null); b.sq = this.sq.slice(); b.red = this.red; return b; }

  fen(counters = true) {
    const rows = [];
    for (let r = 0; r < 10; r++) {
      let s = "", e = 0;
      for (let c = 0; c < 9; c++) {
        const p = this.sq[r * 9 + c];
        if (p === null) e++; else { s += (e ? e : "") + p; e = 0; }
      }
      rows.push(s + (e ? e : ""));
    }
    const f = rows.join("/") + (this.red ? " w" : " b");
    return counters ? f + " - - 0 1" : f;
  }

  own(p, red) { return p !== null && isRed(p) === red; }

  pseudoOk(f, t) {
    const p = this.sq[f];
    if (p === null || isRed(p) !== this.red || f === t) return false;
    if (this.own(this.sq[t], this.red)) return false;
    const fr = Math.floor(f / 9), fc = f % 9, tr = Math.floor(t / 9), tc = t % 9;
    const dr = tr - fr, dc = tc - fc, k = p.toUpperCase(), red = this.red;
    const adr = Math.abs(dr), adc = Math.abs(dc);
    switch (k) {
      case "K": return adr + adc === 1 && inPalace(tr, tc, red);
      case "A": return adr === 1 && adc === 1 && inPalace(tr, tc, red);
      case "B": return adr === 2 && adc === 2 && this.sq[(fr + dr / 2) * 9 + fc + dc / 2] === null && (red ? tr >= 5 : tr <= 4);
      case "N": {
        let leg;
        if (adr === 2 && adc === 1) leg = (fr + dr / 2) * 9 + fc;
        else if (adr === 1 && adc === 2) leg = fr * 9 + fc + dc / 2;
        else return false;
        return this.sq[leg] === null;
      }
      case "P": {
        const fwd = red ? -1 : 1, crossed = red ? fr <= 4 : fr >= 5;
        return (dr === fwd && dc === 0) || (crossed && dr === 0 && adc === 1);
      }
      case "R": case "C": {
        if (dr && dc) return false;
        const n = this.between(f, t);
        if (k === "R") return n === 0;
        return this.sq[t] === null ? n === 0 : n === 1;
      }
    }
    return false;
  }

  between(f, t) {
    const fr = Math.floor(f / 9), fc = f % 9, tr = Math.floor(t / 9), tc = t % 9;
    const sr = sign(tr - fr), sc = sign(tc - fc);
    let n = 0, r = fr + sr, c = fc + sc;
    while (r !== tr || c !== tc) { if (this.sq[r * 9 + c] !== null) n++; r += sr; c += sc; }
    return n;
  }

  kingSq(red) {
    const k = red ? "K" : "k";
    for (let r = red ? 7 : 0; r <= (red ? 9 : 2); r++)
      for (let c = 3; c <= 5; c++) if (this.sq[r * 9 + c] === k) return r * 9 + c;
    return null;
  }

  // Is square `target` attacked by side `byRed`? (Includes the flying-general rule.)
  attacked(target, byRed) {
    const tr = Math.floor(target / 9), tc = target % 9, sq = this.sq;
    for (const [dr, dc] of ORTHO) {
      let r = tr + dr, c = tc + dc, screens = 0;
      while (r >= 0 && r < 10 && c >= 0 && c < 9) {
        const p = sq[r * 9 + c];
        if (p !== null) {
          if (isRed(p) === byRed) {
            const u = p.toUpperCase();
            if (screens === 0 && (u === "R" || (u === "K" && dc === 0 && target === this.kingSq(!byRed)))) return true;
            if (screens === 1 && u === "C") return true;
          }
          if (++screens > 1) break;
        }
        r += dr; c += dc;
      }
    }
    const N = byRed ? "N" : "n";
    for (const [lr, lc, jr, jc] of HORSE) {
      const ar = tr - jr, ac = tc - jc;
      if (ar >= 0 && ar < 10 && ac >= 0 && ac < 9 && sq[ar * 9 + ac] === N && sq[(ar + lr) * 9 + ac + lc] === null) return true;
    }
    const P = byRed ? "P" : "p", fwd = byRed ? -1 : 1, r = tr - fwd;
    if (r >= 0 && r < 10 && sq[r * 9 + tc] === P) return true;
    const crossed = byRed ? tr <= 4 : tr >= 5;
    for (const dc of [-1, 1]) {
      const c = tc + dc;
      if (c >= 0 && c < 9 && crossed && sq[tr * 9 + c] === P) return true;
    }
    const K = byRed ? "K" : "k";
    for (const [dr, dc] of ORTHO) {
      const r2 = tr + dr, c2 = tc + dc;
      if (r2 >= 0 && r2 < 10 && c2 >= 0 && c2 < 9 && sq[r2 * 9 + c2] === K) return true;
    }
    return false;
  }

  inCheck(red) { const k = this.kingSq(red); return k === null || this.attacked(k, !red); }

  push(f, t) { const cap = this.sq[t]; this.sq[t] = this.sq[f]; this.sq[f] = null; this.red = !this.red; return cap; }
  pop(f, t, cap) { this.red = !this.red; this.sq[f] = this.sq[t]; this.sq[t] = cap; }

  legal(f, t) {
    if (!this.pseudoOk(f, t)) return false;
    const mover = this.red, cap = this.push(f, t), ok = !this.inCheck(mover);
    this.pop(f, t, cap);
    return ok;
  }

  legalMoves() {
    const out = [];
    for (let f = 0; f < 90; f++) {
      const p = this.sq[f];
      if (p === null || isRed(p) !== this.red) continue;
      for (let t = 0; t < 90; t++) if (this.legal(f, t)) out.push([f, t]);
    }
    return out;
  }
}

export function perft(b, depth) {
  if (depth === 0) return 1;
  let n = 0;
  for (const [f, t] of b.legalMoves()) { const cap = b.push(f, t); n += perft(b, depth - 1); b.pop(f, t, cap); }
  return n;
}
