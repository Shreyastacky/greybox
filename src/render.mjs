// Render a Greybox critique as readable markdown (terminal + reports).
export function renderCritique(c) {
  if (typeof c === 'string') return c;
  if (!c || typeof c !== 'object') return '(no output)';
  const out = [];
  if (c.verdict) out.push(`**Verdict:** ${c.verdict}`);
  if (c.protect) out.push(`**Protect:** ${c.protect}`);
  (c.points ?? []).forEach((p, i) => {
    out.push('', `#### ${i + 1}. ${p.title ?? '(untitled)'}${p.impact ? ` (${p.impact} impact)` : ''}`);
    if (p.anchor) out.push(`- **About:** ${p.anchor}`);
    if (p.problem) out.push(`- **Problem:** ${p.problem}`);
    if (p.evidence?.game) out.push(`- **Evidence:** ${p.evidence.game}: ${p.evidence.lesson ?? ''}${p.evidence.url ? ' (' + p.evidence.url + ')' : ''}`);
    else if (p.evidence?.lesson) out.push(`- **Hypothesis:** ${p.evidence.lesson}`);
    if (p.tradeoff) out.push(`- **Tradeoff:** ${p.tradeoff}`);
    if (p.fix) out.push(`- **Fix:** ${p.fix}`);
    if (p.cheap_test) out.push(`- **Try this:** ${p.cheap_test}`);
  });
  if (c.questions?.length) out.push('', '**Questions:**', ...c.questions.map((q) => `- ${q}`));
  return out.join('\n');
}

export function renderLint(lint) {
  if (!lint.hits.length) return 'Linter: clean.';
  return [
    `Linter: ${lint.hard} hard, ${lint.soft} soft`,
    ...lint.hits.map((h) => `  - [${h.severity}] ${h.cat} ${h.rule} (${h.where}): "${h.text}"`),
  ].join('\n');
}
