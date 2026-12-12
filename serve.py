#!/usr/bin/env python3
"""Local static preview that revalidates CSS/JS on every load.

Why this exists: Vercel already serves every file with
`Cache-Control: public, max-age=0, must-revalidate`, so browsers re-check the ETag on
each load and an edited CSS/JS file appears after a normal reload. The pages therefore
use plain `styles.css` / `app.js` URLs, with no `?v=` cache-busting.

Python's built-in `http.server` sends no Cache-Control at all, which makes Chrome cache
CSS/JS heuristically (using Last-Modified) and show stale files after an edit. This
wrapper sends `no-cache`, so the browser revalidates on every load and always gets the
files on disk (and replaces any older cached copy with the current one).

Usage from this folder:  py -3 serve.py [port]     (default 8123)
"""
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class NoStoreHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
    print(f"http://127.0.0.1:{port}/  (Cache-Control: no-cache)", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), NoStoreHandler).serve_forever()
