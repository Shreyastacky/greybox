import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { chatJson } from './llm.mjs';
import { loadPrompt } from './prompts.mjs';

const catalog = JSON.parse(readFileSync(new URL('../knowledge/mechanics.json', import.meta.url), 'utf8'));
const sources = new Map(catalog.map(card => [card.id, card]));
export const evidenceContext = catalog.map(({ id, game, fact }) => ({ id, game, fact }));
const common = new Set(['player','players','game','games','their','between','during','across','before','after','where','while','about','other','these','those','until','which','through','every','choose']);
const evidenceTerms = text => new Set((text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter(w => !common.has(w)).map(w => w.slice(0,5)));
const indexedEvidence = evidenceContext.map(card => ({ card, terms: evidenceTerms(card.fact) }));

export function relevantEvidence(pitch, references = []) {
  const text = [pitch,...references].join(' ').toLowerCase();
  const terms = evidenceTerms(text);
  return indexedEvidence.map(({ card, terms: source }) => {
    const name = card.game.toLowerCase();
    const named = text.includes(name) || references.some(r => r.trim().length >= 3 && name.startsWith(r.toLowerCase().trim() + ':'));
    return { card, score: (named ? 100 : 0) + [...source].filter(w => terms.has(w)).length };
  }).filter(hit => hit.score >= 2).sort((a,b) => b.score - a.score).slice(0,2).map(hit => hit.card);
}
export const qualityVersion = 'review-v9';
export const evidenceVersion = createHash('sha256').update(JSON.stringify(catalog)).digest('hex').slice(0, 12);

export class QualityError extends Error {
  constructor(issues, checks = []) {
    super('Review withheld after revision: ' + issues.join(' | '));
    this.issues = issues;
    this.checks = checks;
  }
}

export class NeedsInputError extends Error {
  constructor(questions) {
    super(questions.join(' '));
    this.questions = questions;
  }
}

function normalized(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

export function inspectCandidate(output, brief, lint) {
  const fields = brief.map(normalized).filter(Boolean);
  const quoted = value => typeof value === 'string' && normalized(value).length > 0 &&
    fields.some(field => field.includes(normalized(value)));
  const issues = lint.hits.filter(h => h.severity === 'hard').map(h => h.where + ': ' + h.rule);
  if (output.protect && !quoted(output.protect_anchor)) issues.push('protect_anchor must quote a stated feature.');
  if (output.questions.length > 2) issues.push('Ask at most two questions.');
  output.points.forEach((p, i) => {
    const at = 'Point ' + (i + 1) + ': ';
    if (!quoted(p.anchor)) issues.push(at + 'copy one continuous quote from the submitted brief as anchor.');
    if ([p.title, p.problem, p.tradeoff, p.fix, p.cheap_test, p.evidence.lesson].some(s => !s.trim())) {
      issues.push(at + 'complete every decision, experiment and evidence field.');
    }
    if (p.evidence.source_id === null && p.evidence.game === '') {
      const lesson = p.evidence.lesson.trim();
      // A numerical condition can specify a build or test arm. A forecast of
      // human behavior needs measurements before it can claim a frequency.
      const outcome = lesson.replace(/^(?:if|when|with|given)\b[^,]+,\s*/i, '');
      const quantifiedBehavior = /\b(?:\d+(?:\.\d+)?\s*(?:%|per ?cent)|(?:half|a quarter|a third))\s+of\s+(?:(?:the|all|their)\s+)?(?:players?|testers?|participants?|turns?|rounds?|sessions?|teams?|pairs?|groups?|choices?|decisions?)\b/i;
      if (quantifiedBehavior.test(outcome) && /\b(?:will|would|might|may|expect\w*|predict\w*|likely)\b/i.test(outcome) &&
          !fields.some(field => field.includes(normalized(outcome)))) {
        issues.push(at + 'state the observable behavioral prediction without an unmeasured frequency. Put a proposed decision threshold in the playtest.');
      }
      return;
    }
    if (sources.get(p.evidence.source_id)?.game !== p.evidence.game) issues.push(at + 'select a catalog ID and matching game, or use a testable hypothesis.');
  });
  return issues;
}

// Give the writer stable IDs for pieces of the actual brief. Resolving an ID
// server-side avoids a model paraphrasing a quote during successive edits.
export function indexBrief(fields) {
  const spans = {};
  let n = 0;
  for (const field of fields) {
    for (const sentence of field.match(/[^.!?\n]+[.!?]?/gu) ?? []) {
      const chunks = sentence.match(/.{1,240}(?:\s+|$)|\S+/gu) ?? [];
      for (const chunk of chunks) if (chunk.trim()) spans['B' + ++n] = chunk.trim();
    }
  }
  return spans;
}

export function resolveAnchors(output, spans) {
  const resolve = anchor => Object.hasOwn(spans, anchor) ? spans[anchor] : anchor;
  return { ...output, protect_anchor: resolve(output.protect_anchor),
    points: output.points.map(p => {
      const e = p.evidence;
      const evidence = 'prediction' in e ? { source_id: null, game: '', lesson: e.prediction } : {
        source_id: e.game === '' && (e.source_id == null || e.source_id === '') ? null : e.source_id,
        game: e.game ?? sources.get(e.source_id)?.game ?? '', lesson: e.lesson,
      };
      return { ...p, anchor: resolve(p.anchor), evidence };
    }) };
}

// Provider-supplied URLs and facts never enter the evidence record.
export function attachSources(output) {
  return { verdict: output.verdict, protect: output.protect, protect_anchor: output.protect_anchor ?? null,
    questions: output.questions, points: output.points.map(p => {
    const card = sources.get(p.evidence.source_id);
    const evidence = card
      ? { source_id: card.id, game: card.game, fact: card.fact, url: card.url, lesson: p.evidence.lesson }
      : { source_id: null, game: '', lesson: p.evidence.lesson };
    return { title:p.title, anchor:p.anchor, problem:p.problem, tradeoff:p.tradeoff, fix:p.fix,
      cheap_test:p.cheap_test, impact:p.impact, evidence };
  }) };
}

export async function auditAnswer(client, material) {
  const requirements = [...new Set(material.requirements ?? [])];
  const indexed = requirements.map((text,id) => ({id,text}));
  const experimentIds = material.task === 'critique' ? material.candidate.points.map((_,i) => 'P' + (i+1)) : [];
  const responseSchema = { type:'object', additionalProperties:false, required:['issues','checks'], properties:{
    issues:{type:'array',items:{type:'string'}},
    checks:{type:'array',items:{type:'object',additionalProperties:false,required:['id','preserved','reason'],
      properties:{id:{type:'integer'},preserved:{type:'boolean'},reason:{type:'string'}}}}
  }};
  let instructions = '\nCopy the exact numeric id from each requirements entry into checks.';
  if (experimentIds.length) {
    const experiment = {type:'object',additionalProperties:false,required:['measurement','counterexample'],
      properties:{measurement:{type:'string'},counterexample:{type:'string'}}};
    responseSchema.required.push('experiments');
    responseSchema.properties.experiments = {type:'object',additionalProperties:false,required:experimentIds,
      properties:Object.fromEntries(experimentIds.map(id => [id,experiment]))};
    instructions += '\nIn experiments, P1 is the first finding. For each, state the actual measurement in its cheap_test. Write a counterexample ONLY if the proposed success rule could systematically pass when the claimed behavior or state is absent. Explain how the shortcut produces the same recorded signal under the exact test conditions. Otherwise return an empty counterexample. Random luck, a different design preference, a call for more participants, or a speculation contradicted by the described control is insufficient. A documented change in the player decision when you change only their cue is evidence of influence. Put experiment-only defects here once; reserve issues for defects elsewhere in the review.';
  }
  const reply = await chatJson(client, { stage: 'audit', model: client.auditModel, temperature: 0, responseSchema,
    system: loadPrompt('audit') + instructions,
    user: JSON.stringify({ ...material, requirements:indexed }) }, v =>
    Array.isArray(v?.issues) && v.issues.length <= 5 &&
    v.issues.every(s => typeof s === 'string' && s.trim().length > 0 && s.length <= 1000) &&
    (!experimentIds.length || (v.experiments && Object.keys(v.experiments).length === experimentIds.length &&
      experimentIds.every(id => typeof v.experiments[id]?.measurement === 'string' && v.experiments[id].measurement.trim() &&
        typeof v.experiments[id].counterexample === 'string' && v.experiments[id].counterexample.length <= 1000))) &&
    Array.isArray(v.checks) && v.checks.length === requirements.length &&
    requirements.every((_,i) => v.checks.some(c => c?.id === i && typeof c.preserved === 'boolean' &&
      typeof c.reason === 'string' && c.reason.trim().length > 0)));
  const experiments = experimentIds.flatMap((id,i) => {
    const defect = reply.experiments[id].counterexample.trim();
    return defect ? ['Experiment ' + (i+1) + ': ' + defect] : [];
  });
  return [...reply.issues,...experiments, ...reply.checks.filter(c=>!c.preserved).map(c=>requirements[c.id] + ' — ' + c.reason)];
}
