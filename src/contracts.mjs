const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string';
const strings = value => Array.isArray(value) && value.every(string);
const fields = (value, keys) => record(value) && keys.every(k => string(value[k]));
const text = { type: 'string' };
const nullableText = { type: ['string', 'null'] };
const list = items => ({ type: 'array', items });
const shape = properties => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });

export function designSchema(spans) {
  const ids = Object.keys(spans);
  // Avoid repeating a very large enum for unusual, sentence-dense briefs.
  const ref = ids.length && ids.length <= 128 ? { type:'string',enum:ids } : text;
  return shape({
    title:text, fantasy:text, verbs:list(text), core_loop:list(text), session_shape:text,
    constraints:shape({platform:text, team:text, timeline:text, other:text}),
    references:list(text), key_terms:list(text), unknowns:list(text), decision_anchor:{anyOf:[ref,{type:'null'}]},
    clarification_questions:{ ...list(text),maxItems:2 }, commitments:{ ...list(ref),maxItems:4 },
    decision_tests:{ ...list(shape({ anchor:ref, intended:text, shortcut:text, observation:text })),maxItems:2 },
  });
}

export function candidateSchema(cards, edited = false) {
  const prediction = shape({ prediction: { ...text, description:'A qualitative, observable action under the stated rule. Put proposed numerical cutoffs in cheap_test.' } });
  const evidence = cards.length ? { anyOf: [
    prediction, shape({ source_id: { type: 'string', enum: cards.map(c => c.id) }, lesson: text }),
  ] } : prediction;
  const candidate = shape({ verdict: text, protect: nullableText, protect_anchor: nullableText,
    points: list(shape({ title: text, anchor: text, problem: text, evidence, tradeoff: text, fix: text, cheap_test: text,
      impact: { type: 'string', enum: ['high','medium','low'] } })), questions: list(text) });
  return edited ? shape({ reviews: list(shape({ point: { type: 'integer' }, action: { type: 'string', enum: ['keep','rewrite','cut'] }, note: text })), final: candidate }) : candidate;
}

// Arrays preserve the order of the requested replacements. The backend owns
// their indexes so a writer cannot delete or reorder an unaffected finding.
export function pointRepairSchema(cards) {
  return shape({ replacements: candidateSchema(cards).properties.points });
}
function isEvidence(e) {
  if (!record(e)) return false;
  if ('prediction' in e) return typeof e.prediction === 'string' && e.prediction.trim().length > 0 &&
    !('game' in e) && !('source_id' in e) && !('lesson' in e);
  return string(e.lesson) && (string(e.game) || (e.game === undefined && string(e.source_id)));
}

export function isDesign(d) {
  return fields(d, ['title', 'fantasy', 'session_shape']) &&
    fields(d.constraints, ['team', 'platform', 'timeline', 'other']) &&
    (d.decision_anchor === null || (string(d.decision_anchor) && d.decision_anchor.trim().length > 0)) &&
    strings(d.commitments) && d.commitments.length <= 4 &&
    Array.isArray(d.decision_tests) && d.decision_tests.length <= 2 &&
    d.decision_tests.every(probe => fields(probe, ['anchor','intended','shortcut','observation']) &&
      Object.values(probe).every(v => typeof v === 'string' && v.trim().length > 0)) &&
    strings(d.clarification_questions) && d.clarification_questions.length <= 2 &&
    d.clarification_questions.every(q => q.trim().length > 0 && q.length <= 400) &&
    ['verbs', 'core_loop', 'key_terms', 'references', 'unknowns'].every(k => strings(d[k]));
}

export function isCritique(c) {
  return record(c) && string(c.verdict) && c.verdict.trim().length > 0 &&
    (c.protect === null || string(c.protect)) && (c.protect_anchor == null || string(c.protect_anchor)) && strings(c.questions) &&
    Array.isArray(c.points) && c.points.every(p =>
      fields(p, ['title', 'anchor', 'problem', 'tradeoff', 'fix', 'cheap_test']) &&
      isEvidence(p.evidence) && ['high', 'medium', 'low'].includes(p.impact));
}

export function isReview(r) {
  return record(r) && isCritique(r.final) && r.final.points.length >= 1 && r.final.points.length <= 3 &&
    Array.isArray(r.reviews) && r.reviews.every(v => record(v) && Number.isInteger(v.point) &&
      ['keep', 'rewrite', 'cut'].includes(v.action) && string(v.note));
}
