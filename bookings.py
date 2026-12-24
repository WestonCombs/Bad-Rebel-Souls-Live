"""Local booking records. Dates are Fort Wayne calendar dates and times are venue-local."""
from contextlib import closing, contextmanager
from datetime import date, datetime, timezone
from pathlib import Path
import re
import sqlite3
from zoneinfo import ZoneInfo

DB = Path(__file__).resolve().with_name('bookings.sqlite3')
ZONE = ZoneInfo('America/Indiana/Indianapolis')
ZONES = ['America/New_York','America/Chicago','America/Denver','America/Phoenix','America/Los_Angeles','America/Anchorage','Pacific/Honolulu']
TYPES = ['Club / bar', 'Festival', 'Theater / concert', 'Private party', 'Corporate event', 'Other']
STATUSES = ('New', 'In review', 'On hold', 'Confirmed', 'Declined', 'Cancelled', 'Blocked')
LIMITS = dict(day=10, venue=100, city=100, kind=30, time=5, budget=55,
              name=90, email=254, phone=40, details=2000, notes=3000, status=20, street=140, source=500, zone=40)
EXCLUSIVE = "status IN ('On hold','Confirmed','Blocked')"


class Problem(Exception):
    def __init__(self, message, code=400):
        self.code = code
        super().__init__(message)


def today():
    return datetime.now(ZONE).date()


def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


@contextmanager
def connect(path, write=False):
    with closing(sqlite3.connect(path, timeout=5)) as conn, conn:
        conn.row_factory = sqlite3.Row
        conn.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
        yield conn


def initialize(path=DB, include_show=True):
    with connect(path, True) as conn:
        first_run = not conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='bookings'").fetchone()
        conn.execute('''CREATE TABLE IF NOT EXISTS bookings (
            id INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER DEFAULT 1 NOT NULL,
            created TEXT NOT NULL, updated TEXT NOT NULL,
            day TEXT NOT NULL, venue TEXT NOT NULL, city TEXT DEFAULT '', kind TEXT DEFAULT '',
            time TEXT DEFAULT '', budget TEXT DEFAULT '', name TEXT DEFAULT '', email TEXT DEFAULT '',
            phone TEXT DEFAULT '', details TEXT DEFAULT '', notes TEXT DEFAULT '',
            status TEXT NOT NULL, listed INTEGER NOT NULL DEFAULT 0, street TEXT DEFAULT '',
            source TEXT DEFAULT '', zone TEXT DEFAULT 'America/New_York')''')
        conn.execute(f'''CREATE UNIQUE INDEX IF NOT EXISTS reserved_day
                        ON bookings(day) WHERE {EXCLUSIVE}''')
        if first_run and include_show:
            conn.execute('''INSERT INTO bookings
                (day,venue,city,street,time,status,kind,created,updated,listed,source,notes)
                VALUES(?,?,?,?,?,?,?,?,?,1,?,?)''',
                ('2026-12-27','The Man Cave','Toledo, OH','4743 N Summit St','20:00',
                 'Confirmed','Other',now(),now(),'https://www.facebook.com/events/29669974636001763/',
                 'Announced by Bad Rebel Souls. Address confirmed at https://mancave-jefflamb.com/index.php/where-is-the-man-cave/'))


