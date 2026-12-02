import { calculateBalance } from './balance.mjs';
import { describeBalance } from './balance-summary.mjs';

// Match the entire question. Additional rules can invalidate an otherwise correct calculation.
const odds = /^(?:what (?:is|are) the (?:odds|chance|probability) of (?:getting )?(?:at least one|a) drop (?:in|within)|how likely is (?:at least one|a) drop (?:in|within)) (\d+) (?:attempts?|runs?) (?:at|with) (\d+(?:\.\d+)?)% (?:per (?:attempt|run)|(?:drop )?chance)$/;
const guarantee = /^what if (?:we guarantee the (?:first )?drop (?:by|on) attempt|the (?:first )?drop is guaranteed (?:by|on) attempt) (\d+)$/;
const earn = /^what if (?:we|players) earn (\d+) (?:currency|coins?) per run$/;

export function answerBalanceQuestion(text, worksheet) {
  const q = text.trim().toLowerCase().replace(/[?!.]+$/, '').replace(/\s+/g, ' ');
  const absolute = odds.exec(q);
  if (absolute) {
    const [, count, percent] = absolute;
    const attempts = Number(count), chancePercent = Number(percent);
    // Use one time unit per trial internally. Only the time-independent probability is returned.
    const guaranteedBy = worksheet?.mechanic === 'loot' ? worksheet.current.inputs.guaranteedBy : undefined;
    const inputs = { attempts, chancePercent, ...(guaranteedBy === undefined ? {} : { guaranteedBy }) };
    const { current } = calculateBalance({ mechanic: 'loot', current: { ...inputs, minutesPerAttempt: 1 } });
    const chance = current.results.chanceByAttempts;
    const formatted = new Intl.NumberFormat('en', { style: 'percent', maximumSignificantDigits: 5 }).format(chance);
    const rule = guaranteedBy === undefined ? 'no guarantee' : 'a guaranteed first drop by attempt ' + guaranteedBy;
    return { source: 'calculator', inputs, chanceByAttempts: chance,
      answer: `Starting from a fresh counter with independent rolls at ${chancePercent}% and ${rule}, the chance of at least one drop within ${attempts} attempts is ${formatted}.` };
  }
  const pity = guarantee.exec(q), income = earn.exec(q);
  if (!pity && !income) return null;
  const mechanic = pity ? 'loot' : 'economy';
  if (worksheet?.mechanic !== mechanic) {
    return { source: 'calculator', needsInput: true, answer: 'Supply the current ' + mechanic + ' worksheet to compare that change.' };
  }
  const current = worksheet.current.inputs;
  const change = pity ? { guaranteedBy: Number(pity[1]) } : { earnedPerRun: Number(income[1]) };
  const comparison = calculateBalance({ mechanic, current, candidate: { ...current, ...change } });
  return { source: 'calculator', worksheet: comparison, answer: describeBalance(comparison) };
}
