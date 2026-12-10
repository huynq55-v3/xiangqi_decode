"""Turn the MoonRiver OCGDB SQLite file into static files for the browser (no server needed).

  web/data/index.json        {"players": [...], "events": [...], "games": [[id, date, event, red, black,
                              result, plies, red_elo, black_elo, round], ...]}  newest first
  web/data/moves/<n>.json    {"<id>": "<start fen or ''>|<uci moves concatenated>"}  for id // 1000 == n

usage: python3 tools/build_db.py [path/to/moonrivermasters.ocgdb.db3]
"""
import json, os, sqlite3, sys

DB = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/pawn/data/moonriver/moonrivermasters.ocgdb.db3")
OUT = os.path.join(os.path.dirname(__file__), "..", "web", "data")


def sq_name(sq):
    return f"{chr(97 + sq % 9)}{9 - sq // 9}"


def main_line(blob):
    """OCGDB Moves2 -> main-line uci string; variations (markers 1 = open, 2 = close) skipped."""
    out, depth = [], 0
    blob = blob or b""
    for i in range(0, len(blob) - 1, 2):
        d = blob[i] | blob[i + 1] << 8
        f, t = d & 0x7F, (d >> 7) & 0x7F
        if f == t and f in (1, 2):
            depth += 1 if f == 1 else -1
            continue
        if depth == 0 and f < 90 and t < 90:
            out.append(sq_name(f) + sq_name(t))
    return "".join(out)


con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
players, events = {}, {}
def idx(d, name):
    if name not in d:
        d[name] = len(d)
    return d[name]

rows = con.execute("""SELECT g.ID, g.Date, e.Name, w.Name, b.Name, g.Result, g.PlyCount, g.WhiteElo, g.BlackElo,
                             g.Round, g.FEN, g.Moves2
                      FROM Games g LEFT JOIN Events e ON e.ID = g.EventID
                      LEFT JOIN Players w ON w.ID = g.WhiteID LEFT JOIN Players b ON b.ID = g.BlackID
                      ORDER BY g.Date DESC, g.ID DESC""").fetchall()
games, shards = [], {}
for gid, date, ev, red, black, res, plies, relo, belo, rnd, fen, moves in rows:
    games.append([gid, date or "", idx(events, ev or ""), idx(players, red or "Đỏ"), idx(players, black or "Đen"),
                  res or "*", plies or 0, relo or 0, belo or 0, rnd or ""])
    shards.setdefault(gid // 1000, {})[str(gid)] = f"{fen or ''}|{main_line(moves)}"

os.makedirs(os.path.join(OUT, "moves"), exist_ok=True)
with open(os.path.join(OUT, "index.json"), "w") as f:
    json.dump({"players": list(players), "events": list(events), "games": games}, f, ensure_ascii=False, separators=(",", ":"))
for n, d in shards.items():
    with open(os.path.join(OUT, "moves", f"{n}.json"), "w") as f:
        json.dump(d, f, separators=(",", ":"))
print(len(games), "games,", len(shards), "move shards")
