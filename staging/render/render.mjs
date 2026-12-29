import {createServer} from 'node:http';
import {checkServerIdentity} from 'node:tls';
import {createBackend} from './bridge.mjs';
import {connectOperations} from './db-operations.mjs';
import {reply} from './access.mjs';

const route='/booking/v1';
const limit=32*1024;
const maxActive=4;

export function databaseOptions(settings) {
  const {host,user,password,ca}=settings;
  if (!/^dpg-[a-z0-9-]+\.[a-z0-9-]+-postgres\.render\.com$/.test(host||'') ||
      user!=='brs_live_v1_runtime' || !password ||
      !ca?.includes('-----BEGIN CERTIFICATE-----') || ca.includes('PRIVATE KEY')) {
    throw new Error('Disposable database settings invalid');
  }
  return {
    host,user,password,database:'brs_render_fixture',port:5432,prepare:false,fetch_types:false,
    max:1,connect_timeout:3,idle_timeout:5,
    connection:{statement_timeout:'2500',lock_timeout:'500',idle_in_transaction_session_timeout:'3000'},
    ssl:{ca,rejectUnauthorized:true,servername:host,
      checkServerIdentity:(_,certificate)=>checkServerIdentity(host,certificate)}
  };
}

export function buildRenderHandler(settings,{connect,readAccessKeys}) {
  const {target,material,accessConfig}=settings;
  if (!/^https:\/\/brs-[a-z0-9-]+\.onrender\.com\/booking\/v1$/.test(target||'') ||
      !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(accessConfig?.ACCESS_ISSUER||'') ||
      !accessConfig?.ACCESS_AUD?.trim() || !accessConfig?.BOOKING_ADMINS?.trim()) {
    throw new Error('Staging settings invalid');
  }
  const options=databaseOptions(settings);
  if (!(material instanceof Uint8Array) || material.byteLength<32) throw new Error('Staging key missing');
  const backend=createBackend({target,material,accessConfig,readAccessKeys,
    ...connectOperations(connect(options)),syntheticOnly:true,accepting:settings.accepting===true});
  let active=0;
  return async request=>{
    if (request.url!==target || request.method!=='POST') return reply({error:'Unknown backend route.'},404);
    if (active>=maxActive) return reply({error:'Backend unavailable.'},503);
    active++;
    try { return await backend(request); }
    catch { return reply({error:'Backend unavailable.'},503); }
    finally { active--; }
  };
}

export function serve(handler,{target,port}) {
  const server=createServer({requestTimeout:5000,headersTimeout:4000,maxHeaderSize:24*1024},async(req,res)=>{
    const send=(status,body,headers={})=>{
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff',...headers});
      res.end(body);
    };
    if(req.url!==route || req.method!=='POST'){
      req.resume();
      return send(404,'{"error":"Unknown backend route."}',{Connection:'close'});
    }
    // Pin canonical target to local config. Ignore proxy forwarding metadata.
    if(req.headers.host!==new URL(target).host){
      req.resume();
      return send(404,'{"error":"Unknown backend route."}',{Connection:'close'});
    }
    let size=0;
    const chunks=[];
    const bodyDeadline=setTimeout(()=>req.destroy(),3000);
    try {
      for await(const chunk of req){
        size+=chunk.length;
        if(size>limit){
          send(413,'{"error":"Invalid operation body."}',{Connection:'close'});
          return;
        }
        chunks.push(chunk);
      }
      clearTimeout(bodyDeadline);
      const headers=new Headers();
      for(const name of ['content-type','x-brs-time','x-brs-nonce','x-brs-signature']){
        if(typeof req.headers[name]==='string') headers.set(name,req.headers[name]);
      }
      const response=await handler(new Request(target,{method:'POST',headers,body:Buffer.concat(chunks)}));
      send(response.status,await response.text());
    }catch{
      if(!res.headersSent && !res.destroyed) send(503,'{"error":"Backend unavailable."}');
    }finally{clearTimeout(bodyDeadline);}
  });
  server.maxConnections=16;
  server.listen(port,'0.0.0.0');
  return server;
}
