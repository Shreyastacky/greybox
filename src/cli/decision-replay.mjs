import { readFileSync } from 'node:fs';
import { replayDecisions } from '../decision-replay.mjs';

const file=process.argv[2] ?? new URL('../../examples/decision-replay.json',import.meta.url);
const result=replayDecisions(JSON.parse(readFileSync(file,'utf8')));
console.log(result.summary);
for (const {trial,prompt} of result.next) console.log('\nTrial '+trial+' — '+prompt);
