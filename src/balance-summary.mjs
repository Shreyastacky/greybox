export function describeBalance(sheet) {
  const display = new Intl.NumberFormat('en', { maximumSignificantDigits: 5 });
  function describe(scenario) {
    const r = scenario.results;
    if (sheet.mechanic === 'economy') return r.reachable
      ? `${r.netPerRun} net currency per run. Goal reached in ${r.runsToGoal} runs (${r.minutesToGoal} minutes).`
      : `${r.netPerRun} net currency per run. The goal is unreachable at this rate.`;
    if (r.expectedAttempts === null) return 'The first drop is impossible.';
    return `${display.format(100 * r.chanceByAttempts)}% chance by attempt ${scenario.inputs.attempts}. Mean wait ${display.format(r.expectedMinutes)} minutes. 90% receive the first drop by attempt ${r.p90Attempts} (${display.format(r.p90Attempts * scenario.inputs.minutesPerAttempt)} minutes).`;
  }
  const lines = ['Current: ' + describe(sheet.current)];
  if (sheet.candidate) lines.push('Candidate: ' + describe(sheet.candidate));
  return [...lines, sheet.assumptions].join('\n');
}
