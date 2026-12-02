import { readFileSync } from 'node:fs';
import { calculateBalance } from '../balance.mjs';

try {
  const path = process.argv.slice(2).find(arg => arg !== '--json') ?? new URL('../../examples/relic-drop.json', import.meta.url);
  const sheet = calculateBalance(JSON.parse(readFileSync(path, 'utf8')));
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(sheet, null, 2));
  } else {
    console.log(sheet.assumptions);
    const rows = {};
    for (const name of ['current', 'candidate']) {
      if (!sheet[name]) continue;
      const { inputs, results: r } = sheet[name];
      rows[name] = sheet.mechanic === 'loot'
        ? { attempts: inputs.attempts, 'chance by then': (100 * r.chanceByAttempts).toFixed(2) + '%',
          'median attempts': r.medianAttempts, '90th percentile attempts': r.p90Attempts,
          'mean minutes': r.expectedMinutes?.toFixed(2) ?? 'unreachable' }
        : { 'net per run': r.netPerRun, reachable: r.reachable, 'runs to goal': r.runsToGoal, 'minutes to goal': r.minutesToGoal };
    }
    console.table(rows);
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
