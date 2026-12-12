import { readFileSync } from 'node:fs';
import { analyzeCues,cueQuestion,cueInputs } from '../cue-analysis.mjs';
import { cuePlaytest } from '../cue-playtest.mjs';
import { cueTrials,printPlaytestPlan } from '../playtest-plan.mjs';

const args = process.argv.slice(2);
const plan = args[0]==='--plan';
if (plan) args.shift();
const file = args[0] ?? new URL('../../examples/co-op-signals.json',import.meta.url);
const input = cueInputs(JSON.parse(readFileSync(file,'utf8')));
const result = analyzeCues(input);
if (plan) {
  console.log(printPlaytestPlan({title:args[0] ? 'Cue test' : 'Beacon Ferry',cards:[],cueTrials:cueTrials(input,result)}));
} else {
  console.log(result.summary);
  console.table(result.changes);
  if (!args[0]) {
    for (const question of ['What if we hide Navigator call','What if we reveal Auto arrow']) {
      console.log('\n' + question + '?\n' + cueQuestion(question.toLowerCase(),input).answer);
    }
  }
  if (!args[0] || args[1]) {
    const path=args[1] ?? new URL('../../examples/co-op-trials.json',import.meta.url);
    const trials=JSON.parse(readFileSync(path,'utf8'));
    console.log(args[1] ? '\nRecorded trials' : '\nIllustrative trials');
    console.log(cuePlaytest({cues:input,trials}).summary);
  }
}
