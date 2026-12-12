import { cueInputs } from './cue-analysis.mjs';
import { RequestError } from './request-error.mjs';

// Fit one move per distinct observation on the realized mix. Unlike a design
// forecast, even a single situation is valid here. Every trial counts once.
function bestScore(rows,indices) {
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify(indices.map(i=>row.signals[i]));
    if (!groups.has(key)) groups.set(key,row.scores.map(()=>0));
    const totals = groups.get(key);
    row.scores.forEach((score,i)=>{ totals[i]+=score; });
  }
  let score=0;
  for (const scores of groups.values()) score+=Math.max(...scores);
  return score;
}

export function cuePlaytest(input) {
  if (!input || !input.cues || Object.keys(input).some(k=>!['cues','visible','trials'].includes(k)))
    throw new RequestError(400,'Supply a cue table, the trials and optionally the cues shown.');
  const {trials}=input;
  const table=cueInputs(input.cues);
  const {visible}=input.visible===undefined ? table : cueInputs({...table,visible:input.visible});
  if (!Array.isArray(trials) || !trials.length || trials.length>1000)
    throw new RequestError(400,'Supply 1–1000 trials.');
  const byName=new Map(table.situations.map(row=>[row.name,row]));
  let low=0, high=0, perfect=0, missing=0;
  const rows=trials.map((trial,i)=>{
    const row=byName.get(trial?.situation);
    const move=table.actions.indexOf(trial?.action);
    if (!row || (move<0 && trial.action!==null) || Object.keys(trial).some(k=>!['situation','action'].includes(k)))
      throw new RequestError(400,'Trial '+(i+1)+' needs a known situation and action. Use null for an unrecorded move.');
    const best=Math.max(...row.scores);
    perfect+=best;
    if (move<0) {
      missing++;
      low+=Math.min(...row.scores);
      high+=best;
    } else {
      low+=row.scores[move];
      high+=row.scores[move];
    }
    return row;
  });
  const indices=visible.map(c=>table.cues.indexOf(c));
  const fixed=bestScore(rows,[]);
  const shown=bestScore(rows,indices);
  const compare=score=>low>score ? 'above' : high<score ? 'below' : low===high ? 'equal' : 'overlap';
  const without=visible.map((cue,i)=>{
    const score=bestScore(rows,indices.filter((_,j)=>j!==i));
    return {cue,score,comparison:compare(score)};
  });
  const lines=[
    'Cue test with '+(visible.join(' + ') || 'no visible cues')+'. Trials recorded — '+rows.length+'. Missing moves — '+missing+'. Score '+(low===high ? low : low+' to '+high)+'.',
    'Best fixed move scores '+fixed+' on these trials. Best consistent response to shown cues scores '+shown+'. Perfect information scores '+perfect+'.',
  ];
  if (without.length) lines.push('Best score ignoring each cue separately — '+without.map(d=>d.cue+' '+d.score).join(', ')+'.');
  if (fixed===perfect) lines.push('One move can win every trial. Add a situation that requires switching.');
  else if (low>shown) lines.push('Even the lower bound beats a consistent response. Check for guessing, order effects or unlisted clues.');
  else if (low>fixed) lines.push('Even the lower bound beats every fixed move. Repeat in mixed order before attributing this to a cue.');
  else if (high>fixed) lines.push('Missing moves could change whether the score beats a fixed move.');
  else lines.push('A fixed move could match or beat this result. Check predictions before the next move.');
  return {trials:rows.length,missing,visible,low,high,perfect,fixed,shown,againstFixed:compare(fixed),without,summary:lines.join(' ')};
}
