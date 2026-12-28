"""HTTP checks against disposable synthetic SQLite and both loopback listeners."""

import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import timedelta
from threading import Event, local
from unittest.mock import patch
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

import bookings
from server import make_server


class WorkflowTest(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.db = Path(work.name) / 'synthetic.sqlite3'
        bookings.initialize(self.db, include_show=False)
        self.public = self.listener(False)
        self.admin = self.listener(True)

    def listener(self, admin):
        server = make_server(self.db, 0, admin=admin)
        thread = Thread(target=server.serve_forever)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        return f'http://127.0.0.1:{server.server_port}'

    def call(self, base, path, body=None, status=200, *, origin=None):
        headers = {'Content-Type': 'application/json', 'Origin': origin or base}
        payload = None if body is None else json.dumps(body).encode()
        req = Request(base + path, payload, headers)
        try:
            with urlopen(req, timeout=5) as response:
                self.assertEqual(response.status, status)
                return json.load(response)
        except HTTPError as error:
            self.assertEqual(error.code, status)
            return json.load(error)

    def signer(self, party, token, *, submit=False, status=200, origin=None):
        request = Request(f'{self.public}/demo-sign/{party}/{token}',
                          data=b'' if submit else None,
                          headers={'Origin': origin or self.public})
        try:
            with urlopen(request, timeout=5) as response:
                self.assertEqual(response.status, status)
                return response.read().decode()
        except HTTPError as error:
            self.assertEqual(error.code, status)
            return error.read().decode()

    def test_intake_and_contract(self):
        form = dict(day=bookings.today().isoformat(), eventName='Synthetic event', kind='Festival',
                    venue='Sample Hall', city='Sample, IN', time='19:00', setLength='90 minutes',
                    paAndLights='Yes', name='Sample Planner', phone='260-555-0100',
                    email='planner@example.com', requestId=str(uuid4()))
        configure = '/api/configuration'
        schedule = lambda: self.call(self.public, '/api/schedule')
        enabled = {'acceptingInquiries': True}
        self.assertFalse(schedule()['acceptingInquiries'])
        self.call(self.public, '/api/admin', status=403)
        self.call(self.public, configure, enabled, 403)
        self.call(self.admin, configure, enabled, 403, origin=self.public)
        self.call(self.public, '/api/inquire', form, 503)
        self.call(self.admin, configure, enabled)
        self.assertTrue(schedule()['acceptingInquiries'])
        bookings.initialize(self.db, include_show=False)
        self.assertTrue(bookings.schedule(self.db)['acceptingInquiries'])
        with bookings.connect(self.db) as conn:
            self.assertTrue(bookings.accepting(conn))
        self.call(self.admin, configure, {'acceptingInquiries': False})
        self.call(self.public, '/api/inquire', form, 503)
        self.assertEqual(self.call(self.admin, '/api/admin')['records'], [])
        self.call(self.admin, configure, enabled)
        receipt = self.call(self.public, '/api/inquire', form)
        self.assertEqual(self.call(self.public, '/api/inquire', form), receipt)
        self.call(self.public, '/api/inquire', dict(form, venue='Changed venue'), 409)

        def record():
            row, = self.call(self.admin, '/api/admin')['records']
            return row

        confirm = '/api/confirm-inquiry'
        row = record()
        self.assertEqual(row['status'], 'New')
        self.call(self.public, confirm, row, 403)
        self.assertIsNone(row['bandInvite'])
        self.signer('band',str(uuid4()),submit=True,status=404)
        self.call(self.admin, '/api/record', dict(row, status='Booked'), 409)
        self.assertEqual(self.call(self.admin, confirm, row)['status'], 'Confirmed')
        invitations = record()
        self.assertNotEqual(invitations['bandInvite'], invitations['requesterInvite'])
        self.assertIn('Band signing view', self.signer('band',invitations['bandInvite']))
        self.assertIn('Requester signing view', self.signer('requester',invitations['requesterInvite']))
        self.signer('requester',invitations['bandInvite'],submit=True,status=404)
        self.signer('band',invitations['bandInvite'],submit=True,status=403,origin=self.admin)
        self.call(self.admin, configure, {'acceptingInquiries': False})
        self.assertIn('Confirmed', self.signer('requester',invitations['requesterInvite'],submit=True))
        partial = record()
        self.assertEqual((partial['bandSigned'], partial['requesterSigned']), (0, 1))
        self.assertIn('Confirmed', self.signer('requester',partial['requesterInvite'],submit=True))
        self.assertEqual(record()['version'], partial['version'])
        self.assertIn('Booked', self.signer('band',partial['bandInvite'],submit=True))
        self.call(self.admin, '/api/remove', record(), 409)
        with bookings.connect(self.db) as conn:
            self.assertEqual(conn.execute('SELECT count(*) FROM demo_contracts').fetchone()[0], 1)
            self.assertEqual(conn.execute('SELECT count(*) FROM inquiry_overviews').fetchone()[0], 1)
        self.assertEqual((record()['status'], record()['listed']), ('Booked', 0))
        bookings.initialize(self.db, include_show=False)
        self.assertEqual((record()['status'], record()['bandSigned'], record()['requesterSigned']), ('Booked', 1, 1))
        self.assertEqual(schedule()['shows'], [])
        self.assertIn(form['day'], schedule()['unavailable'])

    def fixture(self):
        return dict(day=bookings.today().isoformat(), eventName='Sample event', kind='Festival',
                    venue='Sample Hall', city='Sample, IN', time='19:00', setLength='90 minutes',
                    paAndLights='No', name='Sample Planner', phone='260-555-0100',
                    email='planner@example.com', requestId=str(uuid4()))

    def test_simultaneous_signers_merge(self):
        bookings.configure(self.db, {'acceptingInquiries': True})
        self.call(self.public, '/api/inquire', self.fixture())
        row, = self.call(self.admin, '/api/admin')['records']
        self.call(self.admin, '/api/confirm-inquiry', row)
        row, = self.call(self.admin, '/api/admin')['records']
        with ThreadPoolExecutor(2) as pool:
            outputs = list(pool.map(lambda party: self.signer(party,row[party+'Invite'],submit=True),
                                    ('band', 'requester')))
        self.assertTrue(any('Confirmed' in output for output in outputs))
        self.assertTrue(any('Booked' in output for output in outputs))
        saved, = self.call(self.admin, '/api/admin')['records']
        self.assertEqual((saved['bandSigned'], saved['requesterSigned'], saved['version']),
                         (1, 1, row['version'] + 2))
        self.assertIn('Booked', self.signer('band',row['bandInvite'],submit=True))
        self.assertEqual(self.call(self.admin, '/api/admin')['records'][0]['version'], saved['version'])

    def test_reconfirmation_revokes_old_invitation(self):
        bookings.configure(self.db, {'acceptingInquiries': True})
        self.call(self.public, '/api/inquire', self.fixture())
        row, = self.call(self.admin, '/api/admin')['records']
        self.call(self.admin, '/api/confirm-inquiry', row)
        confirmed, = self.call(self.admin, '/api/admin')['records']
        self.call(self.admin, '/api/record', dict(confirmed, status='In review'))
        review, = self.call(self.admin, '/api/admin')['records']
        self.call(self.admin, '/api/confirm-inquiry', review)
        self.signer('band', confirmed['bandInvite'], submit=True, status=404)
        current, = self.call(self.admin, '/api/admin')['records']
        self.assertEqual((current['bandSigned'], current['requesterSigned']), (0, 0))

    def test_close_and_submit_serialize(self):
        bookings.configure(self.db, {'acceptingInquiries': True})
        entered, release = Event(), Event()
        read_accepting = bookings.accepting
        def pause_inside_write(conn):
            entered.set()
            if not release.wait(3):
                raise RuntimeError('Failed to release synthetic submit')
            return read_accepting(conn)
        form = self.fixture()
        with patch.object(bookings, 'accepting', pause_inside_write), ThreadPoolExecutor(2) as pool:
            submit = pool.submit(self.call, self.public, '/api/inquire', form)
            try:
                self.assertTrue(entered.wait(3))
                close = pool.submit(self.call, self.admin, '/api/configuration', {'acceptingInquiries': False})
            finally:
                release.set()
            self.assertIn('id', submit.result())
            self.assertFalse(close.result()['acceptingInquiries'])
        self.call(self.public, '/api/inquire', self.fixture(), 503)
        self.assertEqual(len(self.call(self.admin, '/api/admin')['records']), 1)

    def test_partial_history_survives_remove_and_edit(self):
        for first, second in [('band', 'requester'), ('requester', 'band')]:
            with self.subTest(first=first):
                bookings.configure(self.db, {'acceptingInquiries': True})
                form = self.fixture()
                if first == 'requester':
                    form['day'] = (bookings.today() + timedelta(days=1)).isoformat()
                ref = self.call(self.public, '/api/inquire', form)['id']
                def record():
                    return next(r for r in self.call(self.admin, '/api/admin')['records'] if r['id'] == ref)
                self.call(self.admin, '/api/confirm-inquiry', record())
                confirmed = record()
                self.signer(first, confirmed[first+'Invite'], submit=True)
                partial = record()
                self.assertEqual(partial['status'], 'Confirmed')
                self.call(self.admin, '/api/remove', partial, 409)
                self.call(self.admin, '/api/record', dict(partial,status='In review'), 409)
                self.assertEqual(record(), partial)
                with bookings.connect(self.db) as conn:
                    self.assertIsNotNone(conn.execute('SELECT 1 FROM inquiry_overviews WHERE booking_id=?',
                                                      (ref,)).fetchone())
                self.assertIn('Booked', self.signer(second, confirmed[second+'Invite'], submit=True))

    def test_close_first_rejects_waiting_submit(self):
        bookings.configure(self.db, {'acceptingInquiries': True})
        closed_uncommitted, submit_entered, allow_close_commit = Event(), Event(), Event()
        closing_request = local()
        connect = bookings.connect
        configure = bookings.configure
        save = bookings.save

        @contextmanager
        def fenced_connect(*args, **kwargs):
            with connect(*args, **kwargs) as conn:
                yield conn
                if getattr(closing_request, 'active', False):
                    self.assertFalse(bookings.accepting(conn))
                    closed_uncommitted.set()
                    if not allow_close_commit.wait(3):
                        raise RuntimeError('Test did not release the close transaction')

        def controlled_close(path, body):
            closing_request.active = True
            try:
                return configure(path, body)
            finally:
                closing_request.active = False

        def observe_submit(path, route, body):
            submit_entered.set()
            return save(path, route, body)

        form = self.fixture()
        with (patch.object(bookings, 'connect', fenced_connect),
              patch.object(bookings, 'configure', controlled_close),
              patch.object(bookings, 'save', observe_submit),
              ThreadPoolExecutor(2) as pool):
            closing = pool.submit(self.call, self.admin, '/api/configuration', {'acceptingInquiries': False})
            try:
                self.assertTrue(closed_uncommitted.wait(3))
                submit = pool.submit(self.call, self.public, '/api/inquire', form, 503)
                self.assertTrue(submit_entered.wait(3))
                self.assertFalse(submit.done())
            finally:
                allow_close_commit.set()
            self.assertFalse(closing.result()['acceptingInquiries'])
            self.assertIn('unavailable', submit.result()['error'])
        self.assertEqual(self.call(self.admin, '/api/admin')['records'], [])
        with bookings.connect(self.db) as conn:
            self.assertEqual(conn.execute('SELECT count(*) FROM inquiry_overviews').fetchone()[0], 0)
        self.call(self.admin, '/api/configuration', {'acceptingInquiries': True})
        self.assertIn('id', self.call(self.public, '/api/inquire', form))

    def test_unknown_setting_is_closed(self):
        with bookings.connect(self.db, True) as conn:
            conn.execute('DELETE FROM booking_configuration')
        self.assertFalse(self.call(self.public, '/api/schedule')['acceptingInquiries'])
        self.call(self.public, '/api/inquire', {'day': bookings.today().isoformat()}, 503)
