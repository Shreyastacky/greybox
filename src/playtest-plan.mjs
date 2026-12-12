import { field, RequestError } from './input.mjs';
import { experimentSteps } from './contracts.mjs';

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
    steps:result.quality?.version === 'review-v8' ? experimentSteps(p.cheap_test) : null,
    instructions:p.cheap_test,
    observations:notes.filter(n=>n.point === point).map(n=>n.note),
  }));
  return { reviewId,title:input.title,demo:result.provider === 'mock',cards };
}

export function printPlaytestPlan(plan) {
  const lines = [plan.title + ' | Playtest plan', 'For the moderator. Keep predictions and earlier observations private.'];
  if (plan.demo) lines.unshift('Demo generated with the mock model','');
  for (const card of plan.cards) {
    lines.push('',(card.point+1) + '. ' + card.title,'Rule from the brief',card.rule);
    if (card.prediction) lines.push('Prediction to check',card.prediction);
    if (card.steps) lines.push('Set up',card.steps.setup,'Change one thing',card.steps.contrast,
      'Observe',card.steps.observe,'Decide',card.steps.decision);
    else lines.push('Run the test',card.instructions);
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
