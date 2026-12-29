import {administrator, reply} from './access.mjs';

export const endpoint = 'https://brs-backend.example.invalid/booking/v1';
const modes = new Map([['schedule',false],['inquire',false],['admin',true],['record',true],['remove',true]]);
const requestLimit = 32 * 1024;
const responseLimit = 2 * 1024 * 1024;
const windowMs = 30_000;
const encoder = new TextEncoder();
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hex = bytes => Array.from(new Uint8Array(bytes), byte=>byte.toString(16).padStart(2,'0')).join('');
const unhex = value => Uint8Array.from(value.match(/../g), byte=>parseInt(byte,16));

function signingKey(material) {
  if (!(material instanceof Uint8Array) || material.byteLength < 32) throw new TypeError('Missing fixture key');
  return crypto.subtle.importKey('raw',material,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}

function signedBytes(target, timestamp, nonce, body) {
  return encoder.encode(['brs-booking-https-v1','POST',target,timestamp,nonce,body].join('\n'));
}

async function boundedText(stream, limit) {
  if (!stream) throw new Error('Missing body');
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8',{fatal:true});
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new Error('Oversized body');
      }
      text += decoder.decode(value,{stream:true});
    }
  } finally { reader.releaseLock(); }
}

function checkResult(action, result) {
  if (!object(result)) throw new Error('Invalid booking result');
  if ('code' in result) {
    if (![400,409,429,503].includes(result.code) || typeof result.error !== 'string'
        || result.error.length>200 || Object.keys(result).length!==2) throw new Error('Invalid booking error');
    return result;
  }
  if (action==='schedule') {
    const fields = ['id','day','venue','city','time','street','source','zone','tz','utc'];
    if (typeof result.today!=='string' || !Array.isArray(result.kinds) || !Array.isArray(result.unavailable)
      || !Array.isArray(result.shows) || typeof result.acceptingInquiries!=='boolean'
      || Object.keys(result).some(field=>!['today','kinds','unavailable','shows','acceptingInquiries'].includes(field))
      || [...result.kinds,...result.unavailable].some(value=>typeof value!=='string')
      || result.shows.some(show=>!object(show) || Object.keys(show).length!==fields.length
        || fields.some(field=>!Object.hasOwn(show,field))
        || !Number.isSafeInteger(show.id) || fields.filter(field=>field!=='id')
          .some(field=>typeof show[field]!=='string' && !(field==='utc' && show[field]===null)))) {
      throw new Error('Invalid public schedule');
    }
  } else if (action==='admin') {
    if (!Array.isArray(result.records) || result.emailDeliveryDisabled!==true || result.pendingEmails!==0) {
      throw new Error('Invalid staff response');
    }
  } else if (action==='remove') {
    if (Object.keys(result).length!==1 || result.ok!==true) throw new Error('Invalid removal');
  } else if (Object.keys(result).length!==1 || !Number.isSafeInteger(result.id) || result.id<1) {
    throw new Error('Invalid receipt');
  }
  return result;
}

function checkedEndpoint(target) {
  const url=new URL(target);
  if (url.protocol!=='https:' || url.username || url.password || url.port || url.search || url.hash ||
      !/^(?:\/booking\/v1|\/functions\/v1\/brs-booking)$/.test(url.pathname) || url.href!==target) {
    throw new TypeError('Invalid backend endpoint');
  }
  return target;
}
export function createSignedClient({material, transport, target=endpoint, now=Date.now, timeoutMs=2000}) {
  checkedEndpoint(target);
  if (typeof transport!=='function') throw new TypeError('Explicit fixture transport required');
  const key = signingKey(material);
  return async (action,data,assertion=null) => {
    if (!modes.has(action) || !object(data) || (modes.get(action)?typeof assertion!=='string':assertion!==null)) {
      throw new Error('Invalid operation');
    }
    const body = JSON.stringify({action,data,assertion});
    if (encoder.encode(body).length>requestLimit) throw new Error('Oversized operation');
    const timestamp=String(now()), nonce=crypto.randomUUID();
    const signature=hex(await crypto.subtle.sign('HMAC',await key,signedBytes(target,timestamp,nonce,body)));
    const signal=AbortSignal.timeout(timeoutMs);
    const request=new Request(target,{method:'POST',redirect:'manual',cache:'no-store',signal,body,
      headers:{'Content-Type':'application/json','X-BRS-Time':timestamp,'X-BRS-Nonce':nonce,'X-BRS-Signature':signature}});
    let abort;
    try {
      const exchange=async()=>{
        const response=await transport(request);
        if (response.status!==200 || response.redirected ||
            response.headers.get('Content-Type')?.split(';')[0]!=='application/json') throw new Error('Backend rejected request');
        return checkResult(action,JSON.parse(await boundedText(response.body,responseLimit)));
      };
      const deadline=new Promise((_,reject)=>{
        abort=()=>reject(new Error('Backend deadline exceeded'));
        signal.addEventListener('abort',abort,{once:true});
      });
      return await Promise.race([exchange(),deadline]);
    } finally {
      if (abort) signal.removeEventListener('abort',abort);
    }
  };
}

