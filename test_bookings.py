import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path

import bookings


class BookingTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Path(tmp.name)/'tests.sqlite3'
        bookings.initialize(self.db,include_show=False)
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
        self.post('record',**dict(row,status='Confirmed',listed=False))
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
        with sqlite3.connect(db) as c:
            c.row_factory=sqlite3.Row
            row,=c.execute('SELECT * FROM bookings')
            self.assertEqual(row['venue'],'The Man Cave')
            self.assertEqual(row['status'],'Confirmed')
            self.assertEqual(bookings.public_show(row)['utc'],'20261228T010000Z')
            self.assertEqual(row['source'],'https://www.facebook.com/events/29669974636001763/')
        bookings.save(db,'/api/remove',dict(row))
        bookings.initialize(db)
        self.assertEqual(bookings.schedule(db,True)['records'],[])


if __name__=='__main__':
    unittest.main()
