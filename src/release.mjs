import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './env.mjs';

export const suites = ['pitches','pilot'];
export function loadSuite(name) {
  if (!suites.includes(name)) throw new Error('Choose pitches or pilot.');
  return JSON.parse(readFileSync(join(ROOT,'golden',name + '.json'),'utf8'));
}
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function engineDigest() {
  const names = ['src/pipeline.mjs','src/prompts.mjs','src/llm.mjs','src/contracts.mjs','src/quality.mjs','src/lint.mjs','src/taxonomy.mjs',
    'src/eval.mjs','src/inference.mjs','src/commitments.mjs','src/balance.mjs','src/strategy.mjs','src/timing.mjs','src/matchmaking.mjs','src/cue-analysis.mjs','src/playtest-methods.mjs','src/worksheet-checks.mjs','knowledge/mechanics.json', ...readdirSync(join(ROOT,'prompts')).sort().map(f => 'prompts/' + f)];
  names.push('src/decision-probes.mjs','src/probe-writer.mjs');
  return digest(names.map(n => [n, readFileSync(join(ROOT,n),'utf8').replace(/\r\n/g,'\n')]));
}

// Initial release policy. Count withheld and missing cases as failures so a
// stricter filter cannot improve the apparent score by dropping hard pitches.
export function assessRelease(reports) {
  const reasons = [];
  const metrics = [];
  const expectedEngine = engineDigest();
  const configurations = new Set();
  for (const suite of suites) {
    const matches = reports.filter(r => r.meta?.suite === suite);
    if (matches.length !== 1) { reasons.push(suite + ': supply one report'); continue; }
    const { meta, records } = matches[0];
    const items = loadSuite(suite);
    configurations.add(JSON.stringify([meta.provider,meta.model,meta.auditModel,meta.repairModel ?? meta.model,meta.judgeModel,meta.intensity,meta.reasoningEffort ?? null]));
    const modelName = s => String(s).split(':').at(-1).toLowerCase();
    if (!meta.model || !meta.judgeModel || meta.provider === 'codex' || [meta.provider,meta.judgeModel].some(s => /mock/i.test(s)) ||
        [meta.model,meta.auditModel,meta.repairModel].some(model => modelName(meta.judgeModel) === modelName(model))) reasons.push(suite + ': requires a real generator and a separate judge model');
    if (meta.engine !== expectedEngine || meta.dataset !== digest(items)) reasons.push(suite + ': engine or dataset differs from checkout');
    const rows = records.filter(r => r.mode === 'full');
    if (rows.length !== items.length || !items.every(i => rows.some(r => r.id === i.id))) reasons.push(suite + ': incomplete or duplicated full-mode cases');
    const passed = rows.filter(r => !r.error && (r.result?.quality?.checks?.at(-1)?.issues?.length === 0 ||
      (r.deliveryState === 'succeeded' && Number.isInteger(r.result?.quality?.passes) && r.result.quality.passes > 0)) &&
      Number.isFinite(r.score) && r.score >= 0 && r.score <= 100 && Number.isFinite(r.coverage) &&
      r.coverage >= 0 && r.coverage <= 1 && Number.isFinite(r.generationMs) && r.generationMs >= 0);
    if (passed.length !== items.length) reasons.push(suite + ': every case must deliver an audited review');
    if (!passed.length) continue;
    const mean = key => passed.reduce((sum,r) => sum+r[key],0)/passed.length;
    const dubious = passed.filter(r => r.judge?.dubious_references?.length !== 0).length;
    const generationP95Ms = passed.map(r=>r.generationMs).sort((a,b)=>a-b)[Math.ceil(passed.length*.95)-1];
    const result = { suite, delivered: passed.length, expected: items.length, score: mean('score'), coverage: mean('coverage'),
      worst: Math.min(...passed.map(r=>r.score)), dubious, generationP95Ms };
    metrics.push(result);
    if (result.score < 75 || result.coverage < .8 || result.worst < 60 || dubious || passed.some(r=>r.lint?.hard !== 0)) {
      reasons.push(suite + ': missed quality floor (mean 75, coverage 80%, worst 60, zero dubious references and hard lint)');
    }
  }
  if (configurations.size > 1) reasons.push('Reports must use the same generator, judge and tone, including generation reasoning effort.');
  return { pass: !reasons.length, reasons, metrics };
}
