"""Run with python3 server.py. Only serves the named files on this computer."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import mimetypes
import os
import re
import sqlite3
from urllib.parse import urlsplit

import bookings

ROOT = Path(__file__).resolve().parent
ASSETS = {'/':'index.html', '/logo.jpg':'Bad Rebel Souls logo.jpg','/cover.jpg':'Bad Rebel Souls cover.jpg',
          '/hero-poster.jpg':'hero-poster.jpg','/promo-poster.jpg':'promo-poster.jpg',
          '/live.js':'live.js','/site.css':'site.css','/site.js':'site.js','/watch':'watch.html','/media.js':'media.js','/admin':'admin.html','/admin.js':'admin.js',
          '/phone':'phone.html','/phone.js':'phone.js','/compare':'compare.html','/compare.js':'compare.js','/sunset':'sunset.html','/sunset.js':'sunset.js',
          '/earlier.css':'earlier.css','/admin.css':'admin.css','/shared.js':'shared.js','/art.js':'art.js'}
MEDIA = {'/hero.mp4':('Bad Rebel Souls - Website Background 4K.mp4','video/mp4'),
         '/promo.mp4':('Bad Rebel Souls Promotional Video.mp4','video/mp4'),
         '/MO.mp3':('MO.mp3','audio/mpeg')}


class Web(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, body, mime, code=200):
        self.send_response(code)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('Content-Security-Policy',
                         "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                         "object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'")
        self.end_headers()
        self.wfile.write(body)

    def respond(self, result, code=200):
        self.reply(json.dumps(result).encode(), 'application/json; charset=utf-8', code)

    def local(self):
        host = self.headers.get('Host')
        return (host in (f'127.0.0.1:{self.server.server_port}',f'localhost:{self.server.server_port}')
                and self.headers.get('Origin') in (None, 'http://'+host))

    def stream_media(self, path):
        # Local streaming with seeking and bounded per-request memory.
        name, mime = MEDIA[path]
        file = ROOT/name
        if not file.is_file():
            return self.send_error(404)
        size=file.stat().st_size
        start,end=0,size-1
        requested=self.headers.get('Range')
        if requested:
            match=re.fullmatch(r'bytes=(\d{0,16})-(\d{0,16})',requested)
            if match:
                first,last=match.groups()
                if not first:
                    start=max(0,size-int(last or '0'))
                else:
                    start=int(first)
                    end=min(end,int(last)) if last else end
            if not match or start>end:
                self.send_response(416)
                self.send_header('Content-Range',f'bytes */{size}')
                self.send_header('Content-Length','0')
                self.end_headers()
                return
        self.send_response(206 if requested else 200)
        remaining=end-start+1
        self.send_header('Accept-Ranges','bytes')
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(remaining))
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Cache-Control','private, max-age=3600')
        if requested:
            self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
        self.end_headers()
        if self.command=='HEAD':
            return
        try:
            with file.open('rb') as stream:
                stream.seek(start)
                while remaining:
                    chunk=stream.read(min(remaining,128*1024))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining-=len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass  # A seek or navigation cancelled the read.

    def do_HEAD(self):
        path=urlsplit(self.path).path
        if self.local() and path in MEDIA:
            return self.stream_media(path)
        self.send_error(404)

    def do_GET(self):
        if not self.local():
            return self.respond({'error':'Local requests only.'},403)
        path = urlsplit(self.path).path
        if path in MEDIA:
            return self.stream_media(path)
        if path == '/version':
            latest = max((ROOT/p).stat().st_mtime_ns for p in ASSETS.values() if (ROOT/p).exists())
            return self.reply(str(latest).encode(), 'text/plain')
        if path in ('/api/schedule','/api/admin'):
            try:
                return self.respond(bookings.schedule(self.server.db, path=='/api/admin'))
            except sqlite3.Error:
                return self.respond({'error':'Database unavailable. Please try again.'},503)
        if path in ASSETS and (ROOT/ASSETS[path]).exists():
            file = ROOT/ASSETS[path]
            return self.reply(file.read_bytes(), mimetypes.guess_type(file.name)[0])
        self.send_error(404)

    def do_POST(self):
        if not self.local() or self.headers.get('Sec-Fetch-Site') not in (None,'same-origin'):
            return self.respond({'error':'Local requests only.'},403)
        if self.headers.get_content_type()!='application/json':
            return self.respond({'error':'Expected JSON.'},415)
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0 < length <= 65536:
                raise bookings.Problem('Invalid request size.',413)
            data=json.loads(self.rfile.read(length).decode('utf-8'))
            self.respond(bookings.save(self.server.db,self.path,data))
        except bookings.Problem as exc:
            self.respond({'error':str(exc)},exc.code)
        except (ValueError,RecursionError):
            self.respond({'error':'Invalid data.'},400)
        except sqlite3.Error:
            self.respond({'error':'Database unavailable. Please try again.'},503)


def make_server(path=bookings.DB, port=8731):
    server = ThreadingHTTPServer(('127.0.0.1',port),Web)
    server.db=path
    bookings.initialize(path)
    return server


if __name__ == '__main__':
    os.umask(0o077)
    with make_server() as server:
        print(f'Bad Rebel Souls local draft at http://127.0.0.1:{server.server_port}/')
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
