"""Local static server with the headers WebAssembly threads need (cross-origin isolation).
usage: python3 tools/serve.py [port] [--plain]   -> http://localhost:8080"""
import http.server, os, sys
PLAIN = "--plain" in sys.argv
sys.argv = [a for a in sys.argv if a != "--plain"]

class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        if not PLAIN:  # --plain: no isolation headers, like GitHub Pages (coi-serviceworker.js takes over)
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        if self.path.endswith(".js") or self.path.endswith(".html") or self.path == "/":
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

H.extensions_map[".wasm"] = "application/wasm"
H.extensions_map[".js"] = "text/javascript"
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web"))
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
print(f"open http://localhost:{port}", flush=True)
http.server.ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
