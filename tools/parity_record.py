"""Record Python explanations + every engine call, for the JS parity test.
usage: python3 parity_record.py out.json key:ply [key:ply ...]   (needs the wisdom analyzer server on :8765)"""
import json, sys, urllib.request
sys.path.insert(0, "/home/serenity/wisdom/analyzer")
from engine import Pikafish, find_pikafish
from analysis import classify
from explain import Explainer
from xqboard import Board

class Rec:
    def __init__(self, e): self.e, self.calls = e, {}
    def analyse(self, fen, depth, multipv=None):
        k = f"{fen}|{depth}|{multipv}"
        if k not in self.calls:
            self.calls[k] = self.e.analyse(fen, depth, multipv)
        return self.calls[k]

get = lambda p: json.load(urllib.request.urlopen("http://localhost:8765" + p))
eng = Pikafish(*find_pikafish(), threads=1, hash_mb=128)
rec = Rec(eng)
cases = []
for kp in sys.argv[2:]:
    key, ply = kp.split(":"); ply = int(ply); i = ply - 1
    game = get(f"/api/game/{key}")
    pos = json.load(open(f"/home/serenity/wisdom/analyzer/cache/analysis_{key}_d16.json"))
    best = pos[i]["lines"][0]["move"]
    cls = classify(game, pos)[0][i]["cls"]
    ref = {"best_line": pos[i]["lines"][0], "best_e": pos[i]["e"], "played_e": round(1 - pos[i + 1]["e"], 4),
           "punish_line": pos[i + 1]["lines"][0]}
    eng.new_game()
    ex = Explainer(rec, depth=16)
    res = ex.explain(game["fens"][i], game["moves"][i], best, cls, ref)
    cases.append({"id": kp, "fen": game["fens"][i], "move": game["moves"][i], "best": best, "cls": cls, "ref": ref,
                  "text": res["text"], "lines": res["lines"]})
    print(kp, cls, len(rec.calls), "calls")
json.dump({"calls": rec.calls, "cases": cases}, open(sys.argv[1], "w"), ensure_ascii=False)
