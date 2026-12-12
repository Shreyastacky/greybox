import { describeBalance } from './balance-summary.mjs';
import { strategyBrief } from './strategy.mjs';
import { timingBrief } from './timing.mjs';

export function decisionBrief({ input, result, notes, feedback, comparisons = [] }) {
  const { output } = result;
  const lines = [input.title, '', input.pitch];
  if (result.cues) lines.push('', 'Which cues matter?',result.cues.summary);
  lines.push('',result.cues ? 'Model recommendation for review' : 'Review decision', output.verdict);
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
  if (result.matchmaking) lines.push('',result.matchmaking.kind === 'replay' ? 'Matchmaking replay' : 'Matchmaking playtest',result.matchmaking.summary);
  if (comparisons.length) {
    lines.push('', 'Alternatives explored for this revision');
    for (const { question, answer } of comparisons) lines.push('', question, answer);
  }
  if (feedback) lines.push('', 'Designer decision: ' + feedback.decision, feedback.note);
  return lines.join('\n').trimEnd() + '\n';
}
