from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import os

os.chdir(Path(__file__).resolve().parent / 'public')
headers = [line.strip().split(': ', 1) for line in Path('_headers').read_text().splitlines()
           if line.startswith('  ') and ': ' in line]

class Preview(SimpleHTTPRequestHandler):
    def end_headers(self):
        for name, value in headers:
            if name == 'Content-Security-Policy' and urlsplit(self.path).path == '/watch.html':
                value = value.replace("frame-src 'self'", "frame-src 'self' https://www.youtube.com/embed/")
            self.send_header(name, value)
        super().end_headers()

ThreadingHTTPServer(('127.0.0.1', 14394), Preview).serve_forever()
