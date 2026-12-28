"""Local booking records. Dates are Fort Wayne calendar dates and times are venue-local."""
from contextlib import closing, contextmanager
from datetime import date, datetime, timezone
from html import escape
from pathlib import Path
import json
import re
import sqlite3
from zoneinfo import ZoneInfo
from uuid import uuid4

DB = Path(__file__).resolve().with_name('bookings.sqlite3')
ZONE = ZoneInfo('America/Indiana/Indianapolis')
ZONES = ['America/New_York','America/Chicago','America/Denver','America/Phoenix','America/Los_Angeles','America/Anchorage','Pacific/Honolulu']
TYPES = ['Club / bar', 'Festival', 'Theater / concert', 'Private party', 'Corporate event', 'Other']
STATUSES = ('New', 'In review', 'On hold', 'Confirmed', 'Booked', 'Declined', 'Cancelled', 'Blocked')
LIMITS = dict(day=10, venue=100, city=100, kind=30, time=5, budget=55,
              name=90, email=254, phone=40, details=2000, notes=3000, status=20, street=140, source=500, zone=40)
EXCLUSIVE = "status IN ('On hold','Confirmed','Booked','Blocked')"
BOOKING_INBOX = 'badrebelsouls@yahoo.com'
OVERVIEW_SUBJECT = 'New Bad Rebel Souls booking inquiry'
INQUIRY_DETAILS = {'eventName': 100, 'setLength': 55, 'paAndLights': 3}
REQUEST_ID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}')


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
        conn.execute('PRAGMA foreign_keys = ON')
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
        conn.execute('''CREATE TABLE IF NOT EXISTS booking_configuration (
            id INTEGER PRIMARY KEY CHECK (id=1),
            accepting INTEGER NOT NULL CHECK (accepting IN (0,1))
        )''')
        conn.execute('INSERT OR IGNORE INTO booking_configuration VALUES (1,0)')
        conn.execute('''CREATE TABLE IF NOT EXISTS demo_contracts (
            booking_id INTEGER PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
            band_invite TEXT NOT NULL UNIQUE,
            requester_invite TEXT NOT NULL UNIQUE,
            band_signed INTEGER NOT NULL DEFAULT 0,
            requester_signed INTEGER NOT NULL DEFAULT 0
        )''')
        conn.execute('''CREATE TABLE IF NOT EXISTS inquiry_overviews (
            booking_id INTEGER PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
            request_id TEXT UNIQUE,
            request_payload TEXT,
            event_name TEXT NOT NULL, set_length TEXT NOT NULL, pa_and_lights TEXT NOT NULL,
            recipient TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
            body_html TEXT NOT NULL DEFAULT ''
        )''')
        if 'body_html' not in {column['name'] for column in conn.execute('PRAGMA table_info(inquiry_overviews)')}:
            conn.execute("ALTER TABLE inquiry_overviews ADD COLUMN body_html TEXT NOT NULL DEFAULT ''")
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
        common = dict(today=day, kinds=TYPES, localInquiryOverview=True,
                      acceptingInquiries=accepting(conn))
        if admin:
            rows = conn.execute('''SELECT b.*, o.event_name AS eventName, o.set_length AS setLength,
                o.pa_and_lights AS paAndLights, o.booking_id IS NOT NULL AS isInquiry,
                c.band_signed AS bandSigned, c.requester_signed AS requesterSigned,
                c.band_invite AS bandInvite, c.requester_invite AS requesterInvite
                FROM bookings b LEFT JOIN inquiry_overviews o ON o.booking_id=b.id
                LEFT JOIN demo_contracts c ON c.booking_id=b.id ORDER BY b.id DESC''')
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


def accepting(conn):
    row = conn.execute('SELECT accepting FROM booking_configuration WHERE id=1').fetchone()
    return row is not None and row['accepting'] == 1


def configure(path, body):
    if not isinstance(body, dict) or type(body.get('acceptingInquiries')) is not bool:
        raise Problem('Choose whether booking is enabled.')
    enabled = body['acceptingInquiries']
    with connect(path, True) as conn:
        conn.execute('INSERT OR REPLACE INTO booking_configuration VALUES (1,?)', (int(enabled),))
    return {'acceptingInquiries': enabled}


def confirm_inquiry(path, body):
    if not isinstance(body, dict):
        raise Problem('Invalid request.')
    ref, version = number(body, 'id'), number(body, 'version')
    with connect(path, True) as conn:
        row = conn.execute("""SELECT b.status, b.version FROM bookings b
            JOIN inquiry_overviews o ON o.booking_id=b.id WHERE b.id=?""", (ref,)).fetchone()
        if not row or row['version'] != version:
            raise Problem('Refresh the request and try again.', 409)
        if row['status'] not in ('New', 'In review', 'On hold'):
            raise Problem('This request cannot be confirmed.', 409)
        try:
            conn.execute("UPDATE bookings SET status='Confirmed', listed=0, version=version+1, updated=? WHERE id=?",
                         (now(), ref))
        except sqlite3.IntegrityError:
            raise Problem('This date is already reserved.', 409) from None
        conn.execute('INSERT INTO demo_contracts (booking_id, band_invite, requester_invite) VALUES (?,?,?)',
                     (ref, str(uuid4()), str(uuid4())))
        return {'status': 'Confirmed'}


def invitation(conn, party, token):
    # The role fixes the column and the UUID selects exactly one current mock contract.
    column = {'band': 'band_invite', 'requester': 'requester_invite'}[party]
    row = conn.execute(f"""SELECT b.id, b.status, b.day, b.venue, b.city, b.time, o.event_name,
        o.set_length, o.pa_and_lights, c.band_signed, c.requester_signed
        FROM demo_contracts c JOIN bookings b ON b.id=c.booking_id
        JOIN inquiry_overviews o ON o.booking_id=b.id WHERE c.{column}=?""", (token,)).fetchone()
    if not row or row['status'] not in ('Confirmed', 'Booked'):
        raise Problem('This demo invitation is unavailable.', 404)
    return row


