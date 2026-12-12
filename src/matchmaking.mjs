import { RequestError } from './request-error.mjs';

function integer(value, minimum, maximum, label) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RequestError(400,`${label} must be a whole number from ${minimum} to ${maximum}.`);
  }
  return value;
}

function fields(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !allowed.includes(k))) {
    throw new RequestError(400,'Invalid fields in ' + label + '.');
  }
}

function policy(raw) {
  fields(raw,['pooling','timeoutSeconds'],'queue policy');
  if (!['separate','shared'].includes(raw.pooling)) throw new RequestError(400,'Choose separate or shared queues.');
  return { pooling:raw.pooling, timeoutSeconds:integer(raw.timeoutSeconds,0,2147483647,'Queue timeout in seconds') };
}

export function matchmakingInputs(raw) {
  fields(raw,['groupSize','endSeconds','current','candidate','arrivals'],'matchmaking replay');
  const groupSize = integer(raw.groupSize,2,128,'Players per match');
  const endSeconds = integer(raw.endSeconds,0,2147483647,'Observation end in seconds');
  if (!Array.isArray(raw.arrivals) || raw.arrivals.length > 1000) throw new RequestError(400,'Supply up to 1000 queue arrivals.');
  const arrivals = raw.arrivals.map(a => {
    fields(a,['atSeconds','pool','leaveAtSeconds'],'queue arrival');
    const atSeconds = integer(a.atSeconds,0,endSeconds,'Arrival time');
    const pool = a.pool === undefined ? 'default' : a.pool;
    if (typeof pool !== 'string' || !pool.trim() || pool.length > 64) throw new RequestError(400,'A queue label must contain 1 to 64 characters.');
    return { atSeconds,pool:pool.trim(), ...(a.leaveAtSeconds === undefined ? {} :
      {leaveAtSeconds:integer(a.leaveAtSeconds,atSeconds,endSeconds,'Withdrawal time')}) };
  });
  return { groupSize,endSeconds,current:policy(raw.current),...(raw.candidate === undefined ? {} : {candidate:policy(raw.candidate)}),arrivals };
}

function replay({ arrivals,groupSize,endSeconds }, rule) {
  const events = [];
  const attempts = arrivals.map((a,index) => {
    const deadline = a.atSeconds + rule.timeoutSeconds;
    const withdrew = a.leaveAtSeconds !== undefined && a.leaveAtSeconds <= deadline;
    const exit = withdrew ? a.leaveAtSeconds : deadline;
    events.push({ time:a.atSeconds,index,join:true });
    if (exit <= endSeconds) events.push({ time:exit,index,join:false,status:withdrew ? 'withdrew' : 'timedOut' });
    return { attempt:index+1,status:'waiting',waitSeconds:endSeconds-a.atSeconds };
  });
  // Match arrivals at a boundary before expiring that second's waiters.
  events.sort((a,b) => a.time-b.time || Number(b.join)-Number(a.join) || a.index-b.index);
  const queues = new Map();
  let matches = 0;
  const waits = [];
  for (const event of events) {
    const { time,index } = event;
    const key = rule.pooling === 'shared' ? '' : arrivals[index].pool;
    if (!queues.has(key)) queues.set(key,new Set());
    const queue = queues.get(key);
    if (!event.join) {
      if (queue.delete(index)) Object.assign(attempts[index],{ status:event.status,waitSeconds:time-arrivals[index].atSeconds });
      continue;
    }
    queue.add(index);
    if (queue.size === groupSize) {
      matches++;
      for (const i of queue) {
        const waitSeconds = time-arrivals[i].atSeconds;
        Object.assign(attempts[i],{ status:'matched',match:matches,waitSeconds });
        waits.push(waitSeconds);
      }
      queue.clear();
    }
  }
  waits.sort((a,b) => a-b);
  const counts = { matched:0,withdrew:0,timedOut:0,waiting:0 };
  for (const a of attempts) counts[a.status]++;
  return { ...rule,matches,counts,matchedWaitP90Seconds:waits.length ? waits[Math.ceil(waits.length*.9)-1] : null,attempts };
}

