"""Split the Pikafish net into parts small enough for static hosts (Cloudflare Pages: 25 MiB per file).
usage: python3 tools/split_net.py [vendor/net/pikafish.nnue]  -> web/engine/net/{manifest.json, part0.bin, ...}"""
import hashlib, json, os, sys
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "vendor", "net", "pikafish.nnue")
out = os.path.join(os.path.dirname(__file__), "..", "web", "engine", "net")
PART = 20 * 1024 * 1024
data = open(src, "rb").read()
os.makedirs(out, exist_ok=True)
for f in os.listdir(out):
    os.remove(os.path.join(out, f))
parts = []
for i in range(0, len(data), PART):
    name = f"part{i // PART}.bin"
    open(os.path.join(out, name), "wb").write(data[i:i + PART])
    parts.append(name)
sha = hashlib.sha256(data).hexdigest()
json.dump({"sha256": sha, "size": len(data), "parts": parts}, open(os.path.join(out, "manifest.json"), "w"))
print(len(data), "bytes ->", parts, sha[:12])
