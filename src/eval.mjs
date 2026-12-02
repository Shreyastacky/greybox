// Golden-set evaluation: run pitches through one or more pipeline modes,
// judge each output, and combine judge + linter into a single Greybox score.
import { join } from 'node:path';
import { ROOT } from './env.mjs';
import { chatJson } from './llm.mjs';
import { runRoast } from './pipeline.mjs';
import { withInferenceBudget } from './inference.mjs';
import { loadPrompt, formatPitch } from './prompts.mjs';

const DIMENSIONS = ['specificity', 'evidence', 'actionability', 'insight', 'scope_fit', 'voice'];
const JUDGE_SCHEMA = join(ROOT, 'prompts', 'judge.schema.json');

export async function judgeOutput(client, item, output) {
  const user = [
    formatPitch(item),
    '\nMust-notice list (problems a great critique of this pitch would catch):',
    ...item.mustNotice.map((m) => `- ${m.id}: ${m.issue}`),
    '\nCritique to score:',
    typeof output === 'string' ? output : JSON.stringify(output, null, 2),
  ].join('\n');
  // A separate judge client (e.g. Codex) uses its own model; otherwise judge with LLM_JUDGE_MODEL.
  const judge = client.judgeClient ?? client;
  const model = client.judgeClient ? undefined : client.judgeModel;
  // HTTP clients ignore `schema`; Codex enforces it.
  return chatJson(judge, { stage: 'judge', model, system: loadPrompt('judge'), user, temperature: 0, schema: JUDGE_SCHEMA, maxAttempts: 2 }, v =>
    DIMENSIONS.every(d => Number.isInteger(v?.scores?.[d]) && v.scores[d] >= 1 && v.scores[d] <= 5) &&
    Array.isArray(v.must_notice_hits) && v.must_notice_hits.every(id => item.mustNotice.some(m => m.id === id)) &&
    Array.isArray(v.slop_found) && Array.isArray(v.dubious_references) && typeof v.summary === 'string');
}

// A trap is generic advice that would be slop for this pitch, e.g. "add crafting".
// It counts as hit if every content word of the trap shows up in one sentence of the output.
// Deliberately loose (it also fires on "don't add a story"), so treat hits as "review this", not proof.
const TRAP_STOPWORDS = new Set(['the', 'and', 'for', 'more', 'make', 'with', 'your']);
export function findTraps(output, traps = []) {
  const text = (typeof output === 'string' ? output : JSON.stringify(output)).toLowerCase();
  const sentences = text.split(/[.!?\n]+/);
  return traps.filter((trap) => {
    const words = (trap.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !TRAP_STOPWORDS.has(w));
    if (!words.length) return false;
    return sentences.some((s) => words.every((w) => s.includes(w.slice(0, 6))));
  });
}

/**
 * Greybox score, 0-100:
 *   50  judge quality (mean of 6 dimensions, 1-5 mapped to 0-1)
 *   35  must-notice coverage
 *   15  slop-free bonus, shrinking with every slop signal
 * slop signals = 2 per hard lint hit + 1 per soft hit + 1 per judge-found slop + 2 per trap hit
 */
export function scoreItem({ judge, lint, traps, mustNotice }) {
  const s = judge?.scores ?? {};
  const vals = DIMENSIONS.map((d) => Number(s[d])).filter((v) => Number.isFinite(v));
  const quality = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 1;
  const validIds = new Set(mustNotice.map((m) => m.id));
  const hits = [...new Set((judge?.must_notice_hits ?? []).filter((id) => validIds.has(id)))];
  const coverage = mustNotice.length ? hits.length / mustNotice.length : 0;
  const slop = lint.hard * 2 + lint.soft + (judge?.slop_found?.length ?? 0) + traps.length * 2;
  const score = Math.round(50 * ((quality - 1) / 4) + 35 * coverage + 15 * Math.max(0, 1 - slop / 10));
  return { score, quality: round(quality), coverage: round(coverage), hits, slop };
}

