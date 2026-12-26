import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import worker from './worker.mjs';

const {PGlite} = await import(pathToFileURL(process.env.BRS_PGLITE_ENTRY).href);
const read = name => readFile(new URL(name, import.meta.url), 'utf8');
const migration = await read('001-booking.sql');
const rollback = await read('001-rollback.sql');
const db = new PGlite();
let restored;
const network = globalThis.fetch;
try {
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
  await db.exec(migration);
  const invoke = async (action, data = {}) =>
    (await db.query('SELECT public.brs_booking_api($1,$2) AS result', [action, JSON.stringify(data)])).rows[0].result;
  await db.exec('SET ROLE anon');
  await assert.rejects(() => invoke('admin'), /permission denied/);
  await db.exec('RESET ROLE; SET ROLE authenticated');
  await assert.rejects(() => invoke('admin'), /permission denied/);
  await db.exec('RESET ROLE; SET ROLE service_role');
  const original = await invoke('schedule');
  assert.deepEqual(original.shows, []);
  const request = {
    day: '2099-07-22', venue: 'Synthetic venue', city: 'Test City', kind: 'Festival',
    time: '20:00', name: 'Synthetic contact', email: 'booking@example.invalid',
    submission: 'b47ed088-cf20-4b75-b838-08baffd9dfc1', ip: 'synthetic-client'
  };
  assert.equal((await invoke('inquire', {...request, day: '2099-02-31'})).code, 400);
  const first = await invoke('inquire', {...request, status: 'Confirmed', listed: true});
  assert.ok(first.id);
  assert.deepEqual(await invoke('inquire', request), first);
  const opened = await invoke('admin');
  assert.equal(opened.records.length, 1);
  assert.equal(opened.records[0].status, 'New');
  assert.equal(opened.pendingEmails, 1);

  const confirmed = {...opened.records[0], status: 'Confirmed', listed: true, notes: 'private rehearsal note'};
  assert.deepEqual(await invoke('record', confirmed), first);
  assert.equal((await invoke('record', confirmed)).code, 409);
  assert.equal((await invoke('record', {...confirmed, id: undefined})).code, 409);
  assert.equal((await invoke('inquire', {...request, submission:'4aa3fe79-8ec1-4115-ac6c-ce45fce2d5bc'})).code, 409);
  const schedule = await invoke('schedule');
  assert.deepEqual(schedule.unavailable, [request.day]);
  assert.equal(schedule.shows[0].utc,'20990723T000000Z');
  assert.deepEqual(Object.keys(schedule.shows[0]).sort(),
    ['id','day','venue','city','time','street','source','zone','tz','utc'].sort());
  const lease = await invoke('claim_email', {lease: '519557d3-08b6-4350-b268-148ddbd3c8d1'});
  assert.equal(lease.id, first.id);
  assert.equal(await invoke('claim_email', {lease: 'a3860e7b-136f-43e7-84d1-a08efeb378b8'}), null);
  assert.equal((await invoke('ack_email', {...lease, lease: 'a3860e7b-136f-43e7-84d1-a08efeb378b8'})).ok, false);
  assert.equal((await invoke('ack_email', lease)).ok, true);
  await db.exec('RESET ROLE');

  const backup = await db.dumpDataDir('gzip');
  restored = new PGlite({loadDataDir: backup});
  const restoredRows = await restored.query('SELECT id,notes,version FROM brs_booking.records');
  assert.deepEqual(restoredRows.rows, [{id: first.id, notes:'private rehearsal note', version:2}]);
  assert.equal((await restored.query('SELECT count(*)::integer AS count FROM brs_booking.outbox WHERE sent IS NOT NULL')).rows[0].count, 1);
  await db.exec(rollback);
  assert.equal((await db.query("SELECT to_regnamespace('brs_booking') AS schema")).rows[0].schema, null);
  await db.exec(migration);
  assert.equal((await invoke('admin')).records.length, 0);

  let mailCalls = 0;
  let mailAccepted = false;
  globalThis.fetch = async (url, options) => {
    if (url.includes('api.brevo.com')) {
      mailCalls++;
      assert.ok(mailAccepted, 'Preview must never attempt delivery');
      const body = JSON.parse(options.body);
      assert.deepEqual(body.to,[{email:'notifications@example.invalid'}]);
      assert.match(body.headers.idempotencyKey,/^[0-9a-f-]{36}$/);
      assert.doesNotMatch(JSON.stringify(body),/Synthetic contact|booking@example.invalid/);
      return Response.json({messageId:'synthetic-message'}, {status:201});
    }
    assert.equal(url, 'https://synthetic.supabase.co/rest/v1/rpc/brs_booking_api');
    const {action,data} = JSON.parse(options.body);
    return Response.json(await invoke(action,data));
  };
  const env = {
    BOOKING_DATABASE_URL: 'https://synthetic.supabase.co', BOOKING_SERVICE_KEY: 'synthetic-fixture',
    ASSETS: {fetch: async () => new Response('synthetic asset')}, BOOKING_EMAIL_MODE: 'live',
    BREVO_API_KEY: 'synthetic-fixture', BOOKING_SENDER: 'sender@example.invalid', BOOKING_RECIPIENT: 'notifications@example.invalid'
  };
  const work = [];
  const ctx = {waitUntil: promise => work.push(promise)};
  const origin = 'https://booking-test.example.invalid';
  const get = (path, options, config = env) => worker.fetch(new Request(origin+path,options), config, ctx);
  const post = (path, data, requestOrigin = origin) => get(path, {
    method: 'POST', headers: {Origin:requestOrigin, 'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.12'},
    body: JSON.stringify(data)
  });
  assert.equal((await get('/')).status,200);
  assert.equal((await get('/admin')).status,401);
  assert.equal((await get('/api/admin',{headers:{'Cf-Access-Jwt-Assertion':'forged'}})).status,401);
  assert.equal((await post('/api/inquire',request,'https://foreign.example.invalid')).status,403);
  assert.equal((await get('/api/schedule',{},{})).status,503);
  assert.equal((await worker.fetch(new Request('https://badrebelsouls.com/api/schedule'),env,ctx)).status,503);
  const receipt = await post('/api/inquire',request);
  assert.equal(receipt.status,201);
  assert.ok((await receipt.json()).id);
  await Promise.all(work);
  assert.equal(mailCalls,0);
  assert.equal((await invoke('admin')).pendingEmails,1);
  assert.equal((await get('/api/schedule')).headers.get('cache-control'),'no-store');
  assert.deepEqual((await (await get('/api/schedule')).json()).shows,[]);
  assert.equal((await post('/api/inquire',{...request,details:'x'.repeat(17000)})).status,413);
  for(let i=1;i<=5;i++){
    const result=await post('/api/inquire',{...request,submission:'00000000-0000-4000-8000-00000000000'+i});
    assert.equal(result.status,i<=4?201:429);
  }
  await Promise.all(work);
  assert.equal(mailCalls,0);
  mailAccepted = true;
  const prodOrigin = 'https://badrebelsouls.com';
  const prod = await worker.fetch(new Request(prodOrigin+'/api/inquire', {
    method:'POST', headers:{Origin:prodOrigin, 'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.13'},
    body:JSON.stringify({...request, submission:'00000000-0000-4000-8000-000000000006'})
  }), {...env, BOOKING_PRODUCTION_ENABLED:'yes'}, ctx);
  assert.equal(prod.status,201);
  await Promise.all(work);
  assert.equal(mailCalls,5);
  assert.equal((await invoke('admin')).pendingEmails,1);
  console.log('Passed migration, role isolation, booking/calendar invariants, email lease, backup restore, rollback/reapply, and staging Worker checks.');
} finally {
  globalThis.fetch = network;
  await restored?.close();
  await db.close();
}
