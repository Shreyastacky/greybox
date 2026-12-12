import { RequestError } from './request-error.mjs';

// Two binary decisions by the same participant (or group). The target flips
// between trials. A known miss rules out success on both, even with missing data.
export function pairedPlaytest(input) {
  if (!Array.isArray(input?.pairs) || input.pairs.length < 1 || input.pairs.length > 1000 ||
      Object.keys(input).some(k => k !== 'pairs')) {
    throw new RequestError(400,'Supply 1 to 1000 paired decisions in pairs.');
  }
  const counts = { bothCorrect:0, bothReversed:0, alwaysA:0, alwaysB:0, incomplete:0 };
  const byOrder = { AB:{total:0,bothCorrect:0,possible:0}, BA:{total:0,bothCorrect:0,possible:0} };
  for (const pair of input.pairs) {
    if (!pair || !['AB','BA'].includes(pair.order) ||
        ![pair.first,pair.second].every(v => v === null || v === 'A' || v === 'B') ||
        Object.keys(pair).some(k => !['order','first','second'].includes(k))) {
      throw new RequestError(400,'Each pair needs target order AB or BA and first and second choices of A, B or null for missing.');
    }
    const { order,first,second } = pair;
    const group = byOrder[order];
    group.total++;
    if ((first === null || first === order[0]) && (second === null || second === order[1])) group.possible++;
    if (first === null || second === null) counts.incomplete++;
    else if (first === second) counts[first === 'A' ? 'alwaysA' : 'alwaysB']++;
    else if (first === order[0]) {
      counts.bothCorrect++;
      group.bothCorrect++;
    } else counts.bothReversed++;
  }
  const total = input.pairs.length;
  const possible = byOrder.AB.possible + byOrder.BA.possible;
  const repeated = counts.alwaysA + counts.alwaysB;
  const findings = [
    'Paired choices with opposite targets. ' + counts.bothCorrect + ' of ' + total + ' pairs hit both targets, ' +
    counts.bothReversed + ' reversed both and ' + repeated + ' repeated a move (' + counts.alwaysA + ' A, ' + counts.alwaysB + ' B).',
    counts.incomplete + ' incomplete. Between ' + counts.bothCorrect + ' and ' + possible + ' pairs could have hit both targets.',
    ...Object.entries(byOrder).map(([order,g]) => order + ' order had ' + g.bothCorrect + ' confirmed out of ' + g.total + '.'),
    'These results alone cannot establish that players used the cue.',
  ];
  if (!byOrder.AB.total || !byOrder.BA.total) findings.push('Reverse the order for another group to check for a fixed sequence.');
  else if (possible > counts.bothCorrect) findings.push('Recover missing choices before judging the change.');
  else if (repeated || counts.bothReversed) findings.push('Replay a missed pair and ask what each cue meant before changing the rule.');
  else findings.push('Try a fresh pair of situations and ask for a prediction before revealing the result.');
  return { total,counts,byOrder,minimumBothCorrect:counts.bothCorrect,maximumBothCorrect:possible,summary:findings.join(' ') };
}
