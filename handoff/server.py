"""Run with python3 server.py. Only serves the named files on this computer."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from pathlib import Path

from html import escape

import json

import mimetypes


import re

import sqlite3


from urllib.parse import urlsplit



import bookings



ROOT = Path(__file__).resolve().parent
BASE = ROOT.parent
ASSET_ALIASES = {'Bad Rebel Souls logo.jpg': BASE/'public'/'logo.jpg',
                 'Bad Rebel Souls cover.jpg': BASE/'public'/'cover.jpg'}


def asset_file(name):
    if name in ASSET_ALIASES:
        return ASSET_ALIASES[name]
    local = ROOT/name
    return local if local.is_file() else BASE/name

ASSETS = {'/':'index.html', '/logo.jpg':'Bad Rebel Souls logo.jpg','/cover.jpg':'Bad Rebel Souls cover.jpg',

          '/hero-poster.jpg':'hero-poster.jpg','/promo-poster.jpg':'promo-poster.jpg',

          '/live.js':'live.js','/site.css':'site.css','/site.js':'site.js','/watch':'watch.html','/media.js':'media.js','/admin':'admin.html','/admin.js':'admin.js',

          '/phone':'phone.html','/phone.js':'phone.js','/compare':'compare.html','/compare.js':'compare.js','/sunset':'sunset.html','/sunset.js':'sunset.js',

          '/earlier.css':'earlier.css','/admin.css':'admin.css','/shared.js':'shared.js','/art.js':'art.js'}

ASSETS['/admin/configuration'] = 'admin.html'
ASSETS['/mock_sign.js'] = 'mock_sign.js'

ADMIN_PAGES = {'/admin', '/admin/configuration', '/admin.js', '/api/admin'}

ADMIN_ACTIONS = {'/api/configuration', '/api/record', '/api/remove',

                 '/api/confirm-inquiry'}

MEDIA = {'/hero.mp4':(BASE/'public'/'hero.mp4','video/mp4'),

         '/promo.mp4':(BASE/'Bad Rebel Souls Promotional Video.mp4','video/mp4'),

         '/MO.mp3':(BASE/'MO.mp3','audio/mpeg')}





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



    def demo_signing(self, path, submit=False):

        if not self.local() or (submit and self.headers.get('Origin') != 'http://'+self.headers.get('Host','')):

            return self.send_error(403)

        match = re.fullmatch(r'/demo-sign/(band|requester)/([0-9a-f-]{36})', path)

        if not match or not bookings.REQUEST_ID.fullmatch(match[2]):

            return self.send_error(404)

        party, token = match.groups()

        try:

            with bookings.connect(self.server.db, write=submit) as conn:

                row = bookings.invitation(conn, party, token)

                if submit:

                    bookings.record_demo_marker(conn, row, party)

                    row = bookings.invitation(conn, party, token)

        except bookings.Problem as exc:

            return self.send_error(exc.code, exc.args[0])

        except sqlite3.Error:

            return self.send_error(503, 'Demo signing is temporarily unavailable')

        sign_state = 'Simulated marker recorded' if row[party+'_signed'] else 'Awaiting simulated marker'

        button = '' if row[party+'_signed'] else (

            '<button class="btn primary" id="demo-marker" type="button">Record my simulated marker</button><p id="marker-error" role="alert"></p>'

        )

        event = ' · '.join(filter(None, (row['event_name'],row['day'],row['venue'],row['city'],row['time'])))

        performance = (row['set_length'] + ' requested. ' if row['set_length'] else '') + '[Performance arrangements unspecified]'

        technical = ('PA and lights response: '+row['pa_and_lights']+'. ' if row['pa_and_lights'] else '') + '[Technical arrangements unspecified]'

        details = [

            ('Event details', event), ('Performance', performance),

            ('Fees, deposit and balance', '[Amounts and payment timing unspecified]'),

            ('Cancellation', '[Cancellation arrangements unspecified]'),

            ('Technical arrangements', technical),

            ('Band signature field', 'Simulated marker recorded' if row['band_signed'] else 'Waiting'),

            ('Requester signature field', 'Simulated marker recorded' if row['requester_signed'] else 'Waiting'),

        ]

        terms = ''.join(f'<dt><strong>{escape(label)}</strong></dt><dd>{escape(text)}</dd>' for label,text in details)

        style = '/__booking/site.css' if getattr(self.server, 'combined', False) else '/site.css'

        script = '/__booking/mock_sign.js' if getattr(self.server, 'combined', False) else '/mock_sign.js'
        html = f'''<!doctype html><html lang="en"><head><meta charset="utf-8">

<meta name="viewport" content="width=device-width, initial-scale=1">

<title>{party.title()} mock signing · Bad Rebel Souls</title><link rel="stylesheet" href="{style}"><script src="{script}" defer></script></head>

<body class="print"><main class="wrap" style="max-width:44rem;padding-block:2rem">

<p class="eyebrow">Bad Rebel Souls · {party.title()} signing view</p>

<h1 style="font-size:clamp(2rem,8vw,3.5rem)">DUMMY / NOT A REAL AGREEMENT</h1>

<p class="helper">Synthetic review only. No real signature, agreement, inquiry, email or public show is created.</p>

<dl class="summary">{terms}</dl>

<p role="status"><strong>{sign_state}</strong> · {row['status']}</p>

{button}<p class="helper">Reload to see a marker recorded by the other party.</p>

</main></body></html>'''

        return self.reply(html.encode(), 'text/html; charset=utf-8')



    def do_GET(self):

        if not self.local():

            return self.respond({'error':'Local requests only.'},403)

        path = urlsplit(self.path).path

        if path.startswith('/demo-sign/'):

            return self.demo_signing(path)

        if path in ADMIN_PAGES and not self.server.admin:

            return self.respond({'error':'Use the local Band Admin listener.'},403)

        if path in MEDIA:

            return self.stream_media(path)

        if path == '/version':

            latest = max(asset_file(p).stat().st_mtime_ns for p in ASSETS.values() if asset_file(p).is_file())

            return self.reply(str(latest).encode(), 'text/plain')

        if path in ('/api/schedule','/api/admin'):

            try:

                data = bookings.schedule(self.server.db, path=='/api/admin')

                if path == '/api/admin':

                    data['signingOrigin'] = getattr(self.server, 'signing_origin', '')

                return self.respond(data)

            except sqlite3.Error:

                return self.respond({'error':'Database unavailable. Please try again.'},503)

        if path in ASSETS:
            file = asset_file(ASSETS[path])
            if file.is_file():
                return self.reply(file.read_bytes(), mimetypes.guess_type(file.name)[0])

        self.send_error(404)



    def do_POST(self):

        if not self.local() or self.headers.get('Sec-Fetch-Site') not in (None,'same-origin'):

            return self.respond({'error':'Local requests only.'},403)

        path = urlsplit(self.path).path

        if path.startswith('/demo-sign/'):

            return self.demo_signing(path, submit=True)

        if path in ADMIN_ACTIONS and (

            not self.server.admin or self.headers.get('Origin') != 'http://'+self.headers.get('Host','')

        ):

            return self.respond({'error':'Use the local Band Admin page.'},403)

        if self.headers.get_content_type()!='application/json':

            return self.respond({'error':'Expected JSON.'},415)

        try:

            length=int(self.headers.get('Content-Length','0'))

            if not 0 < length <= 65536:

                raise bookings.Problem('Invalid request size.',413)

            data=json.loads(self.rfile.read(length).decode('utf-8'))

            if path == '/api/configuration':

                result = bookings.configure(self.server.db, data)

            elif path == '/api/confirm-inquiry':

                result = bookings.confirm_inquiry(self.server.db, data)

            else:

                result = bookings.save(self.server.db, path, data)

            self.respond(result)

        except bookings.Problem as exc:

            self.respond({'error':str(exc)},exc.code)

        except (ValueError,RecursionError):

            self.respond({'error':'Invalid data.'},400)

        except sqlite3.Error:

            self.respond({'error':'Database unavailable. Please try again.'},503)





def make_server(path, port, *, admin=False):

    server = ThreadingHTTPServer(('127.0.0.1',port),Web)

    server.db=path

    server.admin=admin

    return server
