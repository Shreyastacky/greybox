import { readFileSync } from 'node:fs';
import { analyzeMatchmaking, matchmakingBrief } from '../matchmaking.mjs';

const file = process.argv[2] ?? new URL('../../examples/queue-replay.json',import.meta.url);
const result = analyzeMatchmaking(JSON.parse(readFileSync(file,'utf8')));
console.log(matchmakingBrief(result));
console.table(result.current.attempts.map((a,i) => {
  const b = result.candidate?.attempts[i];
  return { attempt:a.attempt, current:a.status, waitSeconds:a.waitSeconds,
    ...(b ? { candidate:b.status, candidateWaitSeconds:b.waitSeconds } : {}) };
}));
