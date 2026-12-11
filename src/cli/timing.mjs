import { readFileSync } from 'node:fs';
import { analyzeTiming, timingBrief } from '../timing.mjs';

try {
  const path = process.argv[2] ?? new URL('../../examples/rhythm-timing.json', import.meta.url);
  console.log(timingBrief(analyzeTiming(JSON.parse(readFileSync(path, 'utf8')))));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
