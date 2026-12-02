// Verify explicit absolute first-drop statistics. Proposed playtest thresholds and
// differences between variants are separate quantities.
export function worksheetIssues(strings, worksheet) {
  if (worksheet?.mechanic !== 'loot') return [];
  const issues = new Set();
  const scenarios = [worksheet.current, worksheet.candidate].filter(Boolean);
  function check(stat, amount, unit) {
    const key = /90/i.test(stat) ? 'p90Attempts' : /median|50/i.test(stat) ? 'medianAttempts' : 'expectedAttempts';
    const expected = scenarios.flatMap(s => {
      const attempts = s.results[key];
      if (attempts === null) return [];
      const minutes = attempts * s.inputs.minutesPerAttempt;
      return [/^hour/i.test(unit) ? minutes / 60 : /^min/i.test(unit) ? minutes : attempts];
    });
    const precision = amount.split('.')[1]?.length ?? 0;
    const tolerance = 0.5 * 10 ** -precision + 1e-9;
    if (!expected.some(n => Math.abs(n - Number(amount)) <= tolerance)) {
      issues.add(`The worksheet does not support "${stat} ${amount} ${unit}". In the supplied scenarios ${stat} is ${expected.length ? expected.map(n => Number(n.toPrecision(6))).join(' or ') + ' ' + unit : 'unreachable'}. Keep attempts and elapsed time distinct.`);
    }
  }
  for (const text of strings) {
    if (typeof text !== 'string') continue;
    const forward = /\b(p90|90th[ -]percentile|median|p50|expected|mean|average)\b((?:[ -]+[a-z]+){0,6}?)[\s:=]+(\d+(?:\.\d+)?)[ -]*(minutes?|hours?|attempts?|runs?)\b/gi;
    for (const [, stat, middle, amount, unit] of text.matchAll(forward)) {
      if (/\b(?:by|difference|saved|saving|improvement|target|goal)\b/i.test(middle)) continue;
      check(stat, amount, unit);
    }
    const reverse = /\b(\d+(?:\.\d+)?)[ -]*(minutes?|hours?|attempts?|runs?)[ -]+(p90|90th[ -]percentile|median|p50|mean|average)\b/gi;
    for (const [, amount, unit, stat] of text.matchAll(reverse)) check(stat, amount, unit);
  }
  return [...issues];
}
