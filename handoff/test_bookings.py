import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import bookings


class BookingTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Path(tmp.name)/'tests.sqlite3'
        bookings.initialize(self.db,include_show=False)
        bookings.configure(self.db, {'acceptingInquiries': True})
        self.day = (bookings.today()+timedelta(days=15)).isoformat()
        self.booking = dict(day=self.day,kind='Festival',venue='Test concert',city='Test, IN',
                            name='Test Local',email='test@example.com',notes='Private',time='20:30')

    def schedule(self):
        return bookings.schedule(self.db)

    def records(self):
        return bookings.schedule(self.db, True)['records']

    def post(self, route, **kw):
        return bookings.save(self.db,'/api/'+route,kw)

    def test_public_rules_and_persistence(self):
        self.post('inquire',**self.booking,status='Confirmed',listed=True)
        bookings.initialize(self.db)
        row,=self.records()
        self.assertEqual((row['status'], row['notes'], row['listed']),('New','',0))
        self.assertFalse(self.schedule()['unavailable'])
        self.post('record',**dict(self.booking,status='Confirmed',listed=False))
        self.assertEqual(self.schedule()['shows'],[])
        self.assertEqual(self.schedule()['unavailable'],[self.day])
        self.post('record',**dict(self.records()[0],listed=True,notes='confidential'))
        show,=self.schedule()['shows']
        self.assertEqual(show['venue'],self.booking['venue'])
        self.assertTrue(set(show).isdisjoint(('name','email','phone','details','notes','budget')))
        with self.assertRaises(bookings.Problem):
            self.post('inquire',**self.booking)
        self.post('record',**dict(self.records()[0],status='Cancelled'))
        self.assertFalse(self.schedule()['shows'] or self.schedule()['unavailable'])

    def test_block_edit_and_release(self):
        self.post('record',day=self.day,status='Blocked')
        row=self.records()[0]
        with self.assertRaises(bookings.Problem):
            self.post('record',**self.booking,status='On hold')
        with self.assertRaises(bookings.Problem):
            self.post('inquire',**self.booking)
        self.post('record',**dict(row,day=bookings.today().isoformat()))
        self.assertNotIn(self.day,self.schedule()['unavailable'])
        with self.assertRaises(bookings.Problem):
            self.post('remove',**row)
        self.post('remove',**self.records()[0])
        self.assertFalse(self.schedule()['unavailable'])

    def test_parallel_reservations(self):
        def hold(i):
            try:
                self.post('record',**self.booking,status='On hold')
                return 200
            except bookings.Problem as e:
                return e.code
        with ThreadPoolExecutor(3) as pool:
            self.assertEqual(sorted(pool.map(hold,range(3))),[200,409,409])

    def test_validation(self):
        for bad in [dict(day='2026-02-30'),dict(day=(bookings.today()-timedelta(days=1)).isoformat()),
                    dict(email='x@'),dict(venue=' '),dict(kind='xyz'),dict(name='x'*1000),dict(time='27:02')]:
            with self.assertRaises(bookings.Problem):
                self.post('inquire',**(self.booking|bad))
        with self.assertRaises(bookings.Problem):
            self.post('record',**self.booking,source='javascript:alert(1)',status='Confirmed')
        self.assertEqual(self.records(),[])

    def test_initial_listing(self):
        db=self.db.with_name('first_run.sqlite3')
        bookings.initialize(db)
        bookings.initialize(db)
        with closing(sqlite3.connect(db)) as c:
            c.row_factory=sqlite3.Row
            row,=c.execute('SELECT * FROM bookings')
            self.assertEqual(row['venue'],'The Man Cave')
            self.assertEqual(row['status'],'Confirmed')
            self.assertEqual(bookings.public_show(row)['utc'],'20261228T010000Z')
            self.assertEqual(row['source'],'https://www.facebook.com/events/29669974636001763/')
        bookings.save(db,'/api/remove',dict(row))
        bookings.initialize(db)
        self.assertEqual(bookings.schedule(db,True)['records'],[])

    def inquiry(self):
        return dict(self.booking, eventName='Sample festival', setLength='90 minutes',
                    paAndLights='No', phone='260-555-0100', requestId=str(uuid4()),
                    budget='$500', details='Synthetic <event> & details')

    def overviews(self):
        with bookings.connect(self.db) as conn:
            return [dict(row) for row in conn.execute('SELECT * FROM inquiry_overviews')]

    def test_inquiry_overview_and_concurrent_retry(self):
        inquiry = self.inquiry()
        with ThreadPoolExecutor(2) as pool:
            first, retry = pool.map(lambda _: self.post('inquire', **inquiry), range(2))
        self.assertEqual(first, retry)
        row, = self.records()
        self.assertEqual((row['eventName'], row['setLength'], row['paAndLights']),
                         ('Sample festival', '90 minutes', 'No'))
        overview, = self.overviews()
        self.assertEqual(overview['booking_id'], first['id'])
        self.assertEqual(overview['recipient'], 'badrebelsouls@yahoo.com')
        self.assertEqual(overview['subject'], 'New Bad Rebel Souls booking inquiry')
        self.assertEqual(overview['body'].splitlines(), [
            f"Inquiry: BRS-{first['id']:04d}", 'Event: Sample festival', 'Event type: Festival',
            f'Date: {self.day}', 'Venue: Test concert', 'City and state: Test, IN',
            'Start time (venue local): 20:30', 'Set length: 90 minutes', 'PA and lights provided: No',
            'Requester: Test Local', 'Phone: 260-555-0100', 'Contact email: test@example.com',
            'Budget: $500', 'Event details: Synthetic <event> & details',
        ])
        labels = [line.split(': ', 1)[0] for line in overview['body'].splitlines()]
        self.assertEqual(overview['body_html'].count('<strong>'), len(labels))
        for label in labels:
            self.assertIn(f'<strong>{label}:</strong> ', overview['body_html'])
        self.assertIn('<strong>Phone:</strong> 260-555-0100', overview['body_html'])
        self.assertIn('Synthetic &lt;event&gt; &amp; details', overview['body_html'])
        self.assertNotIn('records', self.schedule())
        bookings.confirm_inquiry(self.db, row)
        self.assertEqual(self.schedule()['shows'], [])
        self.assertEqual(self.post('inquire', **inquiry), first)
        self.assertEqual(self.overviews(), [overview])

    def test_inquiry_failure_leaves_no_booking_or_overview(self):
        inquiry = self.inquiry()
        for change in (dict(paAndLights='Maybe'), dict(phone=' '), dict(setLength=''), dict(requestId='invalid')):
            with self.assertRaises(bookings.Problem):
                self.post('inquire', **(inquiry | change))
        self.assertEqual((self.records(), self.overviews()), ([], []))
        with patch.object(bookings, 'queue_inquiry_overview', side_effect=sqlite3.OperationalError('test failure')):
            with self.assertRaises(sqlite3.OperationalError):
                self.post('inquire', **inquiry)
        self.assertEqual((self.records(), self.overviews()), ([], []))
        self.post('inquire', **inquiry)
        self.assertEqual(len(self.records()), 1)
        self.assertEqual(len(self.overviews()), 1)


if __name__=='__main__':
    unittest.main()
