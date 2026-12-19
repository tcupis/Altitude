"""Run Altitude with Python 3.10+ and no additional packages."""
import argparse
import webbrowser
import urllib.request
import re
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
ENTRY = "flight_simulator.html"


class Handler(SimpleHTTPRequestHandler):
    metar_cache = {}
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".pbf": "application/octet-stream",
                      ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".webp": "image/webp"}

    def translate_path(self, path):
        name = unquote(urlsplit(path).path).lstrip("/") or ENTRY
        try:
            resolved = (ROOT / name).resolve()
            if (resolved == ROOT / ENTRY or resolved.is_relative_to(ROOT / "flight-sim")) and resolved.is_file():
                return str(resolved)
        except (OSError, ValueError):
            pass
        return str(ROOT / "flight-sim" / ".no-such-resource")

    def do_GET(self):
        match = re.fullmatch(r"/flight-sim/metar/([A-Za-z0-9]{4})\.TXT", urlsplit(self.path).path)
        if match:
            code = match.group(1).upper()
            if not code.isalpha():
                self.send_error(400); return
            cached = self.metar_cache.get(code)
            if cached and time.monotonic() - cached[0] < 300:
                data = cached[1]
            else:
                url = f"https://tgftp.nws.noaa.gov/data/observations/metar/stations/{code}.TXT"
                try:
                    with urllib.request.urlopen(url, timeout=3) as response:
                        data = response.read(8192)
                    self.metar_cache[code] = (time.monotonic(), data)
                    if len(self.metar_cache) > 64:
                        self.metar_cache.pop(next(iter(self.metar_cache)))
                except Exception:
                    self.send_error(502); return
            self.send_response(200); self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Cache-Control", "no-store"); self.send_header("Content-Length", str(len(data)))
            self.end_headers(); self.wfile.write(data); return
        super().do_GET()

    def log_message(self, *_):
        pass

    def end_headers(self):
        if urlsplit(self.path).path.endswith(".js"):
            self.send_header("X-Altitude-Metar", "1")
        super().end_headers()


class Server(ThreadingHTTPServer):
    # A page opens dozens of connections at once; the default queue of 5 refuses some.
    request_queue_size = 256


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Launch Altitude on localhost")
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    with Server(("127.0.0.1", args.port), Handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/{ENTRY}"
        print(f"Altitude is available at {url}\nPress Ctrl+C to close the server.", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

