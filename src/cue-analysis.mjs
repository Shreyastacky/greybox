import { RequestError } from './request-error.mjs';

function requireInput(ok,message) {
  if (!ok) throw new RequestError(400,message);
}
function fields(value,keys) {
  requireInput(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(k=>keys.includes(k)), 'Unexpected fields in the cue analysis.');
}
function label(value) {
  requireInput(typeof value === 'string' && value.trim() && value.length <= 64 &&
    !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value),'Give each label 1–64 characters on one line.');
  return value.trim().replace(/\s+/gu,' ');
}
function names(raw,min) {
  requireInput(Array.isArray(raw) && raw.length >= min && raw.length <= 8,
    'Supply between ' + min + ' and 8 names.');
  const list = raw.map(label);
  requireInput(new Set(list.map(n=>n.toLowerCase())).size === list.length,'Use distinct names.');
  return list;
}

// Integer bounds keep every weighted total, difference and tie exact.
export function cueInputs(raw) {
  fields(raw,['actions','cues','visible','situations']);
  const actions = names(raw.actions,2);
  const cues = names(raw.cues,1);
  const visible = names(raw.visible,0);
  requireInput(visible.every(c=>cues.includes(c)),'Visible cues must match the supplied cue names.');
  requireInput(Array.isArray(raw.situations) && raw.situations.length >= 2 && raw.situations.length <= 64,
    'Supply 2–64 situations for the same decision.');
  const situations = raw.situations.map(row=>{
    fields(row,['name','signals','scores','weight']);
    const weight = row.weight === undefined ? 1 : row.weight;
    requireInput(Number.isInteger(weight) && weight >= 1 && weight <= 100000,'Use whole weights from 1 to 100000.');
    requireInput(Array.isArray(row.signals) && row.signals.length === cues.length,'Supply one signal per cue.');
    requireInput(Array.isArray(row.scores) && row.scores.length === actions.length &&
      row.scores.every(n=>Number.isInteger(n) && Math.abs(n)<=1000000),
      'Supply one whole score from -1000000 to 1000000 per action.');
    return {name:label(row.name),signals:row.signals.map(label),scores:[...row.scores],weight};
  });
  requireInput(new Set(situations.map(r=>r.name.toLowerCase())).size === situations.length,'Use distinct situation names.');
  return { actions,cues,visible,situations };
}

const members = (names,mask) => names.filter((_,i)=>mask & (1<<i));
function winners(values) {
  const high = Math.max(...values);
  return values.reduce((mask,n,i)=>n === high ? mask | (1<<i) : mask,0);
}

// A conflict can require three or more situations if actions tie. Remove
// redundant rows while the remaining rows still share no optimal action.
function witness(group,actions) {
  const rows = group.slice();
  for (let i=rows.length-1; i>=0; i--) {
    const common = rows.reduce((mask,r,j)=>j === i ? mask : mask & r.best,-1);
    if (!common) rows.splice(i,1);
  }
  return rows.map(r=>({situation:r.name,bestActions:members(actions,r.best)}));
}