def record_demo_marker(conn, row, party):
    if row[party+'_signed']:
        return
    band_signed = bool(row['band_signed']) or party == 'band'
    requester_signed = bool(row['requester_signed']) or party == 'requester'
    status = 'Booked' if band_signed and requester_signed else 'Confirmed'
    conn.execute('UPDATE demo_contracts SET band_signed=?, requester_signed=? WHERE booking_id=?',
                 (band_signed, requester_signed, row['id']))
    conn.execute('UPDATE bookings SET status=?, listed=0, version=version+1, updated=? WHERE id=?',
                 (status, now(), row['id']))


def inquiry_details(body, fields, request_id):
    details = {}
    for key, limit in INQUIRY_DETAILS.items():
        value = body.get(key, '')
        if not isinstance(value, str) or len(value) > limit or '\x00' in value:
            raise Problem(f'Check the {key} field (up to {limit} characters).')
        details[key] = value.strip()
    # Keep direct clients of the original SQLite inquiry API compatible.
    if request_id or INQUIRY_DETAILS.keys() & body.keys():
        if not all(details.values()) or not fields['time'] or not fields['phone']:
            raise Problem('Enter the event name, start time, set length, PA and lights choice, and phone.')
        if details['paAndLights'] not in ('Yes', 'No'):
            raise Problem('Choose Yes or No for PA and lights.')
    return details


def queue_inquiry_overview(conn, ref, request_id, request_payload, fields, details):
    lines = (
        ('Inquiry', f'BRS-{ref:04d}'),
        ('Event', details['eventName']), ('Event type', fields['kind']),
        ('Date', fields['day']), ('Venue', fields['venue']), ('City and state', fields['city']),
        ('Start time (venue local)', fields['time']), ('Set length', details['setLength']),
        ('PA and lights provided', details['paAndLights']), ('Requester', fields['name']),
        ('Phone', fields['phone']), ('Contact email', fields['email']),
        ('Budget', fields['budget']), ('Event details', fields['details']),
    )
    populated = [(label, value) for label, value in lines if value]
    overview = '\n'.join(f'{label}: {value}' for label, value in populated)
    overview_html = '\n'.join(
        f'<div><strong>{escape(label)}:</strong> {escape(value).replace(chr(10), "<br>")}</div>'
        for label, value in populated
    )
    conn.execute('''INSERT INTO inquiry_overviews
        (booking_id, request_id, request_payload, event_name, set_length, pa_and_lights, recipient, subject, body, body_html)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)''',
        (ref, request_id, request_payload, *details.values(), BOOKING_INBOX, OVERVIEW_SUBJECT, overview, overview_html))


def save(path, route, body):
    if not isinstance(body,dict):
        raise Problem('Invalid booking data.')
    if route not in ('/api/inquire','/api/record','/api/remove'):
        raise Problem('Unknown action.',404)
    admin = route!='/api/inquire'
    request_id = body.get('requestId') if not admin else None
    if not admin and 'requestId' in body and (
        not isinstance(request_id, str) or not REQUEST_ID.fullmatch(request_id)
    ):
        raise Problem('Invalid inquiry retry reference.')
    request_payload = None
    if request_id:
        keys = {'day','venue','city','kind','time','budget','name','email','phone','details'} | INQUIRY_DETAILS.keys()
        values = {key: body.get(key, '') for key in keys}
        request_payload = json.dumps(values, sort_keys=True, separators=(',', ':'))
    with connect(path, True) as conn:
        if not admin and not accepting(conn):
            raise Problem('Booking is unavailable. Please check back later.',503)
        if request_id:
            existing = conn.execute('SELECT booking_id, request_payload FROM inquiry_overviews WHERE request_id=?',
                                    (request_id,)).fetchone()
            if existing:
                if existing['request_payload'] != request_payload:
                    raise Problem('This inquiry reference was already used with different details.',409)
                return {'id': existing['booking_id']}
        old = None
        if admin and ('id' in body or route=='/api/remove'):
            old = conn.execute('SELECT * FROM bookings WHERE id=?',(number(body,'id'),)).fetchone()
            if not old or old['version']!=number(body,'version'):
                raise Problem('This record changed in another tab. Close this form and refresh before editing.',409)
            has_marker = conn.execute('''SELECT 1 FROM demo_contracts
                WHERE booking_id=? AND (band_signed=1 OR requester_signed=1)''', (old['id'],)).fetchone()
            if old['status']=='Booked' or has_marker:
                raise Problem('Demo records with a simulated marker cannot be edited or deleted.',409)
            if route=='/api/remove':
                conn.execute('DELETE FROM bookings WHERE id=?',(old['id'],))
                return {'ok':True}
        fields = validate(body,admin,old)
        if admin:
            is_inquiry = old and conn.execute(
                'SELECT 1 FROM inquiry_overviews WHERE booking_id=?', (old['id'],)).fetchone()
            if fields['status'] == 'Booked':
                raise Problem('Booked is managed by the demo contract workflow.',409)
            if is_inquiry:
                if fields['status'] == 'Confirmed':
                    raise Problem('Use Confirm request to create the demo contract.',409)
                conn.execute('DELETE FROM demo_contracts WHERE booking_id=?', (old['id'],))
                fields['listed'] = 0
        if not admin:
            details = inquiry_details(body, fields, request_id)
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
        if not admin:
            queue_inquiry_overview(conn, ref, request_id, request_payload, fields, details)
        return {'id':ref}
