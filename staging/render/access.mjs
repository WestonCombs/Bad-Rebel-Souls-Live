export function reply(data, status = 200) {
  return Response.json(data, {status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});
}

function decode(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), letter => letter.charCodeAt(0));
}

export async function administrator(request, env, getKeys = fetch) {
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
    const response = await getKeys(env.ACCESS_ISSUER + '/cdn-cgi/access/certs', {signal: AbortSignal.timeout(5000)});
    if (!response.ok) return false;
    const {keys} = await response.json();
    const jwk = keys.find(key => key.kid === head.kid && key.kty === 'RSA');
    if (!jwk) return false;
    const algorithm = {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'};
    const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
    const valid = await crypto.subtle.verify(algorithm, key, decode(parts[2]),
      new TextEncoder().encode(parts.slice(0, 2).join('.')));
    return valid && claims.exp > Math.floor(Date.now() / 1000) ? {subject: claims.sub} : false;
  } catch {
    return false;
  }
}

