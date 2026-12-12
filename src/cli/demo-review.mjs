// A synthetic design meeting using the same admission, worker, question and export code as the API.
import { readFileSync, writeFileSync } from 'node:fs';
import { getConfig, parseArgs } from '../env.mjs';
import { openDatabase } from '../service/database.mjs';
import { processNext, workerProfile } from '../service/worker.mjs';
import { brief } from '../input.mjs';
import { decisionBrief } from '../decision-brief.mjs';
import { playtestPlan,printPlaytestPlan } from '../playtest-plan.mjs';
import { calculateBalance } from '../balance.mjs';
import { describeBalance } from '../balance-summary.mjs';

const args = parseArgs(process.argv.slice(2));
const cfg = getConfig({ provider: args.provider ?? 'mock' });
if (cfg.provider === 'codex') throw new Error('Choose an API provider for a customer-facing demo.');
cfg.queueProfile = workerProfile(cfg);
const balance = JSON.parse(readFileSync(new URL('../../examples/relic-drop.json', import.meta.url), 'utf8'));
const input = brief(args.cues ? {
  title:'Beacon Ferry',
  pitch:'Two players steer a ferry. Only the navigator sees the drift and calls east or west. The helm sees a beacon and must steer left or right using that call. With a gold beacon, west means left and east means right. Blue reverses the rule. I am considering an automatic arrow pointing to the correct turn. Does the navigator still matter?',
  context:{team:'Two developers',timeline:'One weekend',requirements:['Both players must contribute to each turn.'],
    cues:JSON.parse(readFileSync(new URL('../../examples/co-op-signals.json',import.meta.url),'utf8'))}
} : { title: 'Salvage Shift',
  pitch: 'A salvage pilot chooses a new derelict ship every three minutes. The first relic unlocks a different salvage tool. We want repeat runs to feel worth playing even before that first relic appears.',
  context: { team: 'Two developers', timeline: 'One weekend for the first playtest', balance } });
const db = openDatabase(':memory:');
try {
  const { job } = db.createProject('demo','first-review',input,cfg.queueProfile);
  await processNext(db,cfg);
  const review = db.get('demo',job.id);
  if (review.state === 'succeeded') {
    if (!args.cues) db.addPlaytest('demo',job.id,0,'Illustrative cohort supplied by the demo.', {
      scenario: 'current', received: 4, finishedWithoutDrop: 3, leftEarlyWithoutDrop: 3,
    });
    const question = args.cues ? 'What if we reveal Auto arrow?' : 'What if we guarantee the drop by attempt 15?';
    const q = db.submit('demo','what-if','question',job.id,{ question },cfg.queueProfile);
    const record = db.decisionRecord('demo',job.id);
    const handoff = args.plan ? printPlaytestPlan(playtestPlan(record,job.id)) : decisionBrief(record);
    console.log(handoff);
    if (typeof args.out === 'string') writeFileSync(args.out, handoff);
    console.error('Review provider:', review.result.provider, '| Review calls:', review.usage.calls, '| Follow-up calls:', q.usage.calls);
  } else {
    console.log(args.cues ? db.reviewWorksheets('demo',job.id).cues.summary : describeBalance(calculateBalance(balance)));
    console.error('Review state:', review.state, review.error ?? '');
    for (const method of review.nextAction?.methods ?? review.result?.questions ?? []) console.error(method);
    process.exitCode = 1;
  }
} finally {
  db.close();
}
