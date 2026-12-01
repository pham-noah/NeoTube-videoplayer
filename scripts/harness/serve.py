"""Serve the gesture harness at /watch, which is the path the content script only
activates on. One page, one route, no dependencies."""

import http.server
import pathlib
import socketserver

ROOT = pathlib.Path(__file__).parent


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        # /watch is the route the content script activates on; everything else is a
        # plain file next to this script.
        if self.path.startswith("/watch"):
            body = (ROOT / "index.html").read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def log_message(self, *args):
        pass


with socketserver.TCPServer(("127.0.0.1", 8765), Handler) as httpd:
    httpd.serve_forever()