def public_show(row):
    show = dict(row)
    if row['time']:
        local = datetime.fromisoformat(row['day']+'T'+row['time']).replace(tzinfo=ZoneInfo(row['zone']))
        show['tz'] = local.tzname()
        show['utc'] = local.astimezone(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    return show


def schedule(path, admin=False):
    day = today().isoformat()
    with connect(path) as conn:
        common = dict(today=day, kinds=TYPES)
        if admin:
            rows = conn.execute('SELECT * FROM bookings ORDER BY id DESC')
            return dict(**common, statuses=STATUSES, zones=ZONES, records=[dict(row) for row in rows])
        busy = [r[0] for r in conn.execute(f'''SELECT day FROM bookings
                WHERE day>=? AND {EXCLUSIVE} ORDER BY day''',(day,))]
        # Only explicitly listed show fields are in the public response.
        shows = conn.execute('''SELECT id,day,venue,city,time,street,source,zone FROM bookings
            WHERE day>=? AND status='Confirmed' AND listed=1 ORDER BY day''',(day,))
        return dict(**common, unavailable=busy, shows=[public_show(row) for row in shows])


def validate(body, admin, old):
    fields = {}
    for key, limit in LIMITS.items():
        if not admin and key in ('notes','status','source','street','zone'):
            continue
        val = body.get(key, '')
        if not isinstance(val, str) or len(val)>limit or '\x00' in val:
            raise Problem(f'Check the {key} field (up to {limit} characters).')
        fields[key] = val.strip()
    state = fields['status'] = fields.get('status','New')
    if admin:
        fields['zone'] = fields['zone'] or ZONES[0]
        if fields['zone'] not in ZONES:
            raise Problem('Choose a valid venue time zone.')
        if fields['source'] and not re.fullmatch(r'https://[a-zA-Z0-9.-]+[.][a-zA-Z]{2,}(/[^\s]*)?',fields['source']):
            raise Problem('Use an https link for the official listing.')
    if state not in STATUSES or (old and (old['status']=='Blocked') != (state=='Blocked')):
        raise Problem('Choose a valid status.')
    if fields['kind'] and fields['kind'] not in TYPES:
        raise Problem('Choose a valid event type.')
    if state!='Blocked' and (not fields['city'] or not fields['venue'] or not fields['kind']):
        raise Problem('Enter the venue, city and event type.')
    if not admin and not (fields['name'] and fields['email']):
        raise Problem('Enter your name and email address.')
    if fields['email'] and not re.fullmatch(r'[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+',fields['email']):
        raise Problem('Enter an email address such as name@example.com.')
    if fields['time'] and not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d',fields['time']):
        raise Problem('Enter a valid start time.')
    try:
        day = date.fromisoformat(fields['day'])
        if day.isoformat()!=fields['day']:
            raise ValueError
    except ValueError:
        raise Problem('Choose a valid date.') from None
    if day<today() and (not old or old['day']!=fields['day']):
        raise Problem('Choose today or a future date.')
    fields['listed'] = int(admin and state=='Confirmed' and body.get('listed') is True)
    return fields


def number(body, key):
    val = body.get(key)
    if type(val) is not int or not 0 < val < 2**63:
        raise Problem('Invalid record reference.')
    return val


def save(path, route, body):
    if not isinstance(body,dict):
        raise Problem('Invalid booking data.')
    if route not in ('/api/inquire','/api/record','/api/remove'):
        raise Problem('Unknown action.',404)
    admin = route!='/api/inquire'
    with connect(path, True) as conn:
        old = None
        if admin and ('id' in body or route=='/api/remove'):
            old = conn.execute('SELECT * FROM bookings WHERE id=?',(number(body,'id'),)).fetchone()
            if not old or old['version']!=number(body,'version'):
                raise Problem('This record changed in another tab. Close this form and refresh before editing.',409)
            if route=='/api/remove':
                conn.execute('DELETE FROM bookings WHERE id=?',(old['id'],))
                return {'ok':True}
        fields = validate(body,admin,old)
        if not admin and conn.execute(f'''SELECT 1 FROM bookings WHERE
              day=? AND {EXCLUSIVE}''',(fields['day'],)).fetchone():
            raise Problem('That date is unavailable. Go back and choose a different date.',409)
        fields['updated'] = now()
        # Column names come from the fixed allowlist in validate.
        try:
            if old:
                assignments = ','.join(k+'=?' for k in fields)
                conn.execute(f'UPDATE bookings SET {assignments}, version=version+1 WHERE id=?',
                             (*fields.values(),old['id']))
                ref=old['id']
            else:
                fields['created']=fields['updated']
                names=','.join(fields)
                places=','.join('?' for _ in fields)
                ref=conn.execute(f'INSERT INTO bookings ({names}) VALUES ({places})',
                                 tuple(fields.values())).lastrowid
        except sqlite3.IntegrityError:
            raise Problem('This date already has a hold, confirmation or block. Choose another date or release it first.',409) from None
        return {'id':ref}
