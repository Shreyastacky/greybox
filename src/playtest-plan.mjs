import { field, RequestError } from './input.mjs';
import { analyzeCues } from './cue-analysis.mjs';

// The moderator needs the actual trial materials. Keep cue values local,
// including when generating follow-ups and editing the review.
export function cueTrials(table,analysis=analyzeCues(table)) {
  const {playtest} = analysis;
  const visible = table.visible.filter(c=>!playtest.hide?.includes(c));
  const cases = playtest.cases ?? table.situations.map(s=>({situation:s.name,
    bestActions:table.actions.filter((_,i)=>s.scores[i]===Math.max(...s.scores))}));
  function condition(visible) {
    const trials=cases.map(({situation,bestActions})=>{
      const row = table.situations.find(r=>r.name===situation);
      const show = visible.map(cue=>({cue,signal:row.signals[table.cues.indexOf(cue)]}));
      return {situation,show,bestActions};
    });
    return {visible,trials};
  }
  const repeats=playtest.replacement ? [condition(playtest.held),condition([...playtest.held,playtest.replacement])] : [];
  return {kind:playtest.kind,instructions:playtest.instructions,actions:table.actions,...condition(visible),repeats};
}

// Store the observation alongside existing notes. Future revisions receive
// the recorded outcome and the team's interpretation as separate statements.
export function sessionNote(session) {
  const fields = ['expected','action','outcome','uncertainty','next'];
  if (!session || typeof session !== 'object' || Array.isArray(session) ||
      Object.keys(session).some(k=>!fields.includes(k))) throw new RequestError(400,'Invalid playtest session.');
  const labels = ['Player expected','Observed action','Observed outcome','Uncertainty','Team proposal'];
  return fields.map((key,i)=>{
    const value = field(session[key],labels[i],220,i < 3);
    return value ? labels[i] + ' — ' + value.replace(/\s+/gu,' ') : null;
  }).filter(Boolean).join('\n');
}

// Only the accepted text can become a moderator's script. Never reconstruct
// missing steps from old prose, or show the team's hypothesis to the player.
export function playtestPlan({ input,result,notes }, reviewId) {
  const cards = result.output.points.map((p,point) => ({
    point,title:p.title,rule:p.anchor,
    prediction:p.evidence?.source_id == null ? p.evidence?.lesson ?? null : null,
    instructions:p.cheap_test,
    observations:notes.filter(n=>n.point === point).map(n=>n.note),
  }));
  return { reviewId,title:input.title,demo:result.provider === 'mock',cards,
    ...(input.context?.cues ? {cueTrials:cueTrials(input.context.cues)} : {}) };
}

export function printPlaytestPlan(plan) {
  const lines = [plan.title + ' | Playtest plan', 'For the moderator. Keep predictions and earlier observations private.'];
  if (plan.demo) lines.unshift('Demo generated with the mock model','');
  if (plan.cueTrials) {
    lines.push('','Calculated cue test',plan.cueTrials.instructions,
      'Available moves — ' + plan.cueTrials.actions.join(' / '),
      'Show only the listed signals. Keep situation names and the answer key private.');
    for (const [round,condition] of [plan.cueTrials,...plan.cueTrials.repeats].entries()) {
      lines.push('', 'Round '+(round+1)+' — '+(condition.visible.join(' + ') || 'No cues'));
      for (const [i,trial] of condition.trials.entries()) {
        lines.push('', 'Trial ' + (i+1) + '   ' + trial.situation,
          trial.show.map(s=>s.cue + ' = ' + s.signal).join('   |   ') || 'No cues',
          'Prediction __________________  Move __________________  Reason __________________');
      }
    }
    lines.push('','Best moves with perfect information. Some rounds may hide the difference.');
    for (const [i,trial] of plan.cueTrials.trials.entries()) lines.push((i+1) + '. ' + trial.bestActions.join(' or '));
  }
  if (plan.cueTrials && plan.cards.length) lines.push('','Review findings for the moderator to check');
  for (const card of plan.cards) {
    lines.push('',(card.point+1) + '. ' + card.title,'Rule from the brief',card.rule);
    if (card.prediction) lines.push('Prediction to check',card.prediction);
    lines.push('Run the test',card.instructions);
    if (card.observations.length) lines.push('Previous observations',...card.observations.map(n=>'- '+n));
    lines.push('','Session __________    Build __________    Trial order __________',
      'What did the player expect? _______________________________________',
      'What did they do? _________________________________________________',
      'What happened next? _______________________________________________',
      'Missing observations or other explanations ________________________',
      'What will we keep, revise or test again? __________________________');
  }
  return lines.join('\n')+'\n';
}
