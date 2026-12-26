import {DatabaseSync} from 'node:sqlite';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

const [input, output] = process.argv.slice(2);
if (!input || !output || resolve(input) === resolve(output)) {
  throw new Error('Usage: node hosted/export-sqlite.mjs <SQLite file> <new private .sql file>');
}
const columns = 'id version created updated day venue city kind time budget name email phone details notes street source zone status listed'.split(' ');
const source = new DatabaseSync(input, {readOnly:true});
try {
  const rows = source.prepare('SELECT ' + columns.join(',') + ' FROM bookings ORDER BY id').all();
  const records = rows.map(row => ({...row, listed: row.listed === 1}));
  const json = JSON.stringify(records);
  let quote = '$brs_import$';
  while (json.includes(quote)) quote = quote.replace(/\$$/, '_$');
  // The transaction fails if the destination already has records or a row violates a constraint.
  const statements = [
    'BEGIN;',
    'SELECT pg_advisory_xact_lock(483191);',
    "DO $$BEGIN IF EXISTS (SELECT 1 FROM brs_booking.records) THEN RAISE EXCEPTION 'Import requires an empty booking database'; END IF; END$$;",
    'INSERT INTO brs_booking.records (' + columns.join(',') + ')',
    'SELECT ' + columns.join(',') + ' FROM jsonb_populate_recordset(NULL::brs_booking.records, ' + quote + json + quote + ');',
    "SELECT setval(pg_get_serial_sequence('brs_booking.records','id'), coalesce(max(id),1), count(*)>0) FROM brs_booking.records;",
    'COMMIT;', ''
  ];
  writeFileSync(output, statements.join('\n'), {mode:0o600, flag:'wx'});
  console.log('Exported ' + rows.length + ' records to a private import file.');
} finally {
  source.close();
}