export async function runEval(client, items, { modes = ['full'], intensity = 'honest', gradeDraft = true, onProgress = () => {} } = {}) {
  const records = [];
  let n = 0;
  const total = items.length * modes.length;
  for (const item of items) {
    for (const mode of modes) {
      n++;
      const started = Date.now();
      const initialUsage = { ...client.usage };
      const record = { id: item.id, mode };
      const recordGeneration = () => {
        record.generationMs = Date.now() - started;
        record.generationUsage = Object.fromEntries(Object.entries(initialUsage).map(([k,v]) => [k,client.usage[k]-v]));
      };
      try {
        const result = await withInferenceBudget(client, scoped =>
          runRoast(scoped, { pitch: item.pitch, context: item.context, intensity, mode }));
        recordGeneration();
        record.result = result;
        const judge = await judgeOutput(client, item, result.output);
        const traps = findTraps(result.output, item.traps);
        const metrics = scoreItem({ judge, lint: result.lint, traps, mustNotice: item.mustNotice });
        const rec = Object.assign(record, metrics, { traps, judge, lint: result.lint, ms: Date.now() - started });

        // Paired check: judge the exact draft this run started from, so the critic's
        // effect isn't drowned out by the randomness between separate draft runs.
        if (gradeDraft && mode === 'full' && result.draft && result.quality?.path !== 'audited_draft') {
          const draftJudge = await judgeOutput(client, item, result.draft);
          const draftMetrics = scoreItem({
            judge: draftJudge, lint: result.draftLint, traps: findTraps(result.draft, item.traps), mustNotice: item.mustNotice,
          });
          rec.draftScore = draftMetrics.score;
          rec.criticDelta = metrics.score - draftMetrics.score;
          rec.draftJudge = draftJudge;
        }
        records.push(rec);
        const delta = rec.criticDelta == null ? '' : `  critic Δ ${rec.criticDelta >= 0 ? '+' : ''}${rec.criticDelta}`;
        onProgress(`[${n}/${total}] ${item.id} ${mode.padEnd(8)} score ${String(metrics.score).padStart(3)}  quality ${metrics.quality}  coverage ${Math.round(metrics.coverage * 100)}%  slop ${metrics.slop}${delta}`);
      } catch (err) {
        if (!record.result) recordGeneration();
        records.push({ ...record, error: err.message, errorStage: record.result ? 'grading' : 'generation',
          ...(err.checks ? { checks: err.checks } : {}), ms: Date.now() - started });
        onProgress(`[${n}/${total}] ${item.id} ${mode.padEnd(8)} ERROR ${err.message.slice(0, 160)}`);
      }
    }
  }
  return records;
}

export function comparePairs(records, ids) {
  const pairs = ids.map(id => {
    const get = mode => records.find(r => r.id === id && r.mode === mode);
    const direct = get('baseline'), full = get('full');
    const scored = [direct, full].every(r => r && !r.error && Number.isFinite(r.score));
    return { id, directDelivered: Boolean(direct?.result), fullDelivered: Boolean(full?.result),
      delta: scored ? full.score - direct.score : null };
  });
  return { requested: pairs.length, wins: pairs.filter(p => p.delta > 0).length,
    ties: pairs.filter(p => p.delta === 0).length, losses: pairs.filter(p => p.delta < 0).length,
    unscored: pairs.filter(p => p.delta === null).length, pairs };
}

export function summarise(records, modes) {
  return modes.map((mode) => {
    const rs = records.filter((r) => r.mode === mode);
    const ok = rs.filter((r) => !r.error);
    const mean = (f) => (ok.length ? round(ok.reduce((a, r) => a + f(r), 0) / ok.length) : null);
    return {
      mode,
      n: ok.length,
      errors: rs.length - ok.length,
      score: mean((r) => r.score),
      quality: mean((r) => r.quality),
      coverage: mean((r) => r.coverage),
      slop: mean((r) => r.slop),
      lintHard: mean((r) => r.lint.hard),
      trapsHit: ok.reduce((a, r) => a + r.traps.length, 0),
      criticDelta: mode === 'full' && ok.length && ok.every(r=>Number.isFinite(r.criticDelta)) ? mean(r=>r.criticDelta) : null,
    };
  });
}

const round = (x) => Math.round(x * 100) / 100;
