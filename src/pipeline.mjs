// The Greybox pipeline:
//   brief -> grounded design -> draft -> critic -> deterministic gates -> acceptance reader
//
// Modes (so the eval can show what each stage is worth):
//   baseline  a plain "helpful assistant" prompt, i.e. what ChatGPT-style tools give you
//   draft     Greybox prompt, no critic pass
//   full      the whole pipeline
import { chatJson } from './llm.mjs';
import { calculateBalance } from './balance.mjs';
import { analyzeStrategy } from './strategy.mjs';
import { analyzeTiming } from './timing.mjs';
import { playtestMethods } from './playtest-methods.mjs';
import { worksheetIssues } from './worksheet-checks.mjs';
import { candidateSchema, designSchema, pointRepairSchema, isDesign, isCritique, isReview } from './contracts.mjs';
import { inspectCandidate, attachSources, auditAnswer, relevantEvidence, evidenceVersion, qualityVersion, QualityError, NeedsInputError, indexBrief, resolveAnchors } from './quality.mjs';
import { lintCritique } from './lint.mjs';
import { commitmentIssues, requiredConditions } from './commitments.mjs';
import { loadPrompt, roastPrompt, formatPitch } from './prompts.mjs';

export const MODES = ['baseline', 'draft', 'full'];

function repairScope(issues, count) {
  if (!issues.length) return null;
  const tags = issues.map(issue => /^(Point|Experiment) ([1-9]\d*):/i.exec(issue));
  if (tags.some(tag => !tag || Number(tag[2]) > count)) return null;
  const indexes = [...new Set(tags.map(tag => Number(tag[2])-1))].sort((a,b) => a-b);
  const testsOnly = tags.every((tag,i) => tag[1].toLowerCase() === 'experiment' ||
    (tags.some(other => other[1].toLowerCase() === 'experiment' && other[2] === tag[2]) &&
      /^(?:the |this )?(?:proposed )?(?:cheap[_ ]test|test|playtest|experiment)\b/i.test(issues[i].slice(tag[0].length).trim())));
  return testsOnly || indexes.length < count ? { indexes,testsOnly } : null;
}

async function repairExperiments(client, material, points, indexes, model) {
  const findings = Object.fromEntries(indexes.map(i => ['P' + (i+1),points[i]]));
  const keys = Object.keys(findings);
  const responseSchema = { type:'object',required:keys,additionalProperties:false,
    properties:Object.fromEntries(keys.map(key => [key,{ type:'string' }])) };
  const edits = await chatJson(client,{ stage:'repair_experiments',model,responseSchema,temperature:0.3,
    system:loadPrompt('repair-experiments'),user:JSON.stringify({ ...material,findings }) },
  value => value && Object.keys(value).length === keys.length &&
    keys.every(k => typeof value[k] === 'string' && value[k].trim().length > 0 && value[k].length <= 4000));
  return points.map((p,i) => Object.hasOwn(edits,'P' + (i+1)) ? { ...p,cheap_test:edits['P' + (i+1)].trim() } : p);
}