export function analyzeMatchmaking(raw) {
  const input = matchmakingInputs(raw);
  const current = replay(input,input.current);
  const result = { groupSize:input.groupSize,endSeconds:input.endSeconds,total:input.arrivals.length,current };
  if (input.candidate) {
    const candidate = replay(input,input.candidate);
    const gained = [], lost = [];
    current.attempts.forEach((a,i) => {
      const wasMatched = a.status === 'matched';
      const nowMatched = candidate.attempts[i].status === 'matched';
      if (nowMatched && !wasMatched) gained.push(a.attempt);
      if (wasMatched && !nowMatched) lost.push(a.attempt);
    });
    Object.assign(result,{ candidate,gained,lost });
  }
  return result;
}

export function matchmakingBrief(result) {
  const describe = (label,scenario) => {
    const { matched,withdrew,timedOut,waiting } = scenario.counts;
    const waits = scenario.matchedWaitP90Seconds === null ? '' : ` Matched attempts had a 90th-percentile wait of ${scenario.matchedWaitP90Seconds}s.`;
    return `${label} (${scenario.pooling} queues, ${scenario.timeoutSeconds}s timeout) matched ${matched} of ${result.total} attempts in ${scenario.matches} ${scenario.matches === 1 ? 'group' : 'groups'}. ${withdrew} withdrew, ${timedOut} timed out and ${waiting} ${waiting === 1 ? 'was' : 'were'} still waiting at cutoff.${waits}`;
  };
  const lines = [`FIFO replay for groups of ${result.groupSize}, ending at ${result.endSeconds}s.`,describe('Current',result.current)];
  if (result.candidate) lines.push(describe('Candidate',result.candidate),`Across the same arrivals and withdrawals, ${result.gained.length} gained a match and ${result.lost.length} lost a match.`);
  return lines.join(' ');
}

function sparseQueueAnchor(pitch) {
  const clauses = pitch.split(/[.!?;\n]/);
  const publicQueue = clauses.find(s => /\b(?:public|automatic|random|online) matchmaking\b/i.test(s) &&
    !/\b(?:no|without|avoid|remove|disable|drop|never use|do not (?:use|support))\s+(?:\w+\s+){0,2}matchmaking\b|\bmatchmaking (?:is )?(?:disabled|unavailable|off)\b/i.test(s));
  const sparse = /\b(?:few|handful|sparse|low|small|limited)\b[^.!?\n]{0,40}\b(?:players|population|concurrency|concurrent|audience)\b|\b(?:sparse|empty|low.population) (?:lobbies|queues)\b/i.test(pitch);
  return sparse && publicQueue ? publicQueue.trim() : null;
}

export function queueCollectionPlan(pitch) {
  if (!sparseQueueAnchor(pitch)) return null;
  return 'Can strangers get into a match before they leave? Start with an empty public queue. Stagger independent arrivals and record every join, compatible pool, withdrawal and timeout. Count anyone still waiting at cutoff. Replay the same arrivals under one alternative timeout. Compare who gets a match, who loses one and how long each waits. If people still leave before a group forms, test concentrating arrivals in the same public queue before investing in more content. Preserve the required human roles. Treat a small trial as a reason to retest.';
}

// Supply a grounded first experiment when the brief explicitly identifies a
// sparse queue. The assembled review is still subject to all acceptance checks.
export function queueFinding(pitch) {
  const anchor = sparseQueueAnchor(pitch);
  if (!anchor) return null;
  return {
    title:'Who gets to start a match?',
    anchor,
    impact:'high',
    problem:'An early arrival may leave before the next compatible stranger joins. Asking only matched groups about the game hides everyone who never got to play.',
    evidence:{source_id:null,game:'',lesson:'If sparse arrivals are the bottleneck, some waits may end just before the next compatible player arrives. Check the gap between each exit and the next join.'},
    tradeoff:'A more concentrated play window gives players less freedom to join whenever they want.',
    fix:'Keep public matchmaking and the required human roles. Test whether concentrating arrivals would let more strangers play together.',
    cheap_test:[
      'Use one public queue in two short playtests with the same number of strangers.',
      'Stagger independent joins in one and invite everyone to join within a shorter window in the other. Keep group size and timeout fixed.',
      'Record each wait, withdrawal, timeout and match. Count groups that reach their first shared decision.',
      'If tighter arrivals get more people that far, repeat with a fresh group before choosing a launch window. If matches form but play stalls, test the roles next.',
    ].join('\n'),
  };
}

