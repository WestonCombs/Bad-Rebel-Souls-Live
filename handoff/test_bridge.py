"""Smoke test the packaged bridge with all local hosts and a fresh database."""

import json
from pathlib import Path
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from bridge import launch


class BridgeTest(unittest.TestCase):
    def test_packaged_routes_and_closed_intake(self):
        with launch(0, 0) as (bridge, admin):
            base = f'http://127.0.0.1:{bridge.server_port}'
            operator = f'http://127.0.0.1:{admin.server_port}'

            def read(path):
                with urlopen(base+path, timeout=4) as response:
                    return response.read().decode(), response.headers

            home, _ = read('/')
            self.assertIn('data-booking-bridge', home)
            self.assertIn('id="booking-status" data-booking-bridge disabled', home)
            watch, headers = read('/watch.html')
            self.assertIn('/__watch/watch-gallery.js?', watch)
            self.assertIn('/__watch/visual-draft.css?', watch)
            self.assertIn('data-embed="unavailable"', watch)
            csp = headers['Content-Security-Policy']
            self.assertIn("frame-src 'self' https://www.youtube.com/embed/", csp)
            self.assertIn(f'connect-src {base}/__booking/api/schedule', csp)
            _, blocked = read('/watch.html?local_player_check=1')
            self.assertNotIn('youtube.com/embed/', blocked['Content-Security-Policy'])
            self.assertIn("media-src 'none'", blocked['Content-Security-Policy'])
            with urlopen(Request(base+'/mo-audio.m4a', method='HEAD'), timeout=4) as media:
                self.assertGreater(int(media.headers['Content-Length']), 0)
            iframe, _ = read('/__booking/?booking')
            self.assertIn('/__booking/site.js', iframe)
            self.assertIn('href="/__booking/watch"', iframe)
            with urlopen(base+'/__booking/watch', timeout=4) as response:
                self.assertEqual(response.status, 200)
                self.assertEqual(response.geturl(), base+'/watch.html')
                self.assertIn(b'data-embed="unavailable"', response.read())
            repo = Path(__file__).resolve().parent.parent
            for route, asset in (
                ('logo.jpg', 'public/logo.jpg'), ('cover.jpg', 'public/cover.jpg'),
                ('hero-poster.jpg', 'hero-poster.jpg'), ('promo-poster.jpg', 'promo-poster.jpg'),
            ):
                with self.subTest(route=route):
                    with urlopen(base+'/__booking/'+route, timeout=4) as response:
                        self.assertEqual(response.status, 200)
                        self.assertEqual(response.headers.get_content_type(), 'image/jpeg')
                        self.assertEqual(response.read(), (repo/asset).read_bytes())
            self.assertIn("'/__booking/api/schedule'", read('/__booking/site.js')[0])
            self.assertFalse(json.loads(read('/__booking/api/schedule')[0])['acceptingInquiries'])

            def post(origin, path, data):
                req = Request(origin+path, json.dumps(data).encode(),
                              {'Content-Type':'application/json', 'Origin':origin})
                with urlopen(req, timeout=4) as response:
                    return json.load(response)

            for enabled in (False, True, False):
                post(operator, '/api/configuration', {'acceptingInquiries': enabled})
                self.assertIs(json.loads(read('/__booking/api/schedule')[0])['acceptingInquiries'], enabled)
            with self.assertRaises(HTTPError) as error:
                post(base, '/__booking/api/inquire', {})
            self.assertEqual(error.exception.code, 503)
            with self.assertRaises(HTTPError) as error:
                post(base, '/__booking/api/configuration', {'acceptingInquiries': True})
            self.assertEqual(error.exception.code, 404)
