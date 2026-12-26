import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const {PGlite} = await import(pathToFileURL(process.env.BRS_PGLITE_ENTRY).href);
const db = new PGlite({database:'postgres'});
const script = name => readFile(new URL(name, import.meta.url), 'utf8');
try {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE ROLE unrelated_fixture_owner NOLOGIN;
    CREATE SCHEMA unrelated_fixture AUTHORIZATION unrelated_fixture_owner;
    CREATE TABLE unrelated_fixture.bookings(id integer PRIMARY KEY);
    ALTER TABLE unrelated_fixture.bookings OWNER TO unrelated_fixture_owner;
    INSERT INTO unrelated_fixture.bookings VALUES (7);
    CREATE ROLE installer_fixture CREATEROLE NOLOGIN;
  `);
  console.log((await db.query('SHOW server_version')).rows[0].server_version);
  const database = (await db.query('SELECT current_database() AS name')).rows[0].name;
  assert.match(database,/^[a-z][a-z0-9_]*$/);
  await db.exec('GRANT CREATE ON DATABASE '+database+' TO installer_fixture');
  await db.exec('SET SESSION AUTHORIZATION installer_fixture');
  const memberships = async () => (await db.query(`
    SELECT r.rolname AS role, u.rolname AS member, m.admin_option, m.set_option, m.inherit_option
    FROM pg_auth_members m JOIN pg_roles r ON m.roleid=r.oid JOIN pg_roles u ON m.member=u.oid
    WHERE r.rolname IN ('brs_rehearsal_owner','brs_rehearsal_runtime') ORDER BY r.rolname
  `)).rows;
  const checkMemberships = async () => assert.deepEqual(await memberships(),
    ['brs_rehearsal_owner','brs_rehearsal_runtime'].map(role => ({
      role, member:'installer_fixture', admin_option:true, set_option:false, inherit_option:false
    })));
  await db.exec(await script('002-rehearsal.sql'));
  await checkMemberships();
  const flags = (await db.query(`
    SELECT rolcanlogin, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls
    FROM pg_roles WHERE rolname IN ('brs_rehearsal_owner','brs_rehearsal_runtime')
  `)).rows;
  assert.equal(flags.length, 2);
  assert.ok(flags.every(role => Object.values(role).every(value => value === false)));
  await assert.rejects(() => db.exec('SET ROLE brs_rehearsal_owner'), /permission denied/);
  await assert.rejects(() => db.exec('SET ROLE brs_rehearsal_runtime'), /permission denied/);
  await assert.rejects(() => db.query('SELECT * FROM brs_booking_rehearsal.records'), /permission denied/);
  await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;');
  for (const role of ['anon','authenticated','service_role']) {
    await db.exec('SET ROLE '+role);
    await assert.rejects(() => db.query("SELECT brs_booking_rehearsal.booking_api('admin','{}')"), /permission denied/);
    await db.exec('RESET ROLE');
  }
  await db.exec('SET ROLE brs_rehearsal_runtime');
  const call = async (action, data = {}) =>
    (await db.query('SELECT brs_booking_rehearsal.booking_api($1,$2) AS result', [action, JSON.stringify(data)])).rows[0].result;
  const input = {day:'2099-07-22',venue:'Synthetic venue',city:'Test City',kind:'Festival',
    name:'Synthetic tester',email:'tester@example.invalid',submission:'b47ed088-cf20-4b75-b838-08baffd9dfc1',ip:'synthetic'};
  assert.deepEqual(await call('inquire', input), {id:1});
  assert.deepEqual(await call('inquire', input), {id:1});
  assert.deepEqual((await call('schedule')).shows, []);
  assert.equal((await call('claim_email')).code, 404);
  assert.equal((await call('ack_email')).code, 404);
  await assert.rejects(() => db.query('SELECT * FROM brs_booking_rehearsal.records'), /permission denied/);
  await assert.rejects(() => db.query('SELECT * FROM unrelated_fixture.bookings'), /permission denied/);
  await db.exec('RESET ROLE');
  await db.exec('SET SESSION AUTHORIZATION installer_fixture');
  await db.exec(await script('002-disable-rehearsal.sql'));
  await checkMemberships();
  await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE; SET ROLE brs_rehearsal_runtime;');
  await assert.rejects(() => call('schedule'), /permission denied/);
  await db.exec('RESET ROLE');
  assert.deepEqual((await db.query('SELECT id FROM brs_booking_rehearsal.records')).rows,[{id:1}]);
  assert.deepEqual((await db.query('SELECT id FROM unrelated_fixture.bookings')).rows,[{id:7}]);
  assert.equal((await db.query("SELECT rolcanlogin FROM pg_roles WHERE rolname='brs_rehearsal_runtime'")).rows[0].rolcanlogin,false);
  console.log('Passed PostgreSQL 17 setup as a non-superuser, admin-only memberships, direct access denial, synthetic intake, email denial, and data-preserving rollback.');
} finally {
  await db.close();
}
