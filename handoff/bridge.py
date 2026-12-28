from http.client import HTTPConnection
import argparse
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import PurePosixPath
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Thread

import bookings
from server import Web, make_server
import shutil
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent
BOOKING = '/__booking'
CLIENT = '/__booking-bridge.js'
WATCH_PAGE = '/watch.html'
WATCH_ASSETS = {'/watch-gallery.js', '/visual-draft.css'}
WATCH_TEST_QUERY = 'local_player_check=1'
VISUAL_PAGES = {'/', '/index.html', '/watch.html', '/shows.html', '/band.html'}
VISUAL_ASSETS = {'.js', '.css', '.jpg', '.jpeg', '.png', '.webp', '.ico', '.svg', '.mp4', '.mp3', '.m4a', '.woff', '.woff2'}
BOOKING_PATHS = {'/', '/logo.jpg', '/site.css', '/live.js', '/shared.js', '/art.js',
                 '/media.js', '/site.js', '/sunset.js', '/promo-poster.jpg', '/hero-poster.jpg',
                 '/mock_sign.js', '/hero.mp4', '/promo.mp4', '/cover.jpg', '/MO.mp3', '/version', '/api/schedule'}
CLIENT_JS = "const entryPoints = Array.from(document.querySelectorAll('[data-booking-bridge]'));\nconst panel = document.querySelector('#booking-bridge-panel');\nconst frame = panel.querySelector('iframe');\nlet revision = 0;\nfunction displayAvailability(enabled) {\n  for (const control of entryPoints) {\n    const label = control.querySelector('#band-booking-label') || control;\n    label.textContent = enabled ? 'Booking' : 'Booking unavailable';\n    if (control.tagName === 'BUTTON') control.disabled = !enabled;\n    else {\n      if (enabled) control.href = '/__booking/?booking';\n      else control.removeAttribute('href');\n      control.setAttribute('aria-disabled', String(!enabled));\n    }\n  }\n}\nasync function refreshIntake() {\n  const current = ++revision;\n  let enabled = false;\n  try {\n    const result = await fetch('/__booking/api/schedule', {cache:'no-store', signal:AbortSignal.timeout(2500)});\n    enabled = result.ok && (await result.json()).acceptingInquiries === true;\n  } catch {}\n  if (current !== revision) return false;\n  displayAvailability(enabled);\n  return enabled;\n}\nfor (const control of entryPoints) {\n  control.addEventListener('click', async event => {\n    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;\n    event.preventDefault();\n    if (!await refreshIntake() || panel.open) return;\n    frame.src = '/__booking/?booking';\n    panel.showModal();\n    panel.addEventListener('close', () => {\n      frame.removeAttribute('src');\n      control.focus();\n    }, {once:true});\n  });\n}\nrefreshIntake();\nwindow.addEventListener('focus', refreshIntake);\nsetInterval(() => { if (!document.hidden) refreshIntake(); }, 3000);\n"
PANEL = """<dialog id="booking-bridge-panel" aria-label="Simulated booking preview"
 style="width:min(800px,calc(100vw - 24px));max-width:none;padding:12px;box-sizing:border-box;background:#171411;color:white;border:1px solid #946331">
 <form method="dialog" style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px">
  <strong>Demo only · Synthetic records may be saved locally. No real inquiry, email, signature, agreement or public show is created.</strong>
  <button type="submit" autofocus style="padding:5px 10px;color:#171411;background:#fff">Close preview</button>
 </form>
 <iframe title="Existing simulated inquiry form" style="display:block;width:100%;height:72vh;border:0"></iframe>
</dialog><script src="/__booking-bridge.js" defer></script>"""

