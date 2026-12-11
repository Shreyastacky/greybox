import { analyzeStrategy, strategyBrief } from './strategy.mjs';

// Recognize a complete single change. An open-ended design question can still
// use the normal discussion pipeline with the original worksheet as context.
export function answerStrategyQuestion(raw, current) {
  if (!current) return null;
  const question = raw.trim().replace(/[?!]+$/, '').replace(/\s+/g, ' ');
  const target = /^what if (?:the |my )?unlock costs? (\d+)(?: currency)?(?: instead)?$/i.exec(question);
  const duration = /^what if (?:we (?:have|get)|the session lasts) (\d+) turns?(?: instead)?$/i.exec(question);
  const odds = /^what if (.+?) succeeds? (\d+(?:\.\d+)?)\s*%(?: of the time)?(?: instead)?$/i.exec(question);
  if (!target && !duration && !odds) return null;

  // Opening counts belong to the observed rules. Changing a rule says
  // nothing about how many players would pick each opening in the variant.
  const { turns, target: cost, actions } = current.input;
  const input = { turns, target:cost, actions };
  let change;
  if (target) {
    input.target = Number(target[1]);
    change = `Unlock cost from ${cost} to ${input.target}.`;
  } else if (duration) {
    input.turns = Number(duration[1]);
    change = `Session from ${turns} to ${input.turns} turns.`;
  } else {
    const normalized = name => name.trim().toLowerCase().replace(/\s+/g, ' ');
    const matches = actions.filter(a => normalized(a.name) === normalized(odds[1]));
    if (matches.length !== 1) return null;
    const [action] = matches;
    const successPercent = Number(odds[2]);
    input.actions = actions.map(a => a === action ? { ...a, successPercent } : a);
    change = `${action.name} success chance from ${action.successPercent}% to ${successPercent}%.`;
  }
  const candidate = analyzeStrategy(input);
  const expectedCurrency = candidate.currency.expected - current.currency.expected;
  const unlockPercentagePoints = (candidate.unlock.chance - current.unlock.chance) * 100;
  const signed = new Intl.NumberFormat('en', { signDisplay:'exceptZero', maximumFractionDigits:3 });
  const formatActions = a => a.length ? a.join(' / ') : 'unreachable';
  return { source:'strategy_comparison', change, candidate, delta:{ expectedCurrency, unlockPercentagePoints },
    answer: [change,
      `Expected currency changes by ${signed.format(expectedCurrency)}. Opening: ${formatActions(current.currency.actions)} → ${formatActions(candidate.currency.actions)}.`,
      `Unlock chance changes by ${signed.format(unlockPercentagePoints)} percentage points. Opening: ${formatActions(current.unlock.actions)} → ${formatActions(candidate.unlock.actions)}.`,
      strategyBrief(candidate)].join('\n') };
}
