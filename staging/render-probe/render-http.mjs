import {createServer} from 'node:http';
import {createBackend,path,requestBody} from './protocol.mjs';

export function renderListener({target,handler}){
  const host=new URL(target).host;
  return async(req,res)=>{
    const send=(status,body)=>{
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Connection':'close'});
      res.end(body);
    };
    if(req.headers.host!==host||req.url!==path) return send(404,'{"error":"Unknown probe route."}');
    if(req.method!=='POST') return send(405,'{"error":"Method not allowed."}');
    let size=0;
    const chunks=[];
    const timer=setTimeout(()=>req.destroy(),2000);
    try{
      for await(const chunk of req){
        size+=chunk.length;
        if(size>Buffer.byteLength(requestBody)) return send(413,'{"error":"Invalid synthetic challenge."}');
        chunks.push(chunk);
      }
      const headers=new Headers();
      for(const name of ['content-type','x-brs-time','x-brs-nonce','x-brs-signature']){
        if(typeof req.headers[name]==='string') headers.set(name,req.headers[name]);
      }
      const result=await handler(new Request(target,{method:'POST',headers,body:Buffer.concat(chunks)}));
      send(result.status,await result.text());
    }catch{
      if(!res.headersSent&&!res.destroyed) send(503,'{"error":"Probe unavailable."}');
    }finally{clearTimeout(timer);}
  };
}

export function start({target,material,port}){
  if(!Number.isInteger(port)||port<1||port>65535) throw Error('Invalid port');
  const handler=createBackend({target,material});
  const server=createServer({requestTimeout:5000,headersTimeout:4000,maxHeaderSize:4096},renderListener({target,handler}));
  server.maxConnections=16;
  server.listen(port,'0.0.0.0');
}
