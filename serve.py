#!/usr/bin/env python3
"""Serve the site locally the way GitHub Pages does: /x serves x, else x.html,
a directory without a trailing slash gets a 301, a directory serves index.html,
anything else is 404.html with status 404. Usage: python3 serve.py [port]"""
import http.server
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent


class Handler(http.server.SimpleHTTPRequestHandler):
    root = ROOT

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(self.root), **kwargs)

    def do_GET(self):
        parts = urlsplit(self.path)
        rel = unquote(parts.path).lstrip('/')
        target = (self.root / rel).resolve()
        if target != self.root and self.root not in target.parents:
            return self.send_error(404)
        if target.is_dir():
            if not parts.path.endswith('/'):
                self.send_response(301)
                self.send_header('Location', parts.path + '/')
                self.end_headers()
                return
            if (target / 'index.html').is_file():
                return super().do_GET()
        elif target.is_file():
            return super().do_GET()
        elif not parts.path.endswith('/') and target.with_name(target.name + '.html').is_file():
            self.path = '/' + rel + '.html'
            return super().do_GET()
        body = (self.root / '404.html').read_bytes()
        self.send_response(404)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
