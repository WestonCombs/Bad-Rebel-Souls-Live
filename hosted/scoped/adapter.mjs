import {administrator, readPost, reply} from '../worker.mjs';

export const bookingSql = 'SELECT brs_booking_rehearsal.booking_api($1::text, $2::jsonb) AS result';

const actions = new Map([
  ['/api/schedule', ['GET', 'schedule']],
  ['/api/inquire', ['POST', 'inquire']],
  ['/api/admin', ['GET', 'admin']],
  ['/api/record', ['POST', 'record']],
  ['/api/remove', ['POST', 'remove']]
]);

const syntheticAddress = /^[^@\s]+@(?:[a-z0-9-]+\.)+invalid$/i;

export function rehearsalDatabase(open) {
  return async (env, action, data) => {
    if (![...actions.values()].some(([, permitted]) => action === permitted)) {
      throw new Error('Unsupported rehearsal action');
    }
    const database = await open(env.BOOKING_DB.connectionString);
    try {
      const [row] = await database.unsafe(bookingSql, [action, JSON.stringify(data)], {prepare: true});
      if (!row?.result || typeof row.result !== 'object' || Array.isArray(row.result)) {
        throw new Error('Invalid booking response');
      }
      return row.result;
    } finally {
      await database.end({timeout: 1});
    }
  };
}

async function intakeBucket(env, identity) {
  // The signed Access subject is opaque. Use an app-specific digest for the rehearsal limit.
  const key = ['brs-rehearsal-v1', env.ACCESS_ISSUER, env.ACCESS_AUD, identity.subject].join('\n');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
}

export function createScopedWorker({open, authorize = administrator}) {
  const execute = rehearsalDatabase(open);
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const host = env.BOOKING_PREVIEW_HOST || '';
      const privatePreview = /^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*\.pages\.dev$/.test(host)
        && !host.endsWith('.bad-rebel-souls.pages.dev');
      if (!privatePreview || url.origin !== 'https://' + host) {
        return reply({error: 'Rehearsal preview only.'}, 404);
      }

      let path;
      try { path = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/'; }
      catch { return reply({error: 'Invalid path.'}, 400); }
      const adminPage = path === '/admin' || path === '/admin.html';
      const api = path === '/api' || path.startsWith('/api/');
      if (!adminPage && !api) return env.ASSETS.fetch(request);

      const identity = await authorize(request, env);
      if (!identity?.subject) return reply({error: 'Rehearsal sign-in required.'}, 401);

      if (adminPage) {
        const response = await env.ASSETS.fetch(new Request(new URL('/admin', url), request));
        const headers = new Headers(response.headers);
        headers.set('Cache-Control', 'no-store');
        return new Response(response.body, {status: response.status, headers});
      }

      const route = actions.get(path);
      if (!route) return reply({error: 'Not available on the rehearsal preview.'}, 404);
      const [method, action] = route;
      if (request.method !== method) return reply({error: 'Method not allowed.'}, 405);
      if (method === 'POST' && request.headers.get('Origin') !== url.origin) {
        return reply({error: 'Same-origin requests only.'}, 403);
      }
      if (!env.BOOKING_DB?.connectionString) return reply({error: 'Booking is temporarily unavailable.'}, 503);

      let data = {};
      if (method === 'POST') {
        try { data = await readPost(request); }
        catch (error) {
          return reply({error: 'Invalid or oversized booking request.'}, error instanceof RangeError ? 413 : 400);
        }
        if ((action === 'inquire' || action === 'record') &&
            (action === 'inquire' || data.email) &&
            (typeof data.email !== 'string' || !syntheticAddress.test(data.email))) {
          return reply({error: 'Use a synthetic email ending in .invalid on preview.'}, 400);
        }
      }
      try {
        if (action === 'inquire') data.ip = await intakeBucket(env, identity);
        const result = await execute(env, action, data);
        if (result.code) return reply({error: result.error}, result.code);
        if (action === 'schedule') result.staging = true;
        if (action === 'admin') result.emailDeliveryDisabled = true;
        return reply(result, action === 'inquire' ? 201 : 200);
      } catch {
        return reply({error: 'Booking service unavailable. Please try again.'}, 503);
      }
    }
  };
}
