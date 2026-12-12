// Mechanical questions with independently specified answers. The model
// receives the same inputs and assumptions as the service, without the key.
import { once } from 'node:events';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ROOT, getConfig, parseArgs } from '../env.mjs';
import { makeClient, parseJson } from '../llm.mjs';
import { createService } from '../service/api.mjs';
import { openDatabase } from '../service/database.mjs';

const mining = JSON.parse(readFileSync(join(ROOT, 'examples/mining-routes.json'), 'utf8'));
const balance = JSON.parse(readFileSync(join(ROOT, 'examples/relic-drop.json'), 'utf8'));
const cases = [
  {
    id:'decision-replay',path:'/v1/playtest/decisions',
    input:JSON.parse(readFileSync(join(ROOT,'examples/decision-replay.json'),'utf8')),
    question:'Each trial records whether the player intended a target move (plan), performed a target move (move), won (won), and thought they won (read). Each null can independently be true or false. Count incomplete trials, wins, and wins on non-target moves. Give tight minimum and maximum counts of trials satisfying all four conditions, mismatches between read and won, and off-target plans. Count planned target moves followed by non-target moves, and target moves that lost.',
    key:{incomplete:2,wins:5,alternateWins:2,minAll:1,maxAll:3,minMisread:2,maxMisread:3,minOffPlan:1,maxOffPlan:2,missedExecution:1,targetFailed:1},
    extract({incomplete,counts:c}) {
      return {incomplete,wins:c.won.min,alternateWins:c.alternateWin.min,minAll:c.intendedWin.min,maxAll:c.intendedWin.max,
        minMisread:c.misread.min,maxMisread:c.misread.max,minOffPlan:c.offTargetPlan.min,maxOffPlan:c.offTargetPlan.max,
        missedExecution:c.missedExecution.min,targetFailed:c.targetFailed.min};
    },
  },
  {
    id:'co-op-signals',path:'/v1/cues',
    input:JSON.parse(readFileSync(join(ROOT,'examples/co-op-signals.json'),'utf8')),
    question:'One move per situation. The signals and scores follow the cue and action order. Identical visible signal tuples must use the same move. Maximize total score, multiplying each score by the situation weight. Give the best fixed action and its total, the best total with current cues, each current cue alone, all cues and only the Auto arrow. With all cues visible, is the Navigator call necessary to reach the best score? Return a boolean for that question. Count all inclusion-minimal subsets of all three cues achieving the best score.',
    key:{fixedAction:'Left',fixedTotal:72,current:120,navigatorOnly:72,beaconOnly:72,all:120,arrowOnly:120,navigatorNecessaryWithArrow:false,minimalSets:2},
    extract(r) {
      const [navigatorOnly,beaconOnly,arrowOnly] = r.changes.map(c=>c.alone);
      return {fixedAction:r.fixed.choices[0].bestActions[0],fixedTotal:r.fixed.weightedScore,current:r.current.weightedScore,
        navigatorOnly,beaconOnly,all:r.all.weightedScore,arrowOnly,
        navigatorNecessaryWithArrow:r.all.minimalSets.every(set=>set.includes('Navigator call')),minimalSets:r.all.minimalSets.length};
    },
  },
  {
    id:'matchmaking', path:'/v1/matchmaking',
    input:JSON.parse(readFileSync(join(ROOT,'examples/queue-replay.json'),'utf8')),
    question:'Form a match as soon as groupSize individual attempts wait in the same queue. Use arrival order. Separate queues use pool labels. Shared queues merge all labels. At a given second match before removing withdrawals and timeouts. End at endSeconds. For each policy give the number of matched attempts, timed-out attempts, withdrawals, attempts still waiting and the nearest-rank 90th percentile wait in seconds among matched attempts. Give counts of individual attempts gaining and losing a match when switching policies.',
    key:{ currentMatched:2,currentTimeouts:3,currentWithdrawals:1,currentWaiting:1,currentP90:8,
      candidateMatched:4,candidateTimeouts:1,candidateWithdrawals:1,candidateWaiting:1,candidateP90:4,gained:3,lost:1 },
    extract(r) {
      const fields = { gained:r.gained.length,lost:r.lost.length };
      for (const name of ['current','candidate']) {
        const { counts,matchedWaitP90Seconds } = r[name];
        fields[name+'Matched'] = counts.matched;
        fields[name+'Timeouts'] = counts.timedOut;
        fields[name+'Withdrawals'] = counts.withdrew;
        fields[name+'Waiting'] = counts.waiting;
        fields[name+'P90'] = matchedWaitP90Seconds;
      }
      return fields;
    },
  },
  {
    id: 'adaptive-routes', path: '/v1/strategy', input: mining,
    question: 'Start at zero. Repeat actions while turns remain. Outcomes are independent and visible before choosing again. Give the best opening for expected currency, its expected total, the best opening for unlocking, its unlock probability, and that opening’s best following action after success and after failure. Also give the projected unlock probability with the observed opening mix and optimal subsequent play. Use action names exactly as supplied, probabilities from 0 to 1.',
    key: { currencyOpening:'Deep vault', expectedCurrency:12.6, unlockOpening:'Crystal vein', unlockProbability:.805,
      afterSuccess:'Quarry', afterFailure:'Deep vault', observedMixProbability:.728 },
    extract(r) {
      const opening = r.openings.find(o => o.name === r.unlock.actions[0]);
      return { currencyOpening:r.currency.actions[0], expectedCurrency:r.currency.expected,
        unlockOpening:opening.name, unlockProbability:r.unlock.chance,
        afterSuccess:opening.afterSuccess.actions[0], afterFailure:opening.afterFailure.actions[0],
        observedMixProbability:r.observations.projectedChance };
    },
  },
  {
    id: 'drop-guarantee', path: '/v1/balance', input: balance,
    question: 'Starting at a fresh counter, independent trials until the first drop or guaranteed attempt. Give median attempts and 90th-percentile minutes in each version. Use the first integer attempt at which the cumulative probability reaches the percentile.',
    key: { currentMedianAttempts:14, candidateMedianAttempts:14, currentP90Minutes:135, candidateP90Minutes:60 },
    extract: r => ({ currentMedianAttempts:r.current.results.medianAttempts, candidateMedianAttempts:r.candidate.results.medianAttempts,
      currentP90Minutes:r.current.results.p90Minutes, candidateP90Minutes:r.candidate.results.p90Minutes }),
  },
  {
    id: 'incomplete-playtests', path: '/v1/balance/playtest',
    input: { balance, cohort:{ scenario:'candidate', received:6, finishedWithoutDrop:1, leftEarlyWithoutDrop:3 } },
    question: 'Every player starts at a fresh counter. Early exits have unknown full-window outcomes. Give the lower and upper possible fractions of this cohort receiving the drop by the horizon, the configured full-window probability, and whether an observed completed window contradicts the rule. Use fractions from 0 to 1.',
    key: { lowerFraction:.6, upperFraction:.9, modelChance:1, ruleContradicted:true },
    extract: r => ({ lowerFraction:r.cohort.lowerFraction, upperFraction:r.cohort.upperFraction,
      modelChance:r.cohort.modelChance, ruleContradicted:r.cohort.ruleMismatch !== null }),
  },
];

