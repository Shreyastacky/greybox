import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderCritique } from './render.mjs';

export function writeReport({ outDir, records, summary, meta, items }) {
  mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const base = join(outDir, `eval-${stamp}`);
  writeFileSync(`${base}.json`, JSON.stringify({ meta, summary, records }, null, 2));
  writeFileSync(`${base}.md`, renderMarkdown({ records, summary, meta, items }));
  return { json: `${base}.json`, md: `${base}.md` };
}

function renderMarkdown({ records, summary, meta, items }) {
  const modes = summary.map((s) => s.mode);
  const pct = (x) => (x == null ? 'n/a' : `${Math.round(x * 100)}%`);
  const L = [];

  L.push('# Greybox eval report', '');
  L.push(`- Date: ${meta.date}`);
  L.push(`- Provider: ${meta.provider}, model \`${meta.model}\`, judge \`${meta.judgeModel}\``);
  L.push(`- Pitches: ${meta.pitches}, intensity: ${meta.intensity}, modes: ${modes.join(', ')}`);
  L.push(`- Model calls: ${meta.usage.calls}, tokens in/out: ${meta.usage.promptTokens}/${meta.usage.completionTokens}`);
  if (meta.judgeUsage) L.push(`- Judge calls: ${meta.judgeUsage.calls}, tokens: ${meta.judgeUsage.promptTokens}`);
  if (meta.provider === 'mock') L.push('', '> **Mock run.** These numbers only prove the harness works. They say nothing about real quality.');
  if (meta.judgeModel === meta.model && meta.provider !== 'mock') {
    L.push('', '> The judge is the same model as the generator, so it may favour its own style. Set `LLM_JUDGE_MODEL` to a different, stronger model when you can.');
  }

  if (meta.comparison) {
    const { requested, wins, ties, losses, unscored, pairs } = meta.comparison;
    L.push('', '## Direct model comparison', '',
      `Across ${requested} briefs Greybox won ${wins}, tied ${ties} and lost ${losses}. There were ${unscored} unscored pairs.`,
      `Greybox delivered ${pairs.filter(p => p.fullDelivered).length} answers. The direct model delivered ${pairs.filter(p => p.directDelivered).length}.`);
    L.push('', '| Brief | Mode | Generation time (ms) | Answered model calls | Input tokens | Output tokens |',
      '| --- | --- | ---: | ---: | ---: | ---: |');
    for (const r of records) {
      const u = r.generationUsage ?? {};
      L.push(`| ${r.id} | ${r.mode} | ${r.generationMs} | ${u.calls ?? 'n/a'} | ${u.promptTokens ?? 'n/a'} | ${u.completionTokens ?? 'n/a'} |`);
    }
  }
  L.push('', '## Summary', '');
  L.push('| Mode | Score (0-100) | Quality (1-5) | Must-notice coverage | Slop signals | Hard lint hits | Traps hit | Critic Δ | Errors |');
  L.push('|---|---|---|---|---|---|---|---|---|');
  for (const s of summary) {
    const delta = s.criticDelta == null ? '' : `${s.criticDelta >= 0 ? '+' : ''}${s.criticDelta}`;
    L.push(`| ${s.mode} | **${s.score ?? 'n/a'}** | ${s.quality ?? 'n/a'} | ${pct(s.coverage)} | ${s.slop ?? 'n/a'} | ${s.lintHard ?? 'n/a'} | ${s.trapsHit} | ${delta} | ${s.errors} |`);
  }
  L.push('', 'Score = 50 × judge quality + 35 × must-notice coverage + 15 × slop-free bonus. Slop signals = 2 per hard lint hit + 1 per soft hit + 1 per judge-found slop + 2 per trap hit.');
  L.push('', 'Critic Δ = full score minus the score of the exact draft that run started from. It is the fair measure of the critic pass. Comparing the separate "draft" and "full" rows mixes in run-to-run randomness.');

  L.push('', '## Per pitch', '');
  L.push(`| Pitch | ${modes.join(' | ')} |`);
  L.push(`|---|${modes.map(() => '---').join('|')}|`);
  for (const item of items) {
    const cells = modes.map((m) => {
      const r = records.find((x) => x.id === item.id && x.mode === m);
      return !r ? '' : r.error ? 'error' : String(r.score);
    });
    L.push(`| ${item.id} | ${cells.join(' | ')} |`);
  }

  const focus = modes.includes('full') ? 'full' : modes[modes.length - 1];
  const worst = records.filter((r) => r.mode === focus && !r.error).sort((a, b) => a.score - b.score).slice(0, 5);
  if (worst.length) {
    L.push('', `## Weakest ${focus} outputs (fix these first)`, '');
    for (const r of worst) {
      const item = items.find((i) => i.id === r.id);
      const missed = item.mustNotice.filter((m) => !r.hits.includes(m.id));
      L.push(`### ${r.id}: score ${r.score}`);
      L.push(`- Judge: ${r.judge?.summary ?? ''}`);
      if (missed.length) L.push(`- Missed: ${missed.map((m) => `${m.id} (${m.issue})`).join('; ')}`);
      if (r.judge?.slop_found?.length) L.push(`- Slop: ${r.judge.slop_found.map((s) => `${s.cat} "${s.quote}"`).join('; ')}`);
      if (r.traps.length) L.push(`- Traps hit: ${r.traps.join(', ')}`);
      if (r.judge?.dubious_references?.length) L.push(`- Dubious refs: ${r.judge.dubious_references.map((d) => `"${d.quote}" (${d.why})`).join('; ')}`);
      L.push('');
    }
  }

  const errs = records.filter((r) => r.error);
  if (errs.length) {
    L.push('', '## Errors', '');
    for (const r of errs) L.push(`- ${r.id} ${r.mode}: ${r.error}`);
  }

  L.push('', '## Outputs', '');
  for (const item of items) {
    L.push(`### ${item.id}`, '', `> ${item.pitch}`, '');
    for (const m of modes) {
      const r = records.find((x) => x.id === item.id && x.mode === m);
      if (!r || r.error) continue;
      L.push(`<details><summary>${m}: score ${r.score}</summary>`, '', renderCritique(r.result.output), '', '</details>', '');
    }
  }
  return L.join('\n');
}
