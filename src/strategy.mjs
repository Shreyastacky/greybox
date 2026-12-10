import { RequestError } from './request-error.mjs';

function integer(value, min, max, label) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new RequestError(400, `${label} must be a whole number from ${min} to ${max}.`);
  return value;
}

function fields(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !keys.includes(k))) {
    throw new RequestError(400, 'Invalid fields in ' + label + '.');
  }
}

export function strategyInputs(input) {
  fields(input, ['turns','target','actions','openingCounts'], 'strategy');
  const turns = integer(input.turns, 1, 30, 'Session turns');
  const target = integer(input.target, 1, 500, 'Unlock cost');
  if (!Array.isArray(input.actions) || input.actions.length < 2 || input.actions.length > 4) throw new RequestError(400, 'Supply two to four actions.');
  const actions = input.actions.map(a => {
    fields(a, ['name','duration','successPercent','win','miss'], 'action');
    if (typeof a.name !== 'string' || !a.name.trim() || a.name.trim().length > 60) throw new RequestError(400, 'Use an action name of 1–60 characters.');
    if (!Number.isFinite(a.successPercent) || a.successPercent < 0 || a.successPercent > 100) throw new RequestError(400, 'Success percentage must be between 0 and 100.');
    return { name: a.name.trim(), duration: integer(a.duration, 1, turns, 'Action duration'), successPercent: a.successPercent,
      win: integer(a.win, 0, 1000, 'Reward on success'), miss: integer(a.miss, 0, 1000, 'Reward on failure') };
  });
  if (new Set(actions.map(a => a.name.toLowerCase())).size !== actions.length) throw new RequestError(400, 'Give each action a distinct name.');
  const result = { turns, target, actions };
  if (input.openingCounts !== undefined) {
    if (!Array.isArray(input.openingCounts) || input.openingCounts.length !== actions.length) throw new RequestError(400, 'Supply one observed opening count per action.');
    result.openingCounts = input.openingCounts.map(n => integer(n, 0, 1000000, 'Player count'));
  }
  return result;
}

const almostEqual = (a,b) => Math.abs(a-b) <= 4 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b));

// Bellman recursion. The player sees each outcome before choosing again.
// reward[t] maximizes total currency. goal[t][remaining] maximizes unlock probability.
export function analyzeStrategy(raw) {
  const input = strategyInputs(raw);
  const { turns, target, actions } = input;
  const reward = new Float64Array(turns + 1);
  const goal = Array.from({ length: turns + 1 }, () => new Float64Array(target + 1));
  for (const row of goal) row[0] = 1;
  function value(a, t, remaining) {
    const prior = goal[t - a.duration];
    const p = a.successPercent / 100;
    return p * prior[Math.max(0, remaining-a.win)] + (1-p) * prior[Math.max(0, remaining-a.miss)];
  }
  function money(a,t) {
    return reward[t-a.duration] + (a.successPercent*a.win + (100-a.successPercent)*a.miss)/100;
  }
  for (let t=1; t<=turns; t++) {
    for (const action of actions) {
      if (action.duration > t) continue;
      reward[t] = Math.max(reward[t], money(action,t));
      for (let remaining=1; remaining<=target; remaining++) {
        goal[t][remaining] = Math.max(goal[t][remaining], value(action,t,remaining));
      }
    }
  }
  function continuation(t, remaining) {
    if (remaining <= 0) return { state: 'unlocked', actions: [], chance: 1 };
    const chance = goal[t][remaining];
    if (!chance) return { state: 'unreachable', actions: [], chance };
    return { state: 'choosing', chance, actions: actions.filter(a => a.duration <= t && almostEqual(value(a,t,remaining),chance)).map(a=>a.name) };
  }
  const openings = actions.map(a => ({
    name: a.name, expectedCurrency: money(a,turns), unlockChance: value(a,turns,target),
    afterSuccess: a.successPercent > 0 ? continuation(turns-a.duration,target-a.win) : null,
    afterFailure: a.successPercent < 100 ? continuation(turns-a.duration,target-a.miss) : null,
  }));
  const unlock = continuation(turns,target);
  const currency = { expected: reward[turns], actions: openings.filter(o=>almostEqual(o.expectedCurrency,reward[turns])).map(o=>o.name) };
  let observations = null;
  if (input.openingCounts) {
    const total = input.openingCounts.reduce((s,n)=>s+n,0);
    if (total) {
      const weighted = openings.reduce((s,o,i)=>s+input.openingCounts[i]*o.unlockChance,0)/total;
      observations = { total, bestOpeningCount: unlock.state === 'unreachable' ? null :
        openings.reduce((s,o,i)=>s+(unlock.actions.includes(o.name) ? input.openingCounts[i] : 0),0),
        projectedChance: weighted, opportunityGap: Math.max(0,unlock.chance-weighted) };
    }
  }
  return { input, currency, unlock, openings, observations };
}

export function strategyBrief(s) {
  const pct = x => new Intl.NumberFormat('en', {style:'percent',maximumFractionDigits:3}).format(x);
  const lines = [`Session: ${s.input.turns} turns, unlock cost ${s.input.target}, starting currency 0.`,
    `Highest expected currency: ${s.currency.actions.join(' / ')} first, ${Number(s.currency.expected.toFixed(3))} expected by session end.`,
    s.unlock.state === 'unreachable' ? 'Unlock is unreachable within this session.' :
      `Best unlock chance: ${s.unlock.actions.join(' / ')} first, ${pct(s.unlock.chance)} with optimal follow-up play.`];
  for (const o of s.openings.filter(o=>s.unlock.actions.includes(o.name))) {
    for (const [label,branch] of [['success',o.afterSuccess],['failure',o.afterFailure]]) {
      if (branch) lines.push(`After ${o.name} ${label}: ${branch.actions.join(' / ') || branch.state} (${pct(branch.chance)} unlock chance).`);
    }
  }
  if (s.observations) lines.push(`Observed ${s.observations.total} opening choices. Those openings project ${pct(s.observations.projectedChance)} unlocks if subsequent play is optimal. Actual unlock outcomes were not measured.`);
  return lines.join('\n');
}
