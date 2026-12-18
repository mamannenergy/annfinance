"""Serve out/ the way GitHub Pages does: /path -> /path/ redirects, 404.html for unknown paths.

    python3 scripts/tests/serve_static.py out 3100
"""
import http.server
import os
import sys

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else 'out')
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 3100


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, *a):
        pass

    def send_head(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path) and not self.path.split('?')[0].endswith('/'):
            self.send_response(301)
            self.send_header('Location', self.path.split('?')[0] + '/')
            self.end_headers()
            return None
        if os.path.exists(path) and (not os.path.isdir(path) or os.path.exists(os.path.join(path, 'index.html'))):
            return super().send_head()
        f = open(os.path.join(ROOT, '404.html'), 'rb')
        self.send_response(404)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(os.fstat(f.fileno()).st_size))
        self.end_headers()
        return f


http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
