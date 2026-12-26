const routes = new Map([
  ['/api/schedule', ['GET', 'schedule', false]],
  ['/api/inquire', ['POST', 'inquire', false]],
  ['/api/admin', ['GET', 'admin', true]],
  ['/api/record', ['POST', 'record', true]],
  ['/api/remove', ['POST', 'remove', true]],
  ['/api/retry-email', ['POST', null, true]]
]);

const adminPages = new Set(['/admin', '/admin/', '/admin.html']);

export function reply(data, status = 200) {
  return Response.json(data, {status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});
}

function decode(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), letter => letter.charCodeAt(0));
}

export async function administrator(request, env) {
  const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!assertion || !env.ACCESS_AUD || !env.BOOKING_ADMINS ||
      !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_ISSUER || '')) return false;
  try {
    const parts = assertion.split('.');
    if (parts.length !== 3 || assertion.length > 16384) return false;
    const parse = text => JSON.parse(new TextDecoder().decode(decode(text)));
    const [head, claims] = parts.slice(0, 2).map(parse);
    const now = Math.floor(Date.now() / 1000);
    const emails = env.BOOKING_ADMINS.toLowerCase().split(',').map(email => email.trim()).filter(Boolean);
    if (head.alg !== 'RS256' || typeof head.kid !== 'string' || claims.iss !== env.ACCESS_ISSUER ||
        !Array.isArray(claims.aud) || !claims.aud.includes(env.ACCESS_AUD) ||
        !Number.isSafeInteger(claims.exp) || claims.exp <= now ||
        (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now)) ||
        typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255 ||
        typeof claims.email !== 'string' || !emails.includes(claims.email.toLowerCase())) return false;
    const response = await fetch(env.ACCESS_ISSUER + '/cdn-cgi/access/certs', {signal: AbortSignal.timeout(5000)});
    if (!response.ok) return false;
    const {keys} = await response.json();
    const jwk = keys.find(key => key.kid === head.kid && key.kty === 'RSA');
    if (!jwk) return false;
    const algorithm = {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'};
    const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
    const valid = await crypto.subtle.verify(algorithm, key, decode(parts[2]),
      new TextEncoder().encode(parts.slice(0, 2).join('.')));
    return valid ? {subject: claims.sub} : false;
  } catch {
    return false;
  }
}

async function rpc(env, action, data = {}) {
  const result = await fetch(env.BOOKING_DATABASE_URL + '/rest/v1/rpc/brs_booking_api', {
    method: 'POST',
    headers: {
      apikey: env.BOOKING_SERVICE_KEY,
      Authorization: 'Bearer ' + env.BOOKING_SERVICE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({action, data}),
    signal: AbortSignal.timeout(8000)
  });
  if (!result.ok) throw new Error('Booking database request failed');
  return result.json();
}

async function deliver(env, hostname, limit = 1) {
  // Sending is deliberately locked out on Pages preview and localhost.
  if (!['badrebelsouls.com', 'www.badrebelsouls.com'].includes(hostname) ||
      env.BOOKING_EMAIL_MODE !== 'live' || !env.BREVO_API_KEY || !env.BOOKING_SENDER || !env.BOOKING_RECIPIENT) return 0;
  let sent = 0;
  for (let i = 0; i < limit; i++) {
    const pending = await rpc(env, 'claim_email', {lease: crypto.randomUUID()});
    if (!pending) break;
    const result = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        sender: {email: env.BOOKING_SENDER}, to: [{email: env.BOOKING_RECIPIENT}],
        subject: 'Bad Rebel Souls booking inquiry BRS-' + String(pending.id).padStart(4, '0'),
        textContent: 'A booking inquiry is waiting in Band Admin. Sign in at https://badrebelsouls.com/admin/ to review it.',
        headers: {idempotencyKey: pending.deliveryKey}
      }),
      signal: AbortSignal.timeout(8000)
    });
    // Preserve the lease on failures and ambiguous timeouts so a later retry can recover.
    if (!result.ok) {
      const error = await result.json().catch(() => null);
      if (error?.code !== 'duplicate_parameter' || !/idempotency/i.test(error?.message || '')) break;
    }
    const ack = await rpc(env, 'ack_email', pending);
    if (!ack?.ok) break;
    sent++;
  }
  return sent;
}

export async function readPost(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new TypeError('Expected JSON.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new TypeError('Invalid JSON.');
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let size = 0;
  let text = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 16384) {
      await reader.cancel();
      throw new RangeError('Request too large.');
    }
    text += decoder.decode(value, {stream: true});
  }
  const data = JSON.parse(text + decoder.decode());
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError('Invalid JSON.');
  return data;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    let path;
    try { path = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/'; }
    catch { return reply({error: 'Invalid path.'}, 400); }
    if (adminPages.has(path)) {
      if (!await administrator(request, env)) return reply({error: 'Band Admin sign-in required.'}, 401);
      const asset = new URL('/admin', url);
      const response = await env.ASSETS.fetch(new Request(asset, request));
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', 'no-store');
      return new Response(response.body, {status: response.status, headers});
    }
    if (!path.startsWith('/api/') && path !== '/api') return env.ASSETS.fetch(request);
    const route = routes.get(path);
    if (!route) return reply({error: 'Not found.'}, 404);
    const [method, action, admin] = route;
    if (request.method !== method) return reply({error: 'Method not allowed.'}, 405);
    if (method === 'POST' && request.headers.get('Origin') !== url.origin) return reply({error: 'Same-origin requests only.'}, 403);
    if (admin && !await administrator(request, env)) return reply({error: 'Band Admin sign-in required.'}, 401);
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.BOOKING_DATABASE_URL || '') || !env.BOOKING_SERVICE_KEY) {
      return reply({error: 'Booking is temporarily unavailable.'}, 503);
    }
    const production = ['badrebelsouls.com', 'www.badrebelsouls.com'].includes(url.hostname);
    if (production && (env.BOOKING_PRODUCTION_ENABLED !== 'yes' ||
        ((action === 'inquire' || !action) &&
         (env.BOOKING_EMAIL_MODE !== 'live' || !env.BREVO_API_KEY || !env.BOOKING_SENDER || !env.BOOKING_RECIPIENT)))) {
      return reply({error: 'Booking is temporarily unavailable.'}, 503);
    }
    try {
      if (!action) return reply({sent: await deliver(env, url.hostname, 5), staging: !production});
      let data = {};
      if (method === 'POST') {
        try { data = await readPost(request); }
        catch (error) { return reply({error: 'Invalid or oversized booking request.'}, error instanceof RangeError ? 413 : 400); }
      }
      if (action === 'inquire') {
        if (!production && !(typeof data.email === 'string' && /^[^@\s]+@(?:[a-z0-9-]+\.)+invalid$/i.test(data.email))) {
          return reply({error: 'Use a synthetic email ending in .invalid on preview.'}, 400);
        }
        const ip = request.headers.get('CF-Connecting-IP');
        if (!ip) return reply({error: 'Booking is temporarily unavailable.'}, 503);
        // Never store the raw address. Use a server-only keyed digest for rate limits.
        const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.BOOKING_SERVICE_KEY),
          {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
        const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('brs-intake-v1:' + ip));
        data.ip = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
      }
      const result = await rpc(env, action, data);
      if (result?.code) return reply({error: result.error}, result.code);
      if (action === 'inquire') ctx.waitUntil(deliver(env, url.hostname, 5).catch(() => {}));
      if (action === 'schedule') result.staging = !production;
      return reply(result, action === 'inquire' ? 201 : 200);
    } catch {
      return reply({error: 'Booking service unavailable. Please try again.'}, 503);
    }
  }
};
