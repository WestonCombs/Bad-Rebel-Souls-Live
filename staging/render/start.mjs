import postgres from 'postgres';
import {buildRenderHandler,serve} from './render.mjs';

const get=name=>process.env[name];
const target=get('BRS_RENDER_TARGET');
try {
  const port=Number(get('PORT') || 10000);
  if (!Number.isInteger(port) || port<1 || port>65535) throw new Error('Invalid service port');
  const handler=buildRenderHandler({
    target,host:get('BRS_RENDER_DB_HOST'),user:get('BRS_RENDER_DB_USER'),
    password:get('BRS_RENDER_DB_PASSWORD'),ca:get('BRS_RENDER_DB_CA'),
    material:new TextEncoder().encode(get('BRS_EXPERIMENT_TRANSPORT_KEY')||''),
    accepting:get('BRS_RENDER_INTAKE')==='yes',
    accessConfig:{ACCESS_ISSUER:get('ACCESS_ISSUER'),ACCESS_AUD:get('ACCESS_AUD'),BOOKING_ADMINS:get('BOOKING_ADMINS')}
  },{connect:postgres,readAccessKeys:(url,options)=>fetch(url,{...options,redirect:'error'})});
  serve(handler,{target,port});
} catch {
  console.error('BRS synthetic service configuration rejected.');
  process.exitCode=1;
}