export function createBackend({material,readAccessKeys,accessConfig,claimNonce,execute,target=endpoint,accepting=false,syntheticOnly=false,now=Date.now}) {
  checkedEndpoint(target);
  if ([readAccessKeys,claimNonce,execute].some(fn=>typeof fn!=='function')) throw new TypeError('Explicit fixture dependencies required');
  const key=signingKey(material);
  return async request=>{
    const unavailable=()=>reply({error:'Backend unavailable.'},503);
    if (request.url!==target || request.method!=='POST') return reply({error:'Unknown backend route.'},404);
    if (request.headers.get('Content-Type')!=='application/json') return reply({error:'Invalid operation.'},400);
    const timestamp=request.headers.get('X-BRS-Time') || '';
    const nonce=request.headers.get('X-BRS-Nonce') || '';
    const signature=request.headers.get('X-BRS-Signature') || '';
    const withinWindow=()=>Math.abs(now()-Number(timestamp))<=windowMs;
    if (!/^\d{1,15}$/.test(timestamp) || !withinWindow() || !/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/.test(nonce)
        || !/^[a-f\d]{64}$/.test(signature)) return reply({error:'Backend authentication required.'},401);
    let body;
    try { body=await boundedText(request.body,requestLimit); }
    catch { return reply({error:'Invalid operation body.'},400); }
    try {
      if (!await crypto.subtle.verify('HMAC',await key,unhex(signature),signedBytes(target,timestamp,nonce,body)) || !withinWindow()) {
        return reply({error:'Backend authentication required.'},401);
      }
      // Durable claim comes before any business action and is never reversed on execution failure.
      if (await claimNonce(nonce,Number(timestamp)+windowMs)!==true) return reply({error:'Operation already seen.'},409);
      if (!withinWindow()) return reply({error:'Backend authentication expired.'},401);
    } catch { return unavailable(); }
    let message;
    try { message=JSON.parse(body); }
    catch { return reply({error:'Invalid operation.'},400); }
    if (!object(message) || Object.keys(message).length!==3 || !modes.has(message.action) || !object(message.data)) {
      return reply({error:'Unknown operation.'},400);
    }
    const {action,data,assertion}=message;
    if (modes.get(action)) {
      if (typeof assertion!=='string' || assertion.length>16384 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(assertion)) return reply({error:'Staff sign-in required.'},401);
      const signedStaff=new Request(target,{headers:{'Cf-Access-Jwt-Assertion':assertion}});
      if (!(await administrator(signedStaff,accessConfig,readAccessKeys))?.subject) {
        return reply({error:'Staff sign-in required.'},401);
      }
    } else if (assertion!==null) return reply({error:'Invalid public operation.'},400);
    if (!withinWindow()) return reply({error:'Backend authentication expired.'},401);
    if (syntheticOnly && (action==='inquire' || action==='record') &&
        (action==='inquire' || data.email) &&
        (typeof data.email!=='string' || !/^[^@\s]+@(?:[a-z0-9-]+\.)+invalid$/i.test(data.email))) {
      return reply({code:400,error:'Use a synthetic email ending in .invalid.'});
    }
    if (action==='inquire' && accepting!==true) return reply({code:503,error:'Online booking is unavailable.'});
    try {
      const result=checkResult(action,await execute(action,data));
      if (action==='schedule') result.acceptingInquiries=accepting===true && result.acceptingInquiries===true;
      return reply(result);
    } catch { return unavailable(); }
  };
}

