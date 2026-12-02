// Deterministic slop linter. Free, instant, and the same every time.
// It catches the obvious tells; the critic model handles judgement calls.
import { PHRASE_RULES } from './taxonomy.mjs';

// Fields that quote the user or name games are not Greybox's own prose.
const SKIP_KEYS = new Set(['anchor', 'game', 'impact']);

const STOPWORDS = new Set(
  'the a an and or but with that this they them their there then than your you for from into onto about over under what when where which while will would could should have has had been being make makes made more most less very just only also each every some such game games player players play'.split(' ')
);

const CONCRETE_TEST = /\d|weekend|hour|day|paper|greybox|grey-box|prototype|playtest|tester|friends|session|card|dice|spreadsheet|record|watch/i;

function collectText(value, path = '', out = []) {
  if (typeof value === 'string') { out.push({ path: path || 'text', text: value }); return out; }
  if (Array.isArray(value)) { value.forEach((v, i) => collectText(v, `${path}[${i}]`, out)); return out; }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (SKIP_KEYS.has(k)) continue;
      collectText(v, path ? `${path}.${k}` : k, out);
    }
  }
  return out;
}

function stems(text) {
  return (text.toLowerCase().match(/[a-z][a-z'-]{3,}/g) ?? [])
    .filter((w) => !STOPWORDS.has(w))
    .map((w) => w.slice(0, 5));
}

/**
 * Lint a critique.
 * @param {object|string} output  A Greybox critique object, or free text (baseline).
 * @param {{ pitchText?: string, keyTerms?: string[] }} ctx
 */
export function lintCritique(output, ctx = {}) {
  const hits = [];
  const add = (rule, cat, severity, where, text) => hits.push({ rule, cat, severity, where, text });

  for (const { path, text } of collectText(output)) {
    for (const r of PHRASE_RULES) {
      const m = text.match(r.re);
      if (m) add(r.id, r.cat, r.severity, path, m[0]);
    }
  }

  if (output && typeof output === 'object') {
    const points = Array.isArray(output.points) ? output.points : null;
    if (!points || points.length === 0) add('no-points', 'S6', 'hard', 'points', 'no critique points');
    else {
      if (points.length > 3) add('too-many-points', 'S6', 'hard', 'points', `${points.length} points (max 3)`);
      const pitchStems = new Set(stems(`${ctx.pitchText ?? ''} ${(ctx.keyTerms ?? []).join(' ')}`));
      points.forEach((p, i) => {
        const at = `points[${i}]`;
        if (!p?.evidence?.game && !(p?.evidence?.source_id === null && p?.evidence?.lesson?.trim())) {
          add('no-evidence', 'S8', 'hard', at, 'missing sourced analogy or testable hypothesis');
        }
        if (!p?.tradeoff) add('no-tradeoff', 'S7', 'hard', at, 'no tradeoff');
        if (!p?.fix) add('no-fix', 'S10', 'hard', at, 'no fix');
        if (!p?.cheap_test) add('no-cheap-test', 'S10', 'hard', at, 'no cheap test');
        else if (!CONCRETE_TEST.test(p.cheap_test)) add('vague-test', 'S10', 'soft', `${at}.cheap_test`, p.cheap_test.slice(0, 80));
        if (pitchStems.size) {
          const anchorStems = stems(`${p?.anchor ?? ''} ${p?.problem ?? ''}`);
          if (!anchorStems.some((s) => pitchStems.has(s))) {
            add('anchor-not-in-pitch', 'S1', 'soft', at, 'point never touches a term from the pitch');
          }
        }
      });
    }
    if (Array.isArray(output.questions) && output.questions.length > 2) {
      add('too-many-questions', 'S6', 'soft', 'questions', `${output.questions.length} questions (max 2)`);
    }
  }

  const hard = hits.filter((h) => h.severity === 'hard').length;
  const soft = hits.length - hard;
  return { hits, hard, soft, penalty: hard * 3 + soft };
}
