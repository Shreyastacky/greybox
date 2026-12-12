import { playtestMethods } from './playtest-methods.mjs';
import { decisionProbes } from './decision-probes.mjs';
import { queueCollectionPlan } from './matchmaking.mjs';

// Available before submission or during an outage. This is a suggested
// experiment based on the brief, separate from any accepted critique.
export function playtestGuide(pitch,context = {}) {
  const queuePlan = context.matchmaking ? null : queueCollectionPlan(pitch);
  const supplyCovered=Boolean(queuePlan || context.matchmaking);
  const probes=decisionProbes(pitch,context,{supplyCovered}).filter(probe=>{
    // A break followed by repair is not evidence of permanent loss. A
    // character's memory need not be a bounded player-facing action log.
    if (probe.id==='recovery' && probe.anchors.some(a=>/^breaks?$/i.test(a)) && /\brepair\w*\b/i.test(pitch)) return false;
    if (probe.id==='state' && !/\b(?:history|logs?|undo|recent|last|previous|commands?|journal|trail)\b/i.test(pitch)) return false;
    return true;
  });
  const methods = probes.length ? probes.map(p=>[p.title,p.test,p.decide].join(' ')) : playtestMethods(pitch,context,{supplyCovered});
  if (queuePlan) methods.unshift(queuePlan);
  if (!methods.length) methods.push('Prototype one repeatable player choice. Ask the player to predict its consequence, observe the outcome, then record what they choose on the next attempt.');
  return { source:'playtest_guide',pitch,methods,probes };
}

export function printGuide(guide) {
  const lines=['Playtest guide','Suggested experiments from your brief. Check the premise of each before testing.','',guide.pitch];
  const firstProbe=guide.methods.length-guide.probes.length;
  for (const [index,method] of guide.methods.entries()) {
    const probe=guide.probes[index-firstProbe];
    lines.push('',(index+1)+'. '+(probe?.title ?? 'Trial setup'));
    if (probe) lines.push('From the brief — '+probe.anchors.join(' / '),probe.test);
    else lines.push(method);
    lines.push('What stays the same? ______________________',
      'What changes between trials? ______________',
      'Player prediction ____  Actual move ____  Result ____',
      'What else could explain the result? _______');
    if (probe) lines.push('How to interpret the result',probe.decide,'Cost to check',probe.cost);
  }
  return lines.join('\n')+'\n';
}
