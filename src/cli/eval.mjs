#!/usr/bin/env node
// Run the golden set.
//   npm run eval -- --limit 5                 full pipeline on 5 pitches
//   npm run eval -- --compare --limit 5       baseline vs draft vs full
//   npm run eval -- --ids g01,g07 --intensity brutal
//   npm run eval:mock                         dry run with the fake model, no key needed
import { loadSuite, digest, engineDigest } from '../release.mjs';
import { join } from 'node:path';
import { ROOT, getConfig, parseArgs } from '../env.mjs';
import { makeClient } from '../llm.mjs';
import { MODES } from '../pipeline.mjs';
import { runEval, summarise, comparePairs } from '../eval.mjs';
import { writeReport } from '../report.mjs';

const args = parseArgs(process.argv.slice(2));
const cfg = getConfig({
  provider: args.provider,
  model: args.model,
  repairModel: args['repair-model'],
  judgeModel: args['judge-model'],
  judgeProvider: args['judge-provider'],
  codexModel: args['codex-model'],
  delayMs: args.delay,
});

const suite = args.suite ?? 'pitches';
let items = loadSuite(suite);
const dataset = digest(items);
const engine = engineDigest();
if (args.ids) {
  const want = new Set(String(args.ids).split(','));
  items = items.filter((i) => want.has(i.id));
}
if (args.limit) items = items.slice(0, Number(args.limit));
if (!items.length) { console.error('No pitches selected.'); process.exit(1); }

const paired = Boolean(args['head-to-head']);
const modes = paired ? ['baseline','full'] : args.compare ? MODES : String(args.modes ?? 'full').split(',');
for (const m of modes) if (!MODES.includes(m)) { console.error(`Unknown mode "${m}". Use: ${MODES.join(', ')}`); process.exit(1); }
const intensity = args.intensity ?? 'honest';

let client;
try { client = makeClient(cfg); } catch (err) { console.error(err.message); process.exit(1); }

console.error(`Greybox eval: ${items.length} pitches x ${modes.join('/')} on ${client.provider} (${client.model}), judge ${client.judgeModel}\n`);
const records = await runEval(client, items, { modes, intensity, gradeDraft: !paired, onProgress: (l) => console.error(l) });
const summary = summarise(records, modes);

const meta = {
  suite, dataset, engine, auditModel: client.auditModel, repairModel: client.repairModel,reasoningEffort:cfg.reasoningEffort ?? null,
  ...(paired ? { comparison: comparePairs(records, items.map(i => i.id)) } : {}),
  date: new Date().toISOString(),
  provider: client.provider,
  model: client.model,
  judgeModel: client.judgeModel,
  intensity,
  pitches: items.length,
  usage: client.usage,
  judgeUsage: client.judgeClient?.usage ?? null,
};
const paths = writeReport({ outDir: args.out ?? join(ROOT, 'reports'), records, summary, meta, items });

console.error('');
console.table(summary.map((s) => ({
  mode: s.mode,
  score: s.score,
  quality: s.quality,
  coverage: s.coverage == null ? null : `${Math.round(s.coverage * 100)}%`,
  slop: s.slop,
  traps: s.trapsHit,
  'critic Δ': s.criticDelta,
  errors: s.errors,
})));
console.error(`Report: ${paths.md}`);
if (summary.some((s) => s.errors > 0)) process.exitCode = 1;
