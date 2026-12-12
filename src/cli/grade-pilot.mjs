// A separate grader reads delivered answers. Grader outages never require
// regenerating a review or treating a successfully returned job as withheld.
import { readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { parseArgs, getConfig, ROOT } from '../env.mjs';
import { makeClient } from '../llm.mjs';
import { loadSuite, digest } from '../release.mjs';
import { judgeOutput, scoreItem, findTraps, summarise } from '../eval.mjs';
import { lintCritique } from '../lint.mjs';
import { formatPitch, loadPrompt } from '../prompts.mjs';
import { runHeader,streamGrades,verifyPrefix } from '../grade-stream.mjs';

const args = parseArgs(process.argv.slice(2));
if (args._.length !== 1 || typeof args['judge-model'] !== 'string') {
  throw new Error('Usage: node src/cli/grade-pilot.mjs <service-pilot.json> --judge-model MODEL [--judge-provider PROVIDER]');
}
const read = () => JSON.parse(readFileSync(args._[0],'utf8'));
const first = read();
const follow = args.follow === true;
if (follow && !first.date) throw new Error('Following a run requires a dated service snapshot.');
let source = first;
const suite = source.suite ?? 'pilot';
const items = loadSuite(suite);
if (source.dataset !== digest(items) || !Array.isArray(source.records)) throw new Error('The pilot corpus does not match this snapshot.');
const cfg = getConfig({judgeProvider:args['judge-provider'], judgeModel:args['judge-model']});
const client = makeClient(cfg);
const rubric = digest(loadPrompt('judge'));
const identity = follow ? digest(runHeader(first)) : digest(first);
const file = join(args.out ?? join(ROOT,'reports'),'grades-' + digest([identity,client.judgeModel,rubric]).slice(0,24) + '.json');
let records;
try {
  const previous = JSON.parse(readFileSync(file,'utf8'));
  if (follow) verifyPrefix(first,previous.meta);
  records = previous.records;
}
catch (err) { if (err.code !== 'ENOENT') throw err; records = []; }
const ids = new Set();
for await (const delivery of streamGrades(first,read,follow ? items.length : first.records.length)) {
  source=delivery.source;
  const {row}=delivery;
  const item = items.find(i => i.id === row.id);
  if (!item || ids.has(row.id)) throw new Error('Unknown or duplicate pilot case.');
  ids.add(row.id);
  if (records.some(r=>r.id === row.id && !r.error)) continue;
  const rec = { id:row.id, mode:'full', deliveryState:row.state, generationUsage:row.usage, generationMs:row.usage?.durationMs, ms:row.usage?.durationMs };
  if (row.state !== 'succeeded') rec.error = row.error ?? row.state;
  else {
    try {
      const output = row.result.output;
      const judge = await judgeOutput(client,item,output);
      const lint = lintCritique(output,{pitchText:formatPitch(item)});
      const traps = findTraps(output,item.traps);
      Object.assign(rec,scoreItem({judge,lint,traps,mustNotice:item.mustNotice}),{judge,lint,traps,result:row.result});
    } catch (err) {
      const status = err.message.match(/^\[judge\] (\d{3})/)?.[1];
      rec.error = status ? 'grader_http_' + status : 'grader_failed';
      console.error(item.id,rec.error);
    }
  }
  records = [...records.filter(r=>r.id!==row.id),rec];
  const meta = {suite,sourceDigest:digest(source),sourceLength:source.records.length,rubric,dataset:source.dataset,engine:source.engine,provider:source.provider,model:source.model,
    auditModel:source.records.find(r=>r.result?.quality?.auditModel)?.result.quality.auditModel,
    repairModel:source.repairModel ?? source.model,reasoningEffort:source.reasoningEffort ?? null,
    judgeModel:client.judgeModel,intensity:'honest',date:new Date().toISOString()};
  mkdirSync(dirname(file),{recursive:true});
  const temporary = file + '.' + randomUUID() + '.tmp';
  writeFileSync(temporary,JSON.stringify({meta,summary:summarise(records,['full']),records},null,2));
  renameSync(temporary,file);
  console.log(item.id,rec.deliveryState,rec.error ?? rec.score);
}
console.log('Grades:',file);
if (records.some(r=>r.error)) process.exitCode=1;