export function matchmakingContext(pitch, context) {
  if (context.matchmaking) return { kind:'replay',summary:matchmakingBrief(analyzeMatchmaking(context.matchmaking)) };
  const summary = queueCollectionPlan(pitch);
  return summary ? {kind:'collection',summary} : undefined;
}

// A replay can report elapsed waits, but cannot establish how long another
// player will tolerate the queue. Enforce this distinction after every edit.
export function queueForecastIssues(text) {
  const certainty = /\b(?:will (?:experience|cause|see|lead to|result in)|guarantees?|ensures?) (?:total|universal|complete|100%) (?:queue )?abandonment\b|\b(?:all players|everyone|every player) will (?:leave|quit|abandon|disconnect)\b|\b(?:no one|nobody) will (?:ever )?(?:match|play|find a match)\b/i;
  const timedExit = /\b(?:will|would|likely to|expected to)\s+(?:leave|quit|disconnect|abandon|drop out)\b[^.!?\n]{0,45}\b(?:after|within|by|before|in)\s+(?:the first )?(?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:s|seconds?|mins?|minutes?|hours?)\b/i;
  const stranded = /\b(?:will|would inevitably|is guaranteed to) (?:inevitably )?(?:strand|maroon|leave players stranded|prevent (?:any |all )?matches)\b/i;
  const forcedExit = /\bwill leave\b[^.!?\n]{0,90}\b(?:waiting|queues?|lobbies|lobby)\b[^.!?\n]{0,50}\buntil (?:they |players? )?(?:quit|disconnect|leave|give up)\b/i;
  if (!certainty.test(text) && !timedExit.test(text) && !stranded.test(text) && !forcedExit.test(text)) return [];
  return ['Arrival spacing can leave a player waiting. Treat withdrawal as a possibility and measure it. Remove predictions of universal abandonment or an exact time to quit.'];
}

// A small anticipated audience does not determine the arrival distribution
// or a player's patience. Replace only unsupported queue forecasts. All fields
// are subsequently checked by the standard acceptance reader.
export function groundQueueClaims(candidate) {
  const unsupported = text => /\b(?:matchmaking|queues?|waiting|waits?|lobby|lobbies|match|paired)\b/i.test(text) &&
    queueForecastIssues(text).length > 0;
  const verdict = unsupported(candidate.verdict)
    ? 'Measure whether enough strangers overlap in the public queue to start a session, then check what each participant contributes once play begins.'
    : candidate.verdict;
  const points = candidate.points.map(point => {
    const lesson = point.evidence.lesson;
    if (point.evidence.source_id !== null || !unsupported(lesson)) return point;
    return { ...point,evidence:{ ...point.evidence,
      lesson:'If compatible arrivals are too far apart, a waiting player may leave before a group forms. Compare withdrawal times with the next compatible arrival.' } };
  });
  return { ...candidate,verdict,points };
}

export function compareQueueQuestion(question, inputs) {
  if (!inputs) return null;
  const timeout = /^what if (?:the |our )?(?:queue |matchmaking )?timeout (?:is|was|were) (\d+) ?(?:s|seconds?)$/.exec(question);
  const pooling = /^what if we (merge|combine|share|separate|split) (?:the |our )?(?:queues|pools)$/.exec(question);
  if (!timeout && !pooling) return null;
  const candidate = { ...inputs.current };
  if (timeout) candidate.timeoutSeconds = Number(timeout[1]);
  else candidate.pooling = ['separate','split'].includes(pooling[1]) ? 'separate' : 'shared';
  const replay = analyzeMatchmaking({ ...inputs,candidate });
  return { source:'queue_comparison',answer:matchmakingBrief(replay),candidate,gained:replay.gained,lost:replay.lost };
}
