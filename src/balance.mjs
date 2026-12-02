// All rates are supplied by the designer. No reference rates or player data are inferred.
import { RequestError } from './request-error.mjs';
class BalanceInputError extends RequestError {
  constructor(message) { super(400, message); }
}

function object(value, allowed, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BalanceInputError(name + ' must be an object.');
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new BalanceInputError('Unknown ' + name + ' field: ' + key);
  }
}

function integer(value, label, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new BalanceInputError(label + ' must be an integer between ' + min + ' and ' + max + '.');
  }
  return value;
}

function loot(input) {
  object(input, ['chancePercent', 'attempts', 'minutesPerAttempt', 'guaranteedBy'], 'loot scenario');
  const { chancePercent, minutesPerAttempt } = input;
  if (!Number.isFinite(chancePercent) || chancePercent < 0 || chancePercent > 100 || (chancePercent > 0 && chancePercent < 0.000001)) {
    throw new BalanceInputError('chancePercent must be zero or between 0.000001 and 100.');
  }
  if (!Number.isFinite(minutesPerAttempt) || minutesPerAttempt < 0.001 || minutesPerAttempt > 1440) {
    throw new BalanceInputError('minutesPerAttempt must be between 0.001 and 1440.');
  }
  const attempts = integer(input.attempts, 'attempts', 1, 1000000);
  const cap = input.guaranteedBy === undefined ? null : integer(input.guaranteedBy, 'guaranteedBy', 1, 1000000);
  const p = chancePercent / 100;
  const logMiss = Math.log1p(-p);
  const chanceBy = n => p === 1 || (cap !== null && n >= cap) ? 1 : -Math.expm1(n * logMiss);
  const expected = p === 0 ? cap : cap === null ? 1 / p : -Math.expm1(cap * logMiss) / p;
  // Correct floating-point rounding at a quantile that falls exactly on an attempt.
  function percentile(level) {
    if (p === 0) return cap;
    if (p === 1) return 1;
    const n = Math.max(1, Math.ceil(Math.log1p(-level) / logMiss));
    const quantile = n > 1 && chanceBy(n - 1) >= level ? n - 1 : n;
    return cap === null ? quantile : Math.min(quantile, cap);
  }
  const medianAttempts = percentile(0.5), p90Attempts = percentile(0.9);
  return { inputs: { chancePercent, attempts, minutesPerAttempt, ...(cap === null ? {} : { guaranteedBy: cap }) },
    results: { chanceByAttempts: chanceBy(attempts), expectedAttempts: expected,
      medianAttempts, p90Attempts, medianMinutes: medianAttempts === null ? null : medianAttempts * minutesPerAttempt,
      p90Minutes: p90Attempts === null ? null : p90Attempts * minutesPerAttempt,
      expectedMinutes: expected === null ? null : expected * minutesPerAttempt } };
}

function economy(input) {
  const keys = ['startingBalance', 'goal', 'earnedPerRun', 'spentPerRun', 'minutesPerRun'];
  object(input, keys, 'economy scenario');
  const inputs = {};
  for (const key of keys.slice(0, 4)) inputs[key] = integer(input[key], key, 0, 1000000000);
  inputs.minutesPerRun = integer(input.minutesPerRun, 'minutesPerRun', 1, 1440);
  const netPerRun = inputs.earnedPerRun - inputs.spentPerRun;
  const remaining = Math.max(0, inputs.goal - inputs.startingBalance);
  const runs = !remaining ? 0 : netPerRun <= 0 ? null : Math.ceil(remaining / netPerRun);
  return { inputs, results: { netPerRun, reachable: runs !== null, runsToGoal: runs,
    minutesToGoal: runs === null ? null : runs * inputs.minutesPerRun } };
}

export function calculateBalance(input) {
  object(input, ['mechanic', 'current', 'candidate'], 'balance');
  const { mechanic } = input;
  if (mechanic !== 'loot' && mechanic !== 'economy') throw new BalanceInputError('mechanic must be loot or economy.');
  const calculate = mechanic === 'loot' ? loot : economy;
  return { mechanic, assumptions: mechanic === 'loot'
    ? 'First drop from a fresh counter. Each attempt takes the stated time and has the same independent chance until the optional guaranteed attempt. Null means the drop is impossible.'
    : 'One currency. At the end of each run the fixed reward and spend settle together. The goal is checked at that point. Null means the goal is unreachable.',
    current: calculate(input.current), ...(input.candidate === undefined ? {} : { candidate: calculate(input.candidate) }) };
}

export function balanceInputs(sheet) {
  return { mechanic: sheet.mechanic, current: sheet.current.inputs, ...(sheet.candidate ? { candidate: sheet.candidate.inputs } : {}) };
}
