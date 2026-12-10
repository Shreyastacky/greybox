import { readFileSync } from 'node:fs';
import { analyzeStrategy, strategyBrief } from '../strategy.mjs';

try {
  const path = process.argv[2] ?? new URL('../../examples/mining-routes.json', import.meta.url);
  const analysis = analyzeStrategy(JSON.parse(readFileSync(path, 'utf8')));
  console.log(strategyBrief(analysis));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
