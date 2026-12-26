import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';

const {PGlite} = await import(pathToFileURL(process.env.BRS_PGLITE_ENTRY).href);
const dir = await mkdtemp(join(tmpdir(),'brs-synthetic-sqlite-'));
const db = new PGlite();
try {
  const sqlite = join(dir,'synthetic.sqlite3');
  const sql = join(dir,'synthetic.sql');
  const fixture = new DatabaseSync(sqlite);
  try {
    fixture.exec(`CREATE TABLE bookings (
      id INTEGER PRIMARY KEY, version INTEGER, created TEXT, updated TEXT, day TEXT,
      venue TEXT, city TEXT, kind TEXT, time TEXT, budget TEXT, name TEXT, email TEXT,
      phone TEXT, details TEXT, notes TEXT, street TEXT, source TEXT, zone TEXT,
      status TEXT, listed INTEGER
    )`);
    fixture.prepare('INSERT INTO bookings VALUES ('+Array(20).fill('?').join(',')+')').run(
      42,3,'2026-01-01T12:00:00+00:00','2026-01-02T12:00:00+00:00','2099-03-20',
      'Synthetic venue','Test City','Festival','20:00','','Synthetic','fixture@example.invalid','',
      'Synthetic details','Synthetic private note containing $brs_import$','','','America/New_York','Confirmed',1);
  } finally {
    fixture.close();
  }
  const exporter = fileURLToPath(new URL('export-sqlite.mjs',import.meta.url));
  const result = spawnSync(process.execPath,[exporter,sqlite,sql],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
  await db.exec(await readFile(new URL('001-booking.sql',import.meta.url),'utf8'));
  const importSql = await readFile(sql,'utf8');
  await db.exec(importSql);
  assert.deepEqual((await db.query('SELECT id,version,listed,notes FROM brs_booking.records')).rows,[
    {id:42,version:3,listed:true,notes:'Synthetic private note containing $brs_import$'}
  ]);
  assert.equal((await db.query('SELECT count(*)::integer AS count FROM brs_booking.outbox')).rows[0].count,0);
  assert.equal((await db.query("SELECT nextval(pg_get_serial_sequence('brs_booking.records','id'))::integer AS next")).rows[0].next,43);
  await assert.rejects(() => db.exec(importSql),/empty booking database/);
  await db.exec('ROLLBACK');
  console.log('Passed synthetic SQLite export/import, ID and version preservation, sequence alignment, and duplicate import protection.');
} finally {
  await db.close();
  await rm(dir,{recursive:true,force:true});
}