class Bridge(Web):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.path.startswith('/demo-sign/'):
            return super().do_POST()
        if self.path != BOOKING + '/api/inquire':
            return self.send_error(404)
        self.path = '/api/inquire'
        return super().do_POST()

    def do_HEAD(self):
        self.relay()

    def do_GET(self):
        if self.path.startswith('/demo-sign/'):
            return super().do_GET()
        self.relay()

    def relay(self):
        if self.headers.get('Host') != f'127.0.0.1:{self.server.server_port}':
            return self.send_error(403)
        target = urlsplit(self.path)
        path = target.path
        if target.scheme or target.netloc or unquote(path) != path or '..' in path.split('/') or '\\' in path:
            return self.send_error(404)
        if path == CLIENT:
            return self.send_bytes(CLIENT_JS.encode(), 'application/javascript; charset=utf-8')
        if path == BOOKING + '/watch':
            self.send_response(302)
            self.send_header('Location', WATCH_PAGE)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        booking = path.startswith(BOOKING + '/')
        watch_asset = path.startswith('/__watch/') and path[len('/__watch'):] in WATCH_ASSETS
        watch = path == WATCH_PAGE
        upstream = path[len(BOOKING):] if booking else path[len('/__watch'):] if watch_asset else path
        if booking:
            if upstream not in BOOKING_PATHS:
                return self.send_error(404)
        elif path not in VISUAL_PAGES and PurePosixPath(path).suffix.lower() not in VISUAL_ASSETS:
            return self.send_error(404)
        transform = (booking and upstream in {'/', '/site.js', '/live.js'}) or path in VISUAL_PAGES
        conn = HTTPConnection('127.0.0.1', self.server.booking_port if booking else self.server.watch_port if watch or watch_asset else self.server.visual_port,
                              timeout=15)
        headers = {'Accept-Encoding':'identity'}
        if not transform and self.headers.get('Range'):
            headers['Range'] = self.headers['Range']
        try:
            conn.request('GET' if transform else self.command,
                         upstream + ('?' + target.query if target.query else ''), headers=headers)
            response = conn.getresponse()
        except OSError:
            conn.close()
            return self.send_error(502, 'Local preview upstream unavailable')
        try:
            if 300 <= response.status < 400:
                return self.send_error(502, 'Local preview redirect was not followed')
            if transform and response.status == 200:
                body = response.read().decode('utf-8')
                if not booking:
                    if watch:
                        for asset in WATCH_ASSETS:
                            body = body.replace('="' + asset + '?', '="/__watch' + asset + '?')
                        if target.query == WATCH_TEST_QUERY:
                            body = body.replace('</body>', '<p>Local player check: external frames blocked.</p></body>')
                    body = body.replace('href="/#booking-status"', 'data-booking-bridge aria-disabled="true"')
                    body = body.replace('data-booking-bridge aria-disabled="true">Booking<',
                                        'data-booking-bridge aria-disabled="true">Booking unavailable<')
                    body = body.replace('id="booking-status" disabled', 'id="booking-status" data-booking-bridge disabled')
                    body = re.sub(r'</body\s*>', PANEL + '</body>', body, count=1, flags=re.I)
                elif upstream == '/':
                    body = re.sub(r'((?:src|href)=["\'])/(?!/)', r'\1' + BOOKING + '/', body)
                else:
                    body = body.replace("'/api/", "'" + BOOKING + "/api/").replace("'/version'", "'" + BOOKING + "/version'")
                return self.send_bytes(body.encode(), response.getheader('Content-Type'), response,
                                       watch_check=target.query if watch else None)
            self.send_response(response.status)
            for key in ('Content-Type','Content-Length','Content-Range','Accept-Ranges','Content-Security-Policy',
                        'X-Content-Type-Options','Referrer-Policy','Cross-Origin-Resource-Policy'):
                if response.getheader(key):
                    self.send_header(key, response.getheader(key))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            if self.command != 'HEAD':
                shutil.copyfileobj(response, self.wfile, length=65536)
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            conn.close()

    def send_bytes(self, body, content_type, upstream=None, *, watch_check=None):
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        if upstream:
            for key in ('Content-Security-Policy','Referrer-Policy','Cross-Origin-Resource-Policy','X-Content-Type-Options',
                        'X-Frame-Options','Permissions-Policy'):
                value = upstream.getheader(key)
                if value and key == 'Content-Security-Policy' and watch_check is not None:
                    value = value.replace("connect-src 'none'",
                                          f"connect-src http://127.0.0.1:{self.server.server_port}/__booking/api/schedule")
                    if watch_check == WATCH_TEST_QUERY:
                        value = value.replace("frame-src 'self' https://www.youtube.com/embed/", "frame-src 'self'")
                        value = value.replace("media-src 'self'", "media-src 'none'")
                if value:
                    self.send_header(key, value)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

class Visual(SimpleHTTPRequestHandler):
    """Serve the local visual overlay with the tracked public tree as fallback."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT.parent/'public'), **kwargs)

    def translate_path(self, path):
        base = Path(super().translate_path(path))
        rel = base.relative_to(ROOT.parent/'public')
        if not rel.parts:
            rel = Path('index.html')
        for directory in self.server.overlays:
            candidate = directory/rel
            if candidate.is_file():
                return str(candidate)
        return str(base)

    def list_directory(self, path):
        self.send_error(404)

    def log_message(self, *args):
        pass

    def end_headers(self):
        if self.server.watch:
            for line in (ROOT/'watch'/'_headers').read_text(encoding='utf-8').splitlines():
                if line.startswith('  ') and ': ' in line:
                    name, value = line.strip().split(': ', 1)
                    if name == 'Content-Security-Policy' and urlsplit(self.path).path == '/watch.html':
                        value = value.replace("frame-src 'self'", "frame-src 'self' https://www.youtube.com/embed/")
                    self.send_header(name, value)
        super().end_headers()


@contextmanager
def launch(port=14516, admin_port=14518):
    with TemporaryDirectory(prefix='brs-handoff-synthetic-') as temp:
        path = Path(temp)/'synthetic.sqlite3'
        bookings.initialize(path, include_show=False)
        with (make_server(path, 0) as backend,
              make_server(path, admin_port, admin=True) as admin,
              ThreadingHTTPServer(('127.0.0.1', 0), Visual) as visual,
              ThreadingHTTPServer(('127.0.0.1', 0), Visual) as watch,
              ThreadingHTTPServer(('127.0.0.1', port), Bridge) as bridge):
            visual.watch, watch.watch = False, True
            visual.overlays = (ROOT/'visual',)
            watch.overlays = (ROOT/'watch', ROOT/'visual')
            bridge.booking_port = backend.server_port
            bridge.visual_port = visual.server_port
            bridge.watch_port = watch.server_port
            bridge.combined = True
            admin.signing_origin = f'http://127.0.0.1:{bridge.server_port}'
            bridge.admin = False
            bridge.db = path
            servers = (backend, admin, visual, watch, bridge)
            threads = [Thread(target=server.serve_forever, daemon=True) for server in servers]
            for thread in threads:
                thread.start()
            try:
                yield bridge, admin
            finally:
                for server in servers:
                    server.shutdown()
                for thread in threads:
                    thread.join()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Local synthetic Watch and booking review')
    parser.add_argument('--port', type=int, default=14516)
    parser.add_argument('--admin-port', type=int, default=14518)
    args = parser.parse_args()
    try:
        with launch(args.port, args.admin_port) as (bridge, admin):
            print(f'Demo: http://127.0.0.1:{bridge.server_port}/', flush=True)
            print(f'Band Admin: http://127.0.0.1:{admin.server_port}/admin', flush=True)
            print('Synthetic intake starts closed. Press Ctrl+C to stop.', flush=True)
            Event().wait()
    except KeyboardInterrupt:
        pass
