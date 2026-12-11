// Isolate the acceptance reader by changing only the experiment in each pair.
import { mkdirSync,readFileSync,writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { getConfig, parseArgs, ROOT } from '../env.mjs';
import { digest,engineDigest } from '../release.mjs';
import { makeClient } from '../llm.mjs';
import { auditAnswer } from '../quality.mjs';

const args = parseArgs(process.argv.slice(2));
const client = makeClient(getConfig({ provider:args.provider,model:args.model }));
if (client.provider === 'mock') throw new Error('Select a real model for the acceptance check.');
const pairs = JSON.parse(readFileSync(new URL('../../golden/experiment-pairs.json',import.meta.url),'utf8'));
const records = [];
const engine = engineDigest();
for (const [i,pair] of pairs.entries()) {
  for (const variant of (i % 2 ? ['strong','weak'] : ['weak','strong'])) {
    const candidate = { verdict:'Test whether ' + pair.claim[0].toLowerCase() + pair.claim.slice(1) + '.',protect:null,protect_anchor:null,questions:[],
      points:[{ title:pair.claim,anchor:pair.brief,problem:pair.risk,tradeoff:'A controlled replay takes another run.',
        fix:'Test the original rule before changing it.',cheap_test:pair[variant],impact:'high',
        evidence:{ source_id:null,game:'',lesson:pair.risk } }] };
    try {
      const issues = await auditAnswer(client,{task:'critique',brief:pair.brief,requirements:[],candidate});
      const passed = issues.length === 0;
      records.push({ id:pair.id,variant,accepted:passed,issues });
      console.log(pair.id,variant,passed ? 'accepted' : 'flagged',issues.join(' | '));
    } catch (err) {
      records.push({ id:pair.id,variant,error:err.name });
      console.log(pair.id,variant,'reader unavailable',err.name);
    }
  }
}
const correct = records.filter(r => !r.error && r.accepted === (r.variant === 'strong')).length;
const dir = args.out ?? join(ROOT,'reports');
mkdirSync(dir,{recursive:true});
const file = join(dir,'experiment-checks-' + randomUUID() + '.json');
writeFileSync(file,JSON.stringify({ engine,dataset:digest(pairs),provider:client.provider,auditor:client.auditModel,
  correct,total:records.length,records,usage:client.usage },null,2));
console.log(`${correct}/${pairs.length * 2} expected decisions, ${client.usage.calls} answered calls.`);
console.log('Report:',file);
if (correct !== pairs.length * 2) process.exitCode = 1;
