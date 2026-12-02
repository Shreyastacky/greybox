import { readFileSync } from 'node:fs';
import { parseArgs } from '../env.mjs';
import { generationCosts } from '../unit-cost.mjs';

try {
  const args = parseArgs(process.argv.slice(2));
  if (args._.length !== 1 || !['input-rate','output-rate'].every(k => typeof args[k] === 'string' && args[k].trim())) {
    throw new Error('Usage: node src/cli/unit-cost.mjs REPORT.json --input-rate RATE --output-rate RATE');
  }
  const report = JSON.parse(readFileSync(args._[0], 'utf8'));
  const rows = generationCosts(report, Number(args['input-rate']), Number(args['output-rate']));
  console.log('Generation cost in the currency of your rates per million tokens. Includes metered work on failed requests. Excludes grading, hosting, discounts and charges without receipts.');
  console.table(rows);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
