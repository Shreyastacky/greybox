import { describeBalance } from './balance-summary.mjs';
import { answerBalanceQuestion } from './balance-question.mjs';
import { strategyBrief } from './strategy.mjs';
import { answerStrategyQuestion } from './strategy-question.mjs';
import { timingBrief } from './timing.mjs';
import { compareQueueQuestion } from './matchmaking.mjs';
import { cueQuestion } from './cue-analysis.mjs';

// Only explicit requests to retrieve an existing record take this route.
// Questions about causes, recommendations or changes go to the design assistant.
export function recallAnswer(material, reviewId, queueInputs, cueTable) {
  const question = material.question.trim().toLowerCase().replace(/[.?!]+$/, '').replace(/\s+/g, ' ');
  function result(source, answer) {
    return { provider: 'local', model: null, source, reviewId, answer };
  }
  if (material.cues && /^(?:which cues matter|show (?:me )?(?:the )?cue (?:analysis|test|worksheet))$/.test(question)) {
    return result('cues',material.cues.summary);
  }
  const comparison = cueQuestion(question,cueTable) ?? compareQueueQuestion(question,queueInputs);
  if (comparison) return { ...result(comparison.source,comparison.answer),...comparison };
  if (material.matchmaking && /^(?:show (?:me )?(?:the |my )?(?:matchmaking|queue) (?:replay|plan|worksheet)|how many (?:players|attempts) (?:got a match|matched|timed out))$/.test(question)) {
    return result('matchmaking',material.matchmaking.summary);
  }
  if (material.timing && /^(?:show (?:me )?(?:the |my )?timing (?:results|worksheet)|how many inputs were late)$/.test(question)) {
    return result('timing', timingBrief(material.timing));
  }
  if (material.strategy && /^(?:show (?:me )?(?:the |my )?player strategy|which opening gives the best unlock chance)$/.test(question)) {
    return result('strategy', strategyBrief(material.strategy));
  }
  if (/^(?:show (?:me )?the recommended (?:playtest|test)|what (?:playtest|test) did (?:you|the review) recommend)$/.test(question)) {
    const top = material.critique.points[0];
    if (top?.cheap_test) return result('review', top.title + '\n' + top.cheap_test);
  }
  const requested = /^show (?:me )?(?:the )?(?:playtest|test)(?: plan)? for (?:risk|point|finding) #?([1-9])$/.exec(question);
  if (requested) {
    const point = material.critique.points[Number(requested[1])-1];
    return result('review',point ? point.title + '\n' + point.cheap_test :
      'This review has no finding numbered ' + requested[1] + '.');
  }
  if (/^(?:show (?:me )?(?:my |the )?playtest notes|what (?:playtest notes|observations) did (?:i|we) (?:record|save))$/.test(question)) {
    const notes = material.playtests.filter(p => typeof p.observed === 'string');
    const answer = notes.length ? 'Latest recorded observations for this review:\n' +
      notes.map(note => '- ' + (note.risk ? note.risk + ': ' : '') + note.observed).join('\n') : 'This review has no recorded playtest observations.';
    return result('playtests', answer);
  }
  if (/^(?:show (?:me )?(?:the |my )?balance (?:worksheet|numbers)|what are (?:the |my )?balance numbers)$/.test(question)) {
    if (!material.worksheet) return result('worksheet', 'This review has no balance worksheet.');
    return result('worksheet', describeBalance(material.worksheet));
  }
  const calculated = answerStrategyQuestion(material.question, material.strategy) ?? answerBalanceQuestion(question, material.worksheet);
  return calculated ? { provider: 'local', model: null, reviewId, ...calculated } : null;
}