export function analyzeCues(raw) {
  const { cues,actions,situations,visible } = cueInputs(raw);
  const current = cues.reduce((mask,c,i)=>visible.includes(c) ? mask | (1<<i) : mask,0);
  const all = (1<<cues.length)-1;
  const weight = situations.reduce((s,r)=>s+r.weight,0);
  const rows = situations.map(r=>({ ...r,signals:[...r.signals],best:winners(r.scores),
    weighted:r.scores.map(n=>n*r.weight),maximum:Math.max(...r.scores)*r.weight }));
  const perfect = rows.reduce((s,r)=>s+r.maximum,0);
  // Code each signal value as a small integer to avoid repeated string
  // comparisons. At most 64^8 distinct tuples, within safe integer range.
  for (let i=0; i<cues.length; i++) {
    const codes = new Map();
    for (const row of rows) {
      const signal = row.signals[i];
      if (!codes.has(signal)) codes.set(signal,codes.size);
      row.signals[i] = codes.get(signal);
    }
  }
  const totals = [];
  const policies = new Map();
  for (let mask=0; mask<=all; mask++) {
    const groups = new Map();
    for (const row of rows) {
      let key = 0;
      for (let i=0; i<cues.length; i++) if (mask & (1<<i)) key = 64*key + row.signals[i];
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(row);
    }
    const details = mask === 0 || mask === current || mask === all;
    const choices = [];
    let total = 0;
    for (const group of groups.values()) {
      const scores = actions.map((_,i)=>group.reduce((sum,r)=>sum+r.weighted[i],0));
      const value = Math.max(...scores);
      total += value;
      if (details) {
        const loss = group.reduce((s,r)=>s+r.maximum,0)-value;
        choices.push({ situations:group.map(r=>r.name),bestActions:members(actions,winners(scores)),
          weightedLoss:loss,...(loss ? {conflict:witness(group,actions)} : {}) });
      }
    }
    totals.push(total);
    if (details) policies.set(mask,choices);
  }
  // With more information the player can always reuse the old policy.
  // A subset is minimal iff removing any one member sacrifices value.
  function minimal(mask) {
    const sets = [];
    for (let sub=0; sub<=mask; sub++) {
      if ((sub & mask) !== sub || totals[sub] !== totals[mask]) continue;
      if (cues.every((_,i)=>!(sub & (1<<i)) || totals[sub ^ (1<<i)] < totals[sub])) sets.push(members(cues,sub));
    }
    return sets.sort((a,b)=>a.length-b.length);
  }
  const view = mask => ({visible:members(cues,mask),weightedScore:totals[mask],meanScore:totals[mask]/weight,
    gapToPerfect:perfect-totals[mask],minimalSets:minimal(mask),choices:policies.get(mask)});
  const required = cues.reduce((mask,_,i)=>totals[current & ~(1<<i)] < totals[current] ? mask | (1<<i) : mask,0);
  const changes = cues.map((cue,i)=>{
    const bit = 1<<i;
    const next = current ^ bit;
    const lost = cues.reduce((mask,_,j)=>{
      const candidate = 1<<j;
      return (required & next & candidate) && totals[next & ~candidate] === totals[next] ? mask | candidate : mask;
    },0);
    return {cue,visible:Boolean(current & bit),alone:totals[bit],weightedDelta:totals[next]-totals[current],
      lostDependencies:members(cues,lost),canIgnoreTogether:lost !== 0 && totals[next & ~lost] === totals[next]};
  });
  const result = {weight,perfect,fixed:view(0),current:view(current),all:view(all),changes};
  result.playtest = buildTest(result,rows,actions);
  return { ...result,summary:cueBrief(result) };
}

function buildTest({current,changes,fixed,perfect},rows,actions) {
  const conflict = current.choices.filter(c=>c.conflict).sort((a,b)=>b.weightedLoss-a.weightedLoss)[0];
  if (conflict) {
    return { kind:'indistinguishable',cases:conflict.conflict,
      instructions:'Run these situations in mixed order. Ask what the player can tell before the move. If someone consistently distinguishes them, look for a cue missing from the table. Otherwise try one additional clue and repeat.' };
  }
  if (fixed.weightedScore === perfect) {
    return {kind:'fixed',actions:fixed.choices[0].bestActions,
      instructions:'Try a whole session repeating one of the listed fixed moves. If it ever falls short, add the missing situation or cost. If it keeps winning, change a payoff before adding hints.'};
  }
  // If a new cue bypasses a necessary one, isolate that exact dependency
  // with all other current cues held constant. Otherwise use a minimal set.
  const bypass = changes.find(c=>!c.visible && c.lostDependencies.length);
  const subset = bypass ? current.visible : current.minimalSets[0];
  const cue = bypass?.lostDependencies[0] ?? subset.find(c=>changes.some(d=>d.cue === c && d.weightedDelta < 0)) ?? subset[0];
  const held = subset.filter(c=>c!==cue);
  const indices = changes.flatMap(({cue:c},i)=>held.includes(c) ? [i] : []);
  for (const row of rows) {
    const group = rows.filter(other=>indices.every(i=>row.signals[i] === other.signals[i]));
    if (group.reduce((mask,r)=>mask & r.best,-1)) continue;
    const cases = witness(group,actions);
    const instructions = 'Show only ' + subset.join(' and ') + '. Vary ' + cue +
      (held.length ? ' while holding the other shown cues fixed.' : '.') +
      ' Ask for a prediction before each move. Record the move and score. Reverse trial order for the next player.';
    if (bypass) {
      const challenge = 'Repeat with ' + cue + ' hidden. Then keep it hidden and add ' + bypass.cue +
        '. Use fresh players or shuffle repeated trials to limit memorization. If correct moves consistently return, treat the new cue as a likely substitute for ' +
        cue + '. Otherwise check whether players understood it.';
      return {kind:'switch',cue,held,hide:[],cases,replacement:bypass.cue,instructions:instructions+' '+challenge};
    }
    return {kind:'switch',cue,held,hide:current.visible.filter(c=>!subset.includes(c)),cases,
      instructions:instructions+' If the move stays fixed, check whether the player noticed the change and understood its consequence.'};
  }
  throw new Error('A necessary cue must distinguish conflicting actions.');
}

function dependencyChange(change) {
  const {lostDependencies:lost,canIgnoreTogether} = change;
  if (!lost.length) return '';
  if (lost.length === 1) return ' Ignoring ' + lost[0] + ' would cost no additional points.';
  if (canIgnoreTogether) return ' The player can ignore ' + lost.join(' and ') + ' together and still reach that score.';
  return ' The player can now ignore any one of these at a time — ' + lost.join(', ') + '.';
}

