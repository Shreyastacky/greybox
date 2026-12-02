// The operator supplies blended generation rates. Grading, infrastructure and
// unknown provider charges are outside this calculation.
export function generationCosts(report, inputRate, outputRate) {
  if (![inputRate, outputRate].every(r => Number.isFinite(r) && r >= 0)) throw new Error('Supply nonnegative input and output rates per million tokens.');
  if (!Array.isArray(report?.records) || !report.records.length) throw new Error('Choose an evaluation report with generation records.');
  const byMode = new Map();
  for (const record of report.records) {
    if (!byMode.has(record.mode)) byMode.set(record.mode, { mode: record.mode, requests: 0, delivered: 0,
      inputTokens: 0, outputTokens: 0, missingUsage: 0 });
    const row = byMode.get(record.mode);
    row.requests++;
    if (record.result?.output) row.delivered++;
    const usage = record.generationUsage;
    if (!usage || ![usage.promptTokens, usage.completionTokens].every(v => Number.isSafeInteger(v) && v >= 0) ||
        (usage.calls > 0 && usage.promptTokens + usage.completionTokens === 0)) {
      row.missingUsage++;
      continue;
    }
    row.inputTokens += usage.promptTokens;
    row.outputTokens += usage.completionTokens;
  }
  return [...byMode.values()].map(row => {
    const meteredCost = (row.inputTokens * inputRate + row.outputTokens * outputRate) / 1000000;
    return { ...row, meteredCost,
      costPerDelivered: row.delivered && row.missingUsage === 0 ? meteredCost / row.delivered : null };
  });
}
