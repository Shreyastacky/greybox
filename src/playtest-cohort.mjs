import { RequestError } from './request-error.mjs';

// One group of distinct players, all starting at attempt zero on the same loot rule.
// Players who leave early have an unknown outcome at the worksheet's horizon.
export function measureCohort(worksheet, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RequestError(400, 'cohort must be an object.');
  const counts = ['received','finishedWithoutDrop','leftEarlyWithoutDrop'];
  if (Object.keys(input).some(k => !['scenario', ...counts].includes(k))) throw new RequestError(400, 'Unknown cohort field.');
  const { scenario } = input;
  if (!['current','candidate'].includes(scenario) || worksheet?.mechanic !== 'loot' || !worksheet[scenario]) {
    throw new RequestError(400, 'Choose a saved loot scenario on this review.');
  }
  if (!counts.every(k => Number.isSafeInteger(input[k]) && input[k] >= 0 && input[k] <= 1000000)) {
    throw new RequestError(400, 'Supply all three player counts as whole numbers from 0 to 1000000.');
  }
  const { received, finishedWithoutDrop, leftEarlyWithoutDrop } = input;
  const players = received + finishedWithoutDrop + leftEarlyWithoutDrop;
  if (players === 0) throw new RequestError(400, 'Record at least one player.');
  const { inputs, results } = worksheet[scenario];
  const guaranteedInWindow = inputs.chancePercent === 100 || (inputs.guaranteedBy !== undefined && inputs.guaranteedBy <= inputs.attempts);
  const impossibleInWindow = inputs.chancePercent === 0 && !guaranteedInWindow;
  let ruleMismatch = null;
  if (guaranteedInWindow && finishedWithoutDrop > 0) ruleMismatch = 'A player completed a guaranteed-drop window without the drop. Check the counter, reset rule and event log for that session.';
  if (impossibleInWindow && received > 0) ruleMismatch = 'A drop was recorded in a window with zero configured chance. Check the build configuration and event attribution.';
  return { scenario, received, finishedWithoutDrop, leftEarlyWithoutDrop, players, attempts: inputs.attempts,
    modelChance: results.chanceByAttempts, lowerFraction: received / players,
    upperFraction: (received + leftEarlyWithoutDrop) / players, ruleMismatch };
}

export function cohortSummary(c) {
  const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 2 });
  const summary = `In the ${c.scenario} scenario, ${c.received} of ${c.players} players received their first drop by attempt ${c.attempts}. Another ${c.finishedWithoutDrop} completed the window without a drop and ${c.leftEarlyWithoutDrop} left early without one. The full-window success fraction for this group could lie between ${percent.format(c.lowerFraction)} and ${percent.format(c.upperFraction)}. The configured probability is ${percent.format(c.modelChance)}. These bounds account for early exits. Sampling variation remains.`;
  return c.ruleMismatch ? summary + ' ' + c.ruleMismatch : summary;
}