function cueBrief({weight,perfect,fixed,current,all,changes,playtest}) {
  const lines = ['The best fixed move (' + fixed.choices[0].bestActions.join(' or ') +
    ') scores ' + fixed.weightedScore + ' across ' + weight + ' weighted decisions. Using ' + (current.visible.join(' + ') || 'no cues') +
    ' gives a best score of ' + current.weightedScore + '. With perfect information the maximum is ' + perfect + '.'];
  if (!current.minimalSets[0].length) lines.push('A fixed move matches the best score possible with current cues.');
  else if (current.minimalSets[0].length < current.visible.length)
    lines.push('You can reach that score with just ' + current.minimalSets[0].join(' + ') + '.');
  if (playtest.kind === 'indistinguishable') lines.push('The player sees identical cues yet no single move is best in all these situations. ' +
    playtest.cases.map(c=>c.situation + ' → ' + c.bestActions.join(' or ')).join(' / ') + '.');
  if (current.gapToPerfect) lines.push('All listed cues together score ' + all.weightedScore + ', leaving a gap of ' + all.gapToPerfect + '.');
  for (const change of changes) {
    const {cue,visible,weightedDelta} = change;
    lines.push((visible ? 'Hiding ' : 'Revealing ') + cue + (weightedDelta ? ' changes the score to ' + (current.weightedScore+weightedDelta) + '.' : ' leaves the score unchanged.') + (visible ? '' : dependencyChange(change)));
  }
  if (playtest.kind === 'switch') lines.push('Try ' + playtest.cases.map(c=>c.situation + ' → ' + c.bestActions.join(' or ')).join(' / ') + '.');
  lines.push(playtest.instructions);
  lines.push('These are optimal scores under the supplied rules and weights. Actual player behavior needs a playtest.');
  return lines.join(' ');
}

export function cueQuestion(question,input) {
  if (!input) return null;
  const match = /^what if we (hide|remove|reveal|show) (.+)$/.exec(question);
  if (!match) return null;
  const cue = input.cues.find(c=>c.toLowerCase() === match[2]);
  if (!cue) return null;
  const reveal = ['reveal','show'].includes(match[1]);
  const before = analyzeCues(input);
  const change = before.changes.find(c=>c.cue === cue);
  const original = before.current.weightedScore;
  if (change.visible === reveal) return {source:'cues',answer:cue + ' is already ' + (reveal?'visible':'hidden') + '. The best weighted score is ' + original + '.'};
  const visible = input.cues.filter(c=>c===cue ? reveal : input.visible.includes(c));
  const delta = change.weightedDelta;
  const score = delta ? 'changes from ' + original + ' to ' + (original+delta) : 'stays at ' + original;
  const shortcut = reveal && change.alone === original+delta ? ' ' + cue + ' alone is enough to get that score.' : '';
  return {source:'cue_comparison',visible,delta,lostDependencies:change.lostDependencies,canIgnoreTogether:change.canIgnoreTogether,
    answer:'The best weighted score ' + score + '.' + shortcut + dependencyChange(change)};
}

// For a finding about losing a dependency, derive the recommendation,
// cost and test from the same intervention before sending it to audit.
export function groundCueTest(candidate,playtest) {
  if (!playtest?.replacement) return candidate;
  const words = text => ' '+text.toLowerCase().replace(/\bautomatic\b/g,'auto').replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
  const label = words(playtest.replacement);
  if (label.trim().length < 3) return candidate;
  const index = candidate.points.findIndex(p =>
    [p.title,p.problem,p.cheap_test].some(text=>words(text).includes(label)) &&
    /\b(?:redundan\w*|unnecessary|ignor\w*|bypass\w*|obsolet\w*|replac\w*|dependenc\w*|irrelevant|useless|instead of|no longer)\b/i.test(p.title+' '+p.problem));
  if (index<0) return candidate;
  const cases=playtest.cases.map(c=>c.situation).join(' / ');
  const points=candidate.points.slice();
  const {cue,replacement}=playtest;
  points[index]={...points[index],
    title:replacement+' can replace '+cue,
    problem:'A player can reach the best score without '+cue+' once '+replacement+' is visible. A high score alone could hide the loss of that interaction.',
    fix:'If '+cue+' must matter, show '+replacement+' as feedback only after the move is locked in.',
    tradeoff:'Delayed feedback can help on the next attempt, but it cannot rescue a mistake on this one.',
    cheap_test:'Use '+cases+'. '+playtest.instructions,
    evidence:{source_id:null,game:'',lesson:'With '+cue+' hidden, players who repeat a move will switch to the correct moves when '+replacement+' appears.'}};
  return {...candidate,points};
}
