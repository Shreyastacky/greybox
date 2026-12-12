import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeMatchmaking, queueCollectionPlan, compareQueueQuestion, queueForecastIssues } from '../src/matchmaking.mjs';
import { runRoast } from '../src/pipeline.mjs';
import { mockChat } from '../src/mock.mjs';

const example = JSON.parse(readFileSync(new URL('../examples/queue-replay.json',import.meta.url)));

test('a proposed queue timeout is distinct from a prediction of how long people will wait', () => {
  assert.equal(queueForecastIssues('Strangers will experience total queue abandonment.').length,1);
  assert.equal(queueForecastIssues('Public matchmaking will strand new players.').length,1);
  assert.equal(queueForecastIssues('Public matchmaking will leave two strangers waiting alone in empty lobbies until they quit.').length,1);
  assert.equal(queueForecastIssues('A waiting player will disconnect within three minutes.').length,1);
  assert.deepEqual(queueForecastIssues('Test a timeout of 90 seconds. Record who leaves before it expires.'),[]);
  assert.deepEqual(queueForecastIssues('Two players left after 30 seconds in the observed test.'),[]);
});

test('pooling can lose matches for some attempts even when the total improves', () => {
  const { current,candidate,gained,lost } = analyzeMatchmaking(example);
  assert.deepEqual(current.counts,{ matched:2,timedOut:3,withdrew:1,waiting:1 });
  assert.deepEqual(candidate.counts,{ matched:4,timedOut:1,withdrew:1,waiting:1 });
  assert.deepEqual(gained,[2,5,6]);
  assert.deepEqual(lost,[3]);
  assert.equal(current.matchedWaitP90Seconds,8);
  assert.equal(candidate.matchedWaitP90Seconds,4);
  assert.equal(current.attempts[6].waitSeconds,5);
  assert.equal(compareQueueQuestion('what if we merge queues and change timeout',example),null);
});

test('arrival ties, expiry, withdrawal, zero timeouts and observation cutoffs are explicit', () => {
  const run = (arrivals,timeoutSeconds = 10) => analyzeMatchmaking({ groupSize:2,endSeconds:12,
    current:{ pooling:'shared',timeoutSeconds },arrivals }).current;
  assert.equal(run([]).matchedWaitP90Seconds,null);
  assert.deepEqual(run([{ atSeconds:10 },{ atSeconds:0,leaveAtSeconds:10 }]).attempts.map(a => a.waitSeconds),[0,10]);
  assert.equal(run([{ atSeconds:0,leaveAtSeconds:10 }]).attempts[0].status,'withdrew');
  assert.equal(run([{ atSeconds:0,leaveAtSeconds:12 }]).attempts[0].status,'timedOut');
  assert.deepEqual(run([{atSeconds:12},{atSeconds:12},{atSeconds:12}],0).attempts.map(a => a.status),['matched','matched','timedOut']);
  assert.equal(run([{atSeconds:0,leaveAtSeconds:9},{atSeconds:10}]).matches,0);
  assert.equal(run([{atSeconds:2}]).attempts[0].status,'timedOut');
});

test('event replay agrees with an independent second-by-second queue across 200 synthetic sessions', () => {
  let seed = 17;
  function draw(max) {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return seed % max;
  }
  for (let trial = 0; trial < 200; trial++) {
    const groupSize = 2+draw(4);
    const timeoutSeconds = draw(10);
    const arrivals = Array.from({length:draw(35)},() => {
      const atSeconds = draw(21);
      return { atSeconds,pool:String(draw(3)),...(draw(3) ? {} : { leaveAtSeconds:atSeconds+draw(21-atSeconds) }) };
    });
    const expected = arrivals.map(a => ({ status:'waiting',waitSeconds:20-a.atSeconds }));
    const queues = [[],[],[]];
    for (let time = 0; time <= 20; time++) {
      arrivals.forEach((a,i) => { if (a.atSeconds === time) queues[a.pool].push(i); });
      for (const queue of queues) {
        while (queue.length >= groupSize) {
          for (const i of queue.splice(0,groupSize)) expected[i] = { status:'matched',waitSeconds:time-arrivals[i].atSeconds };
        }
        for (let j = queue.length-1; j >= 0; j--) {
          const i = queue[j];
          const waitSeconds = time-arrivals[i].atSeconds;
          const left = arrivals[i].leaveAtSeconds === time;
          if (left || waitSeconds === timeoutSeconds) {
            expected[i] = { status:left ? 'withdrew' : 'timedOut',waitSeconds };
            queue.splice(j,1);
          }
        }
      }
    }
    const result = analyzeMatchmaking({ groupSize,endSeconds:20,current:{pooling:'separate',timeoutSeconds},arrivals });
    assert.deepEqual(result.current.attempts.map(({status,waitSeconds}) => ({status,waitSeconds})),expected);
  }
});

test('invalid queue configurations and malformed trace rows are rejected at admission', () => {
  for (const change of [{ groupSize:1 },{ endSeconds:-1 },{ arrivals:[{atSeconds:12,leaveAtSeconds:7}] },
    { arrivals:[{atSeconds:66}] },{arrivals:Array(1001).fill({atSeconds:0})},{ candidate:{pooling:'shared',timeoutSeconds:0.2} },
    { arrivals:[{atSeconds:0,player:'private name'}] },{arrivals:null}]) {
    assert.throws(() => analyzeMatchmaking({...example,...change}),{status:400});
  }
});

test('a sparse public queue prompts a measurement plan, raw queue labels stay out of model calls', async () => {
  const pitch = 'Strangers navigate a maze through public matchmaking. We expect a handful of players.';
  assert.match(queueCollectionPlan(pitch),/empty public queue/);
  assert.equal(queueCollectionPlan('We have no public matchmaking and few players.'),null);
  assert.equal(queueCollectionPlan('A small team builds a local card game.'),null);
  const requests = [];
  const client = {chat:async req => { requests.push(req); return mockChat(req); }};
  const result = await runRoast(client,{pitch,context:{matchmaking:{...example,arrivals:[{atSeconds:0,pool:'studio-private-pool'}]}}});
  assert.equal(result.matchmaking.kind,'replay');
  assert.ok(requests.every(r => !r.user.includes('studio-private-pool')));
  assert.match(requests.find(r => r.stage === 'draft').user,/matched 0 of 1/);
  assert.equal(JSON.parse(requests.find(r => r.stage === 'audit').user).matchmaking.summary,result.matchmaking.summary);
});

test('the entry experiment and the in-game decision go through the same acceptance reader', async () => {
  const pitch = 'Four strangers solve a maze together. We rely on public matchmaking and expect very few players at first.';
  const audited = [];
  const client = { chat:async req => {
    const reply = await mockChat(req);
    if (req.stage === 'draft') {
      const draft = JSON.parse(reply);
      draft.points.length = 1;
      draft.verdict = 'Every player will quit the public queue.';
      draft.points[0].evidence.lesson = 'A waiting player will disconnect within three minutes.';
      return draft;
    }
    if (req.stage === 'audit') audited.push(JSON.parse(req.user).candidate);
    return reply;
  }};
  const review = await runRoast(client,{pitch});
  assert.equal(review.matchmaking.kind,'collection');
  assert.deepEqual(audited.at(-1),review.output);
  assert.match(review.output.verdict,/Measure whether/);
  assert.match(review.output.points[1].evidence.lesson,/next compatible arrival/);
  assert.equal(review.output.points.length,2);
  assert.ok(pitch.includes(review.output.points[0].anchor));
  assert.match(review.output.points[0].cheap_test,/independent joins/);
});
