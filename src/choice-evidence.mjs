// Bounds describe this set of recorded opportunities. Missing observations may
// have any outcome. Repeated turns need not be independent for these bounds.
export function assessChoices({ intended, shortcut, other, unobserved, total }) {
  if (!total) return null;
  const minShortcutShare = shortcut / total;
  const maxShortcutShare = (shortcut + unobserved) / total;
  let finding;
  if (unobserved === total) finding = 'Every opportunity was missed. Observe a choice before interpreting the rule.';
  else if (shortcut > intended + unobserved) finding = 'Shortcuts outnumber intended actions in these trials, even allowing for missed observations.';
  else if (intended > shortcut + unobserved) finding = 'Intended actions outnumber shortcuts in these trials, even allowing for missed observations.';
  else if (unobserved) finding = 'Missed observations leave the ordering of intended actions and shortcuts unresolved.';
  else if (other === total) finding = 'Every observed action fell outside the two proposed behaviors. Revisit the hypothesis using a playtest note.';
  else finding = 'The two proposed behaviors occurred equally often in these trials.';
  return { minShortcutShare,maxShortcutShare,finding };
}
