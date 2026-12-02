// Exercise the actual authenticated service and worker using only the fixed
// synthetic pilot corpus. No customer credentials or project database are used.
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getConfig, parseArgs, ROOT } from '../env.mjs';
import { loadSuite, digest, engineDigest } from '../release.mjs';
import { openDatabase } from '../service/database.mjs';
import { createService } from '../service/api.mjs';
import { processNext, workerProfile } from '../service/worker.mjs';

const args = parseArgs(process.argv.slice(2));
const cfg = getConfig({ provider:args.provider ?? 'mock' });
cfg.queueProfile = workerProfile(cfg);
if (cfg.provider === 'codex') throw new Error('Use an API provider for the service pilot.');
const items = loadSuite('pilot');
const ids = args.ids ? String(args.ids).split(',') : items.map(item=>item.id);
if (!ids.length || ids.some(id=>!items.some(item=>item.id===id))) throw new Error('Unknown pilot case ID.');
const db = openDatabase(':memory:');
const token = db.issue('synthetic-pilot');
const server = createService(db,cfg.queueProfile);
const headers = { authorization:'Bearer ' + token, 'content-type':'application/json' };
const report = { date:new Date().toISOString(), engine:engineDigest(), dataset:digest(items),
  provider:cfg.provider, model:cfg.provider === 'mock' ? 'mock' : cfg.model, records:[] };
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  for (const item of items.filter(item=>ids.includes(item.id))) {
    const submit = await fetch(url+'/v1/reviews',{method:'POST',headers:{...headers,'idempotency-key':item.id},
      body:JSON.stringify({pitch:item.pitch,context:item.context})});
    if (submit.status !== 202) throw new Error('Pilot submission failed: HTTP ' + submit.status);
    const job = await submit.json();
    await processNext(db,cfg);
    const poll = await fetch(url+'/v1/jobs/'+job.id,{headers});
    if (!poll.ok) throw new Error('Pilot poll failed: HTTP '+poll.status);
    const {state,result,error,usage} = await poll.json();
    report.records.push({id:item.id,state,result,error,usage,diagnostic:error ? db.diagnose(job.id).detail : null});
    console.log(item.id,state,error || '',usage?.durationMs ?? 0,'ms');
  }
  const dir = args.out || join(ROOT,'reports');
  mkdirSync(dir,{recursive:true});
  const file = join(dir,'service-pilot-'+randomUUID()+'.json');
  writeFileSync(file,JSON.stringify(report,null,2));
  console.log('Report:',file);
  if (report.records.some(r=>r.state !== 'succeeded')) process.exitCode=1;
} finally { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); db.close(); }