export async function runRoast(client, { pitch, context = {}, intensity = 'honest', mode = 'full', maxRepairs = 2 }) {
  if (!MODES.includes(mode)) throw new Error(`Unknown mode "${mode}". Use: ${MODES.join(', ')}`);
  const worksheet = context.balance ? calculateBalance(context.balance) : undefined;
  const strategy = context.strategy ? analyzeStrategy(context.strategy) : undefined;
  const timing = context.timing ? analyzeTiming(context.timing) : undefined;
  const { timing: recordedInputs, ...auditContext } = context;
  const pitchText = formatPitch({ pitch, context }, { worksheet, strategy, timing });
  const briefFields = [pitch, context.platform, context.team, context.timeline, ...(context.references ?? []), ...(context.requirements ?? [])].filter(v => typeof v === 'string');
  const spans = indexBrief(briefFields);
  const methods = playtestMethods(pitch, context);
  const cards = relevantEvidence(pitch, context.references);
  const materials = '\nSource anchors (use the ID as the anchor):\n' + JSON.stringify(spans) +
    (methods.length ? '\nPossible playtest methods. Adapt only those that test this brief:\n' + methods.join('\n') : '') +
    '\nMatching reference mechanics (empty means use a testable hypothesis):\n' + JSON.stringify(cards);

  if (mode === 'baseline') {
    const output = await client.chat({ stage: 'baseline', system: loadPrompt('baseline'), user: pitchText, json: false });
    return { mode, output, lint: lintCritique(output, { pitchText }) };
  }

  const sourceText = value => Object.hasOwn(spans, value) ? spans[value] : value;
  const inBrief = value => typeof value === 'string' && value.trim() && briefFields.some(text => text.toLowerCase().includes(sourceText(value).toLowerCase()));
  const design = await chatJson(client, { stage: 'extract', system: loadPrompt('extract'), responseSchema: designSchema,
    user: pitchText + '\nSource anchors:\n' + JSON.stringify(spans), temperature: 0.2 },
    value => isDesign(value) && value.commitments.every(inBrief) && value.decision_tests.every(p => inBrief(p.anchor)) && (value.decision_anchor === null
      ? value.clarification_questions.length > 0
      : inBrief(value.decision_anchor)));
  design.commitments = design.commitments.map(sourceText);
  design.decision_tests = design.decision_tests.map(p => ({ ...p, anchor:sourceText(p.anchor) }));
  design.decision_anchor = sourceText(design.decision_anchor);
  if (!design.decision_anchor && design.clarification_questions.length) throw new NeedsInputError(design.clarification_questions);
  const requirements = requiredConditions(pitch,context,design.commitments);
  const lintCtx = { pitchText, keyTerms: design.key_terms ?? [] };

  const draft = resolveAnchors(await chatJson(client, {
    stage: 'draft',
    responseSchema: candidateSchema(cards),
    system: roastPrompt(intensity),
    user: `${pitchText}${materials}\n\nDesign state (hypotheses require checking against the brief):\n${JSON.stringify(design)}`,
  }, isCritique), spans);
  const draftLint = lintCritique(draft, lintCtx);
  if (mode === 'draft') return { mode, design, output: draft, lint: draftLint };

  let current = draft;
  let currentLint = draftLint;
  const reviews = [];
  const checks = [];
  const inspect = (candidate, lint) => [
    ...inspectCandidate(candidate, briefFields, lint), ...commitmentIssues(candidate, pitch, context),
    ...worksheetIssues([candidate.verdict, candidate.protect, ...candidate.points.flatMap(p =>
      [p.title,p.problem,p.tradeoff,p.fix,p.cheap_test,p.evidence.lesson])], worksheet),
  ];
  const audit = candidate => auditAnswer(client, { brief: pitch, context:auditContext, worksheet, strategy, timing, requirements, candidate, task: 'critique' });
  const accepted = (output, path) => ({ mode, design, draft, draftLint, reviews,
    ...(worksheet ? { worksheet } : {}), ...(strategy ? { strategy } : {}), ...(timing ? { timing } : {}), output, lint: currentLint,
    quality: { version: qualityVersion, evidenceVersion, auditModel: client.auditModel ?? client.model, requirements, checks, path } });
  let issues = inspect(current, currentLint);
  if (!issues.length && currentLint.soft === 0 && current.points.length >= 1 && current.points.length <= 3) {
    const sourced = attachSources(current);
    issues = await audit(sourced);
    checks.push({ stage: 'draft_audit', issues: [...issues] });
    if (!issues.length) return accepted(sourced, 'audited_draft');
  }

  let previousTestEdit = false;
  for (let pass = 0; pass <= maxRepairs; pass++) {
    const finalRepair = pass > 0 && pass === maxRepairs;
    const scope = repairScope(issues, current.points.length);
    const indexes = scope?.indexes ?? [];
    const testEdit = scope?.testsOnly && !previousTestEdit;
    if (testEdit) {
      const points = await repairExperiments(client,{ brief:pitchText,requirements,methods,verdict:current.verdict,objections:issues },
        current.points,indexes,finalRepair ? client.repairModel : undefined);
      current = { ...current,points };
      reviews.push(indexes.map(i => ({ point:i,action:'rewrite',note:'Replaced the disputed playtest.' })));
    } else if (indexes.length && !scope.testsOnly) {
      const { replacements } = await chatJson(client, {
        stage: 'repair_points', model:finalRepair ? client.repairModel : undefined, responseSchema: pointRepairSchema(cards), temperature: 0.3,
        system: loadPrompt('repair-points'),
        user: JSON.stringify({ brief: pitchText, spans, cards, methods, requirements, decisionTests:design.decision_tests, verdict: current.verdict,
          findings: indexes.map(i => ({ number: i + 1, finding: current.points[i] })), objections: issues }),
      }, value => Array.isArray(value?.replacements) && value.replacements.length === indexes.length &&
        isCritique({ ...current, points: value.replacements }));
      const points = [...current.points];
      indexes.forEach((i, j) => { points[i] = replacements[j]; });
      current = resolveAnchors({ ...current, points }, spans);
      reviews.push(indexes.map(i => ({ point: i, action: 'rewrite', note: 'Revised the disputed finding.' })));
    } else {
      const critic = await chatJson(client, {
        stage: pass === 0 ? 'critic' : 'repair',
        model: finalRepair ? client.repairModel : undefined,
        responseSchema: candidateSchema(finalRepair ? [] : cards, true),
        system: finalRepair ? loadPrompt('decision') : loadPrompt('critic') + (pass ? '\n' + loadPrompt('repair') : ''),
        temperature: 0.3,
        user: finalRepair ? [
          pitchText, '\nOriginal source spans: ' + JSON.stringify(spans),
          '\nRequirements: ' + JSON.stringify(requirements), '\nPlaytest methods: ' + JSON.stringify(methods),
          '\nPrior findings to reassess: ' + JSON.stringify(current.points.map(p => ({ title:p.title, anchor:p.anchor, problem:p.problem }))),
          '\nPossible competing player behaviors to test: ' + JSON.stringify(design.decision_tests),
          '\nUnresolved defects: ' + JSON.stringify(issues),
        ].join('\n') : [
          pitchText,
          materials,
          '\nRequirements that every proposed outcome must preserve:\n' + JSON.stringify(requirements),
          `\nDesign state:\n${JSON.stringify(design)}`,
          `\nIntensity of the draft's voice: ${intensity}`,
          `\nAcceptance issues to resolve:\n${issues.join('\n') || '(none)'}`,
          `\nDraft critique:\n${JSON.stringify(current)}`,
          `\nLinter flags:\n${formatHits(currentLint)}`,
        ].join('\n'),
      }, isReview);
      reviews.push(critic.reviews);
      current = resolveAnchors(critic.final, spans);
    }
    previousTestEdit = testEdit;
    currentLint = lintCritique(current, lintCtx);
    issues = inspect(current, currentLint);
    if (!issues.length) {
      current = attachSources(current);
      issues = await audit(current);
    }
    checks.push({ pass: pass + 1, issues: [...issues] });
    if (!issues.length) return accepted(current, 'edited');
  }

  throw new QualityError(issues,checks);
}

function formatHits(lint) {
  if (!lint.hits.length) return '(none)';
  return lint.hits.map((h) => `- [${h.severity}] ${h.cat} ${h.rule} at ${h.where}: "${h.text}"`).join('\n');
}
