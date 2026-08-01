#!/usr/bin/env python3
# Static server with revalidation — browsers re-check files on every load,
# so CSS/JS updates show up on plain refresh (no stale-cache surprises).
import http.server
import sys

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8788
print(f'Felt Coach → http://localhost:{port}')
http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