const args = parseArgs(process.argv.slice(2));
if (args.case && !cases.some(c=>c.id===args.case)) throw new Error('Unknown workbench case.');
const cfg = getConfig({ provider: args.provider, model: args.model, codexModel:args['codex-model'] });
const client = args.direct ? makeClient({ ...cfg, judgeProvider:undefined }) : null;
if (client?.provider === 'mock') throw new Error('Use a real provider for the direct comparison.');
const db = openDatabase(':memory:');
const server = createService(db);
const rows = [];

async function measure(c, mode, answer) {
  const start = performance.now();
  const row = { id:c.id, mode };
  try {
    row.answer = await answer();
    row.misses = Object.entries(c.key).filter(([field, value]) => {
      const actual = row.answer?.[field];
      return typeof value === 'number'
        ? typeof actual !== 'number' || Math.abs(actual - value) > 0.0005
        : actual !== value;
    }).map(([field]) => field);
    row.pass = row.misses.length === 0;
  } catch (error) {
    row.pass = false;
    row.error = error.message;
  }
  row.ms = Math.round((performance.now()-start) * 10)/10;
  rows.push(row);
  console.log(c.id, mode, row.pass ? 'passed' : 'failed', row.ms + ' ms', (row.misses ?? []).join(', '));
}

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const headers = { authorization:'Bearer ' + db.issue('comparison'), 'content-type':'application/json' };
  for (const c of cases) {
    if (args.case && c.id !== args.case) continue;
    await measure(c, 'greybox', async () => {
      const r = await fetch('http://127.0.0.1:' + server.address().port + c.path,
        { method:'POST', headers, body:JSON.stringify(c.input) });
      if (!r.ok) throw new Error('Workbench HTTP ' + r.status);
      return c.extract(await r.json());
    });
    if (client) await measure(c, 'direct', async () => parseJson(await client.chat({
      stage:'workbench', temperature:0, maxAttempts:1,
      system:'Solve the game design calculation. Return only the requested JSON object.',
      user: c.question + '\nReturn these fields: ' + Object.keys(c.key).join(', ') + '\nInputs: ' + JSON.stringify(c.input),
    })));
  }
  const dir = join(ROOT, 'reports');
  mkdirSync(dir, { recursive:true });
  const file = join(dir, 'workbench-' + randomUUID() + '.json');
  writeFileSync(file, JSON.stringify({ date:new Date().toISOString(), provider:client?.provider, model:client?.model,
    modelUsage:client?.usage, rows }, null, 2));
  console.log('Report:', file);
  if (rows.some(r => !r.pass && r.mode === 'greybox')) process.exitCode = 1;
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  db.close();
}
