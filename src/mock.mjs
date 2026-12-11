// A fake model for testing the harness end to end without an API key.
// Its outputs are deliberately shaped so the stages are distinguishable:
// baseline = chatbot slop, draft = one good point + one sloppy point, critic = cuts the sloppy point.
// Mock scores mean nothing about real quality.

const BASELINE_TEXT = `What a great idea! This concept has a lot of potential and could really resonate with players.

Here are some suggestions to make it even more immersive and engaging:
1. Consider adding a crafting system to deepen the gameplay.
2. Procedurally generated levels would add replayability.
3. You might want to add multiplayer so friends can play together.
4. A rich story would give players a sense of progression.
5. Make sure the core loop is fun and rewarding.

At the end of the day, playtest it a lot and iterate until it feels right. Good luck!`;

function pitchFrom(user) {
  return (user.match(/^Pitch: (.*)$/m)?.[1] ?? 'your game').trim();
}

function keyTerms(pitch) {
  const words = pitch.toLowerCase().match(/[a-z][a-z-]{5,}/g) ?? [];
  return [...new Set(words)].slice(0, 5);
}

function jsonAfter(label, user) {
  const i = user.indexOf(label);
  if (i === -1) return null;
  const rest = user.slice(i + label.length).split('\nLinter flags:')[0];
  const start = rest.indexOf('{');
  const end = rest.lastIndexOf('}');
  try { return JSON.parse(rest.slice(start, end + 1)); } catch { return null; }
}

export async function mockChat({ stage, user }) {
  const pitch = pitchFrom(user);
  const terms = keyTerms(pitch);
  const term = terms[0] ?? pitch;

  switch (stage) {
    case 'repair_experiments': {
      const { findings } = JSON.parse(user);
      return JSON.stringify(Object.fromEntries(Object.entries(findings).map(([id,p]) => [id,p.cheap_test])));
    }
    case 'repair_points': {
      const { findings } = JSON.parse(user);
      return JSON.stringify({ replacements:findings.map(({ finding }) => finding) });
    }
    case 'audit': {
      const material = JSON.parse(user);
      const experiments = material.task === 'critique' ? Object.fromEntries(material.candidate.points.map((p,i) =>
        ['P' + (i+1),{ measurement:p.cheap_test,counterexample:'' }])) : undefined;
      return JSON.stringify({ issues:[],experiments,checks:material.requirements.map((_,id)=>({id,preserved:true,reason:'Mock check.'})) });
    }
    case 'followup': {
      const data = JSON.parse(user);
      const point = data.critique.points[0];
      return `Demo response about "${point.anchor}": ${point.cheap_test}`;
    }

    case 'baseline':
      return BASELINE_TEXT;

    case 'extract':
      return JSON.stringify({
        title: 'Mock title',
        fantasy: `Be the one who masters the ${term}.`,
        verbs: ['explore', 'decide'],
        core_loop: ['prepare', 'act', 'recover'],
        session_shape: 'unknown',
        constraints: { platform: 'unknown', team: 'unknown', timeline: 'unknown', other: '' },
        references: [],
        key_terms: terms,
        unknowns: [],
        clarification_questions: [],
        decision_anchor: pitch,
        commitments: [],
        decision_tests: [],
      });

    case 'draft':
      return JSON.stringify({
        verdict: `Everything hinges on whether the ${term} is a decision or a chore.`,
        protect: null,
        points: [
          {
            title: `The ${term} has no decision in it`,
            anchor: term,
            problem: `The ${term} repeats the same way every time, so by the third run the player is executing, not choosing.`,
            evidence: { source_id: null, game: '', lesson: 'If both choices have the same cost, testers will repeat their opening move.' },
            tradeoff: 'Adds tuning work and one more system to explain.',
            fix: `Make two variables of the ${term} change each run and force the player to pick which one to address.`,
            cheap_test: 'Paper prototype 3 runs with dice for the variables; if testers stop thinking by run 3, it failed.',
            impact: 'high',
          },
          {
            title: 'Add more content',
            anchor: 'overall game',
            problem: 'The world could be more immersive and engaging.',
            evidence: { game: 'Minecraft', lesson: 'Players love procedural worlds.' },
            tradeoff: '',
            fix: 'Add procedural generation for replayability.',
            cheap_test: 'Iterate until it feels right.',
            impact: 'medium',
          },
        ],
        questions: [],
      });

    case 'critic':
    case 'repair': {
      const draft = jsonAfter('Draft critique:', user) ?? JSON.parse(await mockChat({ stage: 'draft', user }));
      const points = draft.points ?? [];
      const keep = points.filter((p) => p.title !== 'Add more content');
      return JSON.stringify({
        reviews: points.map((p, i) => {
          const cut = !keep.includes(p);
          return {
            point: i,
            swap_test: { tried_on: 'Hades', result: cut ? 'fail' : 'pass' },
            violations: cut ? ['S1', 'S2', 'S3', 'S7'] : [],
            dubious_evidence: false,
            action: cut ? 'cut' : 'keep',
            note: cut ? 'Generic feature reflex; fits any game.' : 'Anchored and testable.',
          };
        }),
        final: { ...draft, points: keep },
      });
    }

    case 'judge': {
      const ids = [...new Set(user.match(/\bm\d+\b/g) ?? [])];
      const critique = user.slice(user.indexOf('Critique to score:'));
      const structured = critique.includes('"points"');
      const sloppy = /procedural|immersive|great idea/i.test(critique);
      const s = !structured ? 2 : sloppy ? 3 : 4;
      return JSON.stringify({
        scores: { specificity: s, evidence: s, actionability: s, insight: s, scope_fit: s, voice: s },
        must_notice_hits: structured ? ids.slice(0, 1) : [],
        slop_found: sloppy ? [{ cat: 'S2', quote: 'procedural generation for replayability' }] : [],
        dubious_references: [],
        summary: `mock judge (${!structured ? 'baseline' : sloppy ? 'draft' : 'full'})`,
      });
    }

    default:
      throw new Error(`mock: unknown stage "${stage}"`);
  }
}
