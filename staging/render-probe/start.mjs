import {start} from './render-http.mjs';

try{
  start({target:process.env.BRS_PROBE_TARGET,
    material:new TextEncoder().encode(process.env.BRS_PROBE_KEY||''),
    port:Number(process.env.PORT||10000)});
}catch{
  console.error('Synthetic probe configuration rejected.');
  process.exitCode=1;
}
