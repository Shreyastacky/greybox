import { readFileSync } from 'node:fs';
import { pairedPlaytest } from '../paired-playtest.mjs';

const file = process.argv[2] ?? new URL('../../examples/paired-choices.json',import.meta.url);
const result = pairedPlaytest(JSON.parse(readFileSync(file,'utf8')));
console.log(result.summary);
console.table(result.byOrder);
