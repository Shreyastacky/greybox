import { readFileSync } from 'node:fs';
import { summarizeChoiceCounts } from '../choice-evidence.mjs';

const file = process.argv[2];
const example = file ? JSON.parse(readFileSync(file,'utf8')) : {
  intended:3,shortcut:5,other:1,unobserved:2,
};
if (!file) console.log('Illustrative co-op playtest. A navigator can relay a clue or the driver can guess the exit alone.');
const { opportunities,assessment } = summarizeChoiceCounts(example);
console.log(`Across ${opportunities.total} opportunities: ${opportunities.intended} intended, ${opportunities.shortcut} shortcut, ${opportunities.other} other, ${opportunities.unobserved} unobserved.`);
if (assessment) {
  const percent = new Intl.NumberFormat('en',{style:'percent',maximumFractionDigits:1});
  console.log(`Shortcut share in these trials: ${percent.format(assessment.minShortcutShare)} to ${percent.format(assessment.maxShortcutShare)}.`);
  console.log(assessment.finding);
}
