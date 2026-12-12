import { RequestError } from './request-error.mjs';

// These checks may overlap. Each bound counts the trials where a condition
// must hold or could hold over every completion of the missing observations.
const checks = {
  won:(_,__,won)=>won,
  intendedWin:(plan,move,won,read)=>plan && move && won && read,
  offTargetPlan:plan=>!plan,
  missedExecution:(plan,move)=>plan && !move,
  alternateWin:(_,move,won)=>!move && won,
  targetFailed:(_,move,won)=>move && !won,
  misread:(_,__,won,read)=>won!==read,
};

const prompts = {
  alternateWin:'Replay the successful alternative. If it works reliably, decide whether it is a valid second solution or a shortcut that skips the intended choice.',
  targetFailed:'Check the stated target against the actual rule, timing and costs. A correct move can still lose for other reasons.',
  misread:'Replay the result without commentary. Ask what changed and when the player first noticed it before revising feedback.',
  missedExecution:'Compare the intended move with the input log. Check for a change of mind, a missed window or an input the game did not register.',
  offTargetPlan:'Pause before the move and ask which cue the player used. Check whether a different goal or an unreadable cue explains the plan.',
};

const keys=['plan','move','won','read'];
const bits=Array.from({length:16},(_,mask)=>keys.map((_,i)=>Boolean(mask & (1<<i))));
function matches(row,i) {
  if (!row || typeof row!=='object' || Array.isArray(row) || Object.keys(row).length!==keys.length ||
      !keys.every(k=>row[k]===null || typeof row[k]==='boolean'))
    throw new RequestError(400,'Decision '+(i+1)+' needs plan, move, won and read. Use true, false or null for missing.');
  return bits.filter(values=>keys.every((key,j)=>row[key]===null || row[key]===values[j]));
}

export function replayDecisions(input) {
  const rows=input?.decisions;
  if (!Array.isArray(rows) || !rows.length || rows.length>1000 || Object.keys(input).some(k=>k!=='decisions'))
    throw new RequestError(400,'Supply 1–1000 rows in decisions.');
  const counts=Object.fromEntries(Object.keys(checks).map(key=>[key,{min:0,max:0}]));
  let incomplete=0;
  const examples={};
  for (const [i,row] of rows.entries()) {
    const possible=matches(row,i);
    if (possible.length>1) incomplete++;
    for (const [key,check] of Object.entries(checks)) {
      const hits=possible.filter(bits=>check(...bits)).length;
      if (hits) counts[key].max++;
      if (hits===possible.length) {
        counts[key].min++;
        if (Object.hasOwn(prompts,key)) examples[key]??=i+1;
      }
    }
  }
  const next=Object.entries(prompts).flatMap(([key,prompt])=>examples[key] ?
    [{check:key,trial:examples[key],prompt}] : []);
  const range=({min,max})=>min===max ? String(min) : min+'–'+max;
  const {won,intendedWin,offTargetPlan,missedExecution,alternateWin,targetFailed,misread}=counts;
  const summary=[
    'Observed decisions — '+rows.length+'. Incomplete — '+incomplete+'.',
    'Wins — '+range(won)+'. Wins where the player planned a target move, executed a target move and recognized success — '+range(intendedWin)+'.',
    'Off-target plans — '+range(offTargetPlan)+'. Target plans followed by other moves — '+range(missedExecution)+'.',
    'Wins with other moves — '+range(alternateWin)+'. Target moves that lost — '+range(targetFailed)+'. Misread outcomes — '+range(misread)+'.',
    'Counts can overlap. These observations alone do not establish a cause.',
    next[0]?.prompt ?? (incomplete ? 'Recover missing observations before drawing a conclusion.' : 'Change the situation and check whether the player adapts.'),
  ].join(' ');
  return {total:rows.length,incomplete,counts,next,summary};
}
