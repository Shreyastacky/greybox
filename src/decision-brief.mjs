import { describeBalance } from './balance-summary.mjs';
import { strategyBrief } from './strategy.mjs';
import { timingBrief } from './timing.mjs';

export function describePlayerDecisions(decisions) {
  return decisions.map(d => [
    'Rule from the brief: ' + d.anchor, 'Intended play: ' + d.intended,
    'Possible shortcut: ' + d.shortcut, 'From the review: ' + d.reviewExcerpt,
    ...(d.opportunities?.total ? [
      `Recorded opportunities (${d.opportunities.total}): ${d.opportunities.intended} intended, ${d.opportunities.shortcut} shortcut, ${d.opportunities.other} other, ${d.opportunities.unobserved} unobserved.`,
    ] : []),
    ...(d.assessment ? [d.assessment.finding] : []),
  ].join('\n')).join('\n\n');
}

export function decisionBrief({ input, result, notes, feedback, comparisons = [] }) {
  const { output } = result;
  const lines = [input.title, '', input.pitch, '', 'Review decision', output.verdict];
  if (result.provider === 'mock') lines.unshift('Demo review generated with the mock model', '');
  if (output.protect) lines.push('', 'What to protect', output.protect);
  for (const [i, point] of output.points.entries()) {
    lines.push('', `${i + 1}. ${point.title}`, 'Risk: ' + point.problem, 'Proposed change: ' + point.fix,
      'Tradeoff: ' + point.tradeoff, 'Playtest: ' + point.cheap_test);
    const evidence = point.evidence;
    if (evidence?.url) lines.push('Reference: ' + evidence.game + ' — ' + evidence.fact, evidence.url, 'Application: ' + evidence.lesson);
    else if (evidence?.lesson) lines.push('Prediction: ' + evidence.lesson);
    for (const note of notes.filter(n => n.point === i)) lines.push('Recorded observation: ' + note.note);
  }
  if (result.worksheet) lines.push('', 'Calculated balance', describeBalance(result.worksheet));
  if (result.strategy) lines.push('', 'Player strategy', strategyBrief(result.strategy));
  if (result.timing) lines.push('', 'Recorded input timing', timingBrief(result.timing));
  if (result.decisions?.length) {
    lines.push('', 'Player behaviors to distinguish in the prototype', '', describePlayerDecisions(result.decisions));
  }
  if (comparisons.length) {
    lines.push('', 'Alternatives explored for this revision');
    for (const { question, answer } of comparisons) lines.push('', question, answer);
  }
  if (feedback) lines.push('', 'Designer decision: ' + feedback.decision, feedback.note);
  return lines.join('\n').trimEnd() + '\n';
}
