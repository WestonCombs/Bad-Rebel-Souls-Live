import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {bookingSql, createScopedWorker, rehearsalDatabase} from './adapter.mjs';

const db = new PGlite({database:'postgres'});
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error('External network is prohibited in this test'); };
const read = name => readFile(new URL('../' + name,import.meta.url),'utf8');
const previewHost = 'booking-review.synthetic-staging.pages.dev';
const origin = 'https://' + previewHost;
const env = {
  BOOKING_PREVIEW_HOST:previewHost,
  ACCESS_ISSUER:'https://synthetic.cloudflareaccess.com', ACCESS_AUD:'synthetic-audience',
  BOOKING_DB:{connectionString:'synthetic-binding-not-a-credential'},
  ASSETS:{fetch: async request => new Response(new URL(request.url).pathname)},
  BOOKING_EMAIL_MODE:'live', BREVO_API_KEY:'not-a-credential', BOOKING_PRODUCTION_ENABLED:'yes'
};
const fixture = {
  day:'2099-05-23', venue:"Synthetic hall with an apostrophe: O'Brien", city:'Test City', kind:'Festival',
  time:'18:00', name:'Synthetic tester', email:'tester@example.invalid',
  submission:'12f63d02-5b91-449f-93a5-eb5b9bf762ce', ip:'spoofed-input'
};
let opened = 0;
let closed = 0;
let failure = false;
const open = async value => {
  assert.equal(value,env.BOOKING_DB.connectionString);
  opened++;
  await db.exec('SET ROLE brs_rehearsal_runtime');
  return {
    async unsafe(sql, parameters, options) {
      assert.equal(sql,bookingSql);
      assert.deepEqual(options,{prepare:true});
      assert.equal(parameters.length,2);
      if (failure) throw new Error('Synthetic connection failure');
      return (await db.query(sql,parameters)).rows;
    },
    async end() {
      await db.exec('RESET ROLE');
      closed++;
    }
  };
};
const authorize = async request => request.headers.get('X-Test-Identity') === 'approved'
  ? {subject:'synthetic-approved-tester'} : false;
const worker = createScopedWorker({open,authorize});
function request(path, {data,host=origin,identity='approved',requestOrigin=origin,bindings=env} = {}) {
  const headers = {'X-Test-Identity':identity};
  if (data !== undefined) Object.assign(headers,{Origin:requestOrigin,'Content-Type':'application/json'});
  return worker.fetch(new Request(host+path,{
    headers, method:data===undefined?'GET':'POST',body:data===undefined?undefined:JSON.stringify(data)
  }),bindings);
}
try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA unrelated_fixture; CREATE TABLE unrelated_fixture.data (id integer);
    CREATE ROLE installer_fixture CREATEROLE NOLOGIN;`);
  const name = (await db.query('SELECT current_database() AS name')).rows[0].name;
  assert.match(name,/^[a-z][a-z0-9_]*$/);
  await db.exec('GRANT CREATE ON DATABASE '+name+' TO installer_fixture');
  await db.exec('SET SESSION AUTHORIZATION installer_fixture');
  await db.exec(await read('002-rehearsal.sql'));
  await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;');

  assert.equal((await request('/api/schedule',{host:'https://badrebelsouls.com'})).status,404);
  assert.equal((await request('/api/schedule',{host:'https://unique.synthetic-staging.pages.dev'})).status,404);
  assert.equal((await request('/api/schedule',{identity:''})).status,401);
  assert.equal((await request('/admin',{identity:'wrong'})).status,401);
  assert.equal(await (await request('/admin.html')).text(),'/admin');
  assert.equal((await request('/api/inquire',{data:fixture,requestOrigin:'https://untrusted.example.invalid'})).status,403);
  assert.equal((await request('/api/inquire',{data:{...fixture,email:'actual@example.com'}})).status,400);
  assert.equal((await request('/api/record',{data:{...fixture,email:'actual@example.com'}})).status,400);
  assert.equal((await request('/api/inquire',{data:{...fixture,details:'x'.repeat(17000)}})).status,413);
  assert.equal((await request('/api/schedule',{bindings:{...env,BOOKING_DB:undefined}})).status,503);
  assert.equal((await request('/api/retry-email',{data:{}})).status,404);
  assert.equal((await request('/api/schedule',{bindings:{...env,BOOKING_PREVIEW_HOST:undefined}})).status,404);
  const livePreviewHost = 'https://review.bad-rebel-souls.pages.dev';
  assert.equal((await request('/api/schedule',{host:livePreviewHost,bindings:{...env,
    BOOKING_PREVIEW_HOST:'review.bad-rebel-souls.pages.dev'}})).status,404);
  assert.equal(opened,0);
  const legitVerifier = createScopedWorker({open});
  const badToken = new Request(origin+'/api/admin',{headers:{'Cf-Access-Jwt-Assertion':'not.a.jwt'}});
  assert.equal((await legitVerifier.fetch(badToken,{...env,BOOKING_ADMINS:'tester@example.invalid'})).status,401);
  assert.equal(opened,0);

  const receipt = await request('/api/inquire',{data:fixture});
  assert.equal(receipt.status,201);
  assert.equal(receipt.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(await receipt.json(),{id:1});
  assert.deepEqual(await (await request('/api/inquire',{data:fixture})).json(),{id:1});
  const report = await (await request('/api/admin')).json();
  assert.equal(report.records.length,1);
  assert.equal(report.records[0].venue,fixture.venue);
  assert.equal(report.pendingEmails,1);
  assert.equal(report.emailDeliveryDisabled,true);
  const bucket = (await db.query('SELECT ip FROM brs_booking_rehearsal.intake')).rows[0].ip;
  assert.match(bucket,/^[a-f0-9]{64}$/);
  for (let n=2;n<=6;n++) {
    const response = await request('/api/inquire',{data:{...fixture,submission:'00000000-0000-4000-8000-00000000000'+n}});
    assert.equal(response.status,n===6?429:201);
  }

  const record={...report.records[0],status:'Confirmed',listed:true};
  assert.equal((await request('/api/record',{data:record})).status,200);
  assert.equal((await request('/api/record',{data:record})).status,409);
  const schedule = await (await request('/api/schedule')).json();
  assert.equal(schedule.staging,true);
  assert.equal(schedule.shows.length,1);
  assert.deepEqual(Object.keys(schedule.shows[0]).sort(),
    ['id','day','venue','city','time','street','source','zone','tz','utc'].sort());

  const direct = await open(env.BOOKING_DB.connectionString);
  try {
    await assert.rejects(() => db.query('SELECT * FROM unrelated_fixture.data'),/permission denied/);
    await assert.rejects(() => db.query('SELECT * FROM brs_booking_rehearsal.records'),/permission denied/);
  } finally {
    await direct.end();
  }
  await assert.rejects(() => rehearsalDatabase(open)(env,'claim_email',{}),/Unsupported/);
  failure = true;
  assert.deepEqual(await (await request('/api/schedule')).json(),{error:'Booking service unavailable. Please try again.'});
  failure = false;
  assert.equal(opened,closed);

  await db.exec('SET SESSION AUTHORIZATION installer_fixture');
  await db.exec(await read('002-disable-rehearsal.sql'));
  await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE;');
  assert.equal((await request('/api/schedule')).status,503);
  assert.equal(opened,closed);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM brs_booking_rehearsal.records')).rows[0].n,5);
  console.log('Passed scoped preview tests against disposable PostgreSQL: route and Access gates, parameterized RPC, synthetic intake, rate limit, privacy, rejection of email actions, teardown and rollback.');
} finally {
  globalThis.fetch=originalFetch;
  await db.close();
}
