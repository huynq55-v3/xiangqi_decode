// Game library: MoonRiver masters games as static files (built by tools/build_db.py) + games the user
// pasted (kept in IndexedDB). Same record shapes the analysis page used with the Python server.
import { START_FEN, Board } from "./board.js";
import { buildGame, parseText } from "./analysis.js";
import { kv } from "./store.js";

let indexP = null;
const loadIndex = () => (indexP ||= fetch("data/index.json").then(r => { if (!r.ok) throw new Error("không tải được kho ván"); return r.json(); }));

const fold = s => (s || "").toLowerCase();
const row = (ix, g) => ({ key: String(g[0]), date: g[1], event: ix.events[g[2]], red: ix.players[g[3]], black: ix.players[g[4]],
  result: g[5], plies: g[6], red_elo: g[7] || null, black_elo: g[8] || null, round: g[9] });

export async function userGames() {
  const keys = await kv.keys("user:");
  const games = (await Promise.all(keys.map(k => kv.get(k)))).filter(Boolean);
  return games.map(g => ({ key: g.key, date: g.meta.date, event: g.meta.event, red: g.meta.red, black: g.meta.black,
    result: g.meta.result, plies: g.moves.length })).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

// q: words that must all appear in red / black / event / date (case-insensitive, like SQL LIKE)
export async function search(q, offset = 0, limit = 50) {
  const ix = await loadIndex();
  const words = fold(q).split(/\s+/).filter(Boolean);
  let rows = ix.games;
  if (words.length) {
    const pl = ix.players.map(fold), ev = ix.events.map(fold);
    rows = rows.filter(g => words.every(w => pl[g[3]].includes(w) || pl[g[4]].includes(w) || ev[g[2]].includes(w) || g[1].includes(w)));
  }
  return { total: rows.length, games: rows.slice(offset, offset + limit).map(g => row(ix, g)),
           user: offset === 0 ? await userGames() : [] };
}

// A random master game (matching q when given), skipping very short games
export async function randomGame(q = "") {
  const ix = await loadIndex();
  const words = fold(q).split(/\s+/).filter(Boolean), pl = ix.players.map(fold), ev = ix.events.map(fold);
  const ok = g => words.every(w => pl[g[3]].includes(w) || pl[g[4]].includes(w) || ev[g[2]].includes(w) || g[1].includes(w));
  let rows = words.length ? ix.games.filter(ok) : ix.games;
  const long = rows.filter(g => g[6] >= 40);
  if (long.length) rows = long;
  return rows.length ? String(rows[Math.floor(Math.random() * rows.length)][0]) : null;
}

const shards = new Map();
export async function getGame(key) {
  if (key.startsWith("u")) return kv.get("user:" + key);
  const id = +key;
  if (!Number.isInteger(id)) return null;
  const n = Math.floor(id / 1000);
  if (!shards.has(n)) shards.set(n, fetch(`data/moves/${n}.json`).then(r => r.json()));
  const rec = (await shards.get(n))[key];
  if (!rec) return null;
  const [fen, moves] = rec.split("|");
  const ix = await loadIndex(), meta = ix.games.find(g => g[0] === id);
  const g = buildGame(fen || START_FEN, moves.match(/.{4}/g) || []);
  const m = row(ix, meta);
  g.key = key;
  g.meta = { date: m.date, event: m.event || "", red: m.red || "Đỏ", black: m.black || "Đen", result: m.result || "*",
             red_elo: m.red_elo, black_elo: m.black_elo, round: m.round };
  return g;
}

export async function importGame(text, red, black) {
  const [fen, moves] = parseText(text);
  try { new Board(fen); } catch (e) { throw new Error("FEN không hợp lệ"); }
  if (!moves.length) throw new Error("không đọc được nước đi nào");
  const g = buildGame(fen, moves);
  if (!g.moves.length) throw new Error(g.error || "nước đi không hợp lệ");
  let h = 0;
  for (const c of fen + moves.join("")) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  g.key = "u" + h.toString(16);
  g.meta = { date: new Date().toISOString().slice(0, 10), event: "Ván tự nhập", red: red || "Đỏ", black: black || "Đen", result: "*" };
  const warning = g.error;
  delete g.error;
  await kv.set("user:" + g.key, g);
  return { key: g.key, warning };
}
