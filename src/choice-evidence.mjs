import { RequestError } from './request-error.mjs';

export function summarizeChoiceCounts(counts) {
  const opportunities = {};
  for (const key of ['intended','shortcut','other','unobserved']) {
    if (!Number.isSafeInteger(counts?.[key]) || counts[key] < 0) throw new RequestError(400,'Supply four nonnegative whole counts for intended, shortcut, other and unobserved.');
    opportunities[key] = counts[key];
  }
  opportunities.total = Object.values(opportunities).reduce((sum,n) => sum+n,0);
  if (!Number.isSafeInteger(opportunities.total)) throw new RequestError(400,'The total exceeds the supported integer range.');
  return { opportunities,assessment:assessChoices(opportunities) };
}

// Bounds describe this set of recorded opportunities. Missing observations may
// have any outcome. Repeated turns need not be independent for these bounds.
function assessChoices({ intended, shortcut, other, unobserved, total }) {
  if (!total) return null;
  const minShortcutShare = shortcut / total;
  const maxShortcutShare = (shortcut + unobserved) / total;
  let finding;
  if (unobserved === total) finding = 'Every opportunity was missed. Observe a choice before interpreting the rule.';
  else if (shortcut > intended + unobserved) finding = 'Shortcuts outnumber intended actions in these trials, even allowing for missed observations.';
  else if (intended > shortcut + unobserved) finding = 'Intended actions outnumber shortcuts in these trials, even allowing for missed observations.';
  else if (unobserved && shortcut === intended + unobserved) finding = 'Shortcuts occurred at least as often as intended actions in these trials. A tie is possible if every missed opportunity was an intended action.';
  else if (unobserved && intended === shortcut + unobserved) finding = 'Intended actions occurred at least as often as shortcuts in these trials. A tie is possible if every missed opportunity was a shortcut.';
  else if (unobserved) finding = 'Missed observations leave the ordering of intended actions and shortcuts unresolved.';
  else if (other === total) finding = 'Every observed action fell outside the two proposed behaviors. Revisit the hypothesis using a playtest note.';
  else finding = 'The two proposed behaviors occurred equally often in these trials.';
  return { minShortcutShare,maxShortcutShare,finding };
}
