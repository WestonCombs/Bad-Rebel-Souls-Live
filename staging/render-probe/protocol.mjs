import {reply} from './access.mjs';

export const path='/synthetic-probe/v1';
export const requestBody='{"challenge":"brs-synthetic-v1"}';
export const responseBody='{"probe":"brs-synthetic-v1","ok":true}';
const windowMs=30_000;
const capacity=128;
const encoder=new TextEncoder();
const verifyTarget=target=>typeof target==='string' &&
  /^https:\/\/brs-[a-z0-9-]+\.onrender\.com\/synthetic-probe\/v1$/.test(target) &&
  new URL(target).href===target;
const keyFor=material=>{
  if(!(material instanceof Uint8Array) || material.length<32) throw Error('Invalid probe key');
  return crypto.subtle.importKey('raw',material,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
};
const signed=(url,time,nonce)=>encoder.encode(['brs-synthetic-probe:v1','POST',url,time,nonce,requestBody].join('\n'));

export async function matchesBody(stream,expected){
  if(!stream) return false;
  const reader=stream.getReader();
  const bytes=encoder.encode(expected);
  let offset=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done) return offset===bytes.length;
      if(value.length>bytes.length-offset || value.some((byte,index)=>byte!==bytes[offset+index])){
        void reader.cancel().catch(()=>{});
        return false;
      }
      offset+=value.length;
    }
  }finally{reader.releaseLock();}
}

export function createProbe({target,material,now=Date.now,unique=()=>crypto.randomUUID(),transport}){
  if(!verifyTarget(target)||typeof transport!=='function') throw Error('Invalid probe target');
  const key=keyFor(material);
  return async ()=>{
    const time=String(now()),nonce=unique();
    const tag=await crypto.subtle.sign('HMAC',await key,signed(target,time,nonce));
    const signature=Array.from(new Uint8Array(tag),byte=>byte.toString(16).padStart(2,'0')).join('');
    const signal=AbortSignal.timeout(2000);
    let abort;
    try{
      const deadline=new Promise((_,reject)=>{
        abort=()=>reject(Error('Probe deadline'));
        signal.addEventListener('abort',abort,{once:true});
      });
      const request=new Request(target,{method:'POST',redirect:'error',cache:'no-store',signal,body:requestBody,
        headers:{'Content-Type':'application/json','X-BRS-Time':time,'X-BRS-Nonce':nonce,'X-BRS-Signature':signature}});
      const exchange=async()=>{
        const result=await transport(request);
        if(result.status!==200 || result.redirected || result.headers.get('Content-Type')!=='application/json' ||
           !await matchesBody(result.body,responseBody)) throw Error('Probe rejected');
      };
      await Promise.race([deadline,exchange()]);
    }finally{if(abort) signal.removeEventListener('abort',abort);}
  };
}

export function createBackend({target,material,now=Date.now}){
  if(!verifyTarget(target)) throw Error('Invalid probe target');
  const key=keyFor(material), seen=new Map();
  let latest=0,active=0;
  const clock=()=>latest=Math.max(now(),latest);
  return async request=>{
    if(request.url!==target) return reply({error:'Unknown probe route.'},404);
    if(request.method!=='POST') return reply({error:'Method not allowed.'},405);
    if(active>=4) return reply({error:'Probe unavailable.'},503);
    active++;
    try{
      const time=request.headers.get('X-BRS-Time')||'';
      const nonce=request.headers.get('X-BRS-Nonce')||'';
      const tag=request.headers.get('X-BRS-Signature')||'';
      const fresh=()=>Math.abs(clock()-Number(time))<=windowMs;
      const rejected=()=>reply({error:'Probe authentication failed.'},401);
      if(!/^\d{13}$/.test(time)||!fresh()||!/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/.test(nonce)||
         !/^[a-f\d]{64}$/.test(tag)) return rejected();
      if(request.headers.get('Content-Type')!=='application/json'||!await matchesBody(request.body,requestBody)){
        return reply({error:'Invalid synthetic challenge.'},400);
      }
      const bytes=Uint8Array.from(tag.match(/../g),value=>parseInt(value,16));
      if(!await crypto.subtle.verify('HMAC',await key,bytes,signed(target,time,nonce))||!fresh()) return rejected();
      const observed=clock();
      for(const [id,expires] of seen) if(expires<observed) seen.delete(id);
      if(seen.has(nonce)) return reply({error:'Probe already seen.'},409);
      if(seen.size>=capacity) return reply({error:'Probe unavailable.'},503);
      seen.set(nonce,Number(time)+windowMs);
      return new Response(responseBody,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    }catch{return reply({error:'Probe unavailable.'},503);}
    finally{active--;}
  };
}
