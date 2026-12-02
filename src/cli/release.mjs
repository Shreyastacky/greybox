import { readFileSync } from 'node:fs';
import { assessRelease } from '../release.mjs';
try {
  const reports = process.argv.slice(2).map(file => JSON.parse(readFileSync(file,'utf8')));
  const verdict = assessRelease(reports);
  console.log(JSON.stringify(verdict,null,2));
  if (!verdict.pass) process.exitCode = 1;
} catch (error) { console.error(error.message); process.exitCode = 1; }
