"""Run Altitude with Python 3.10+ and no additional packages."""
import argparse
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
ENTRY = "flight_simulator.html"


class Handler(SimpleHTTPRequestHandler):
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

    def log_message(self, *_):
        pass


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

