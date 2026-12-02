// Design methods guide the test setup. They never count as facts about a game.
const methods = [
  { terms: /\b(matchmak\w*|lobb(?:y|ies)|queue|concurrent|population|auction house)\b/gi,
    probe: 'Supply at low density: vary arrival spacing or supply while keeping the rules fixed. Measure time until a real player can take a meaningful action. Include an empty or sparse session.' },
  { terms: /\b(co-?op\w*|asymmetric\w*|partners?|teammates?|co-pilot\w*)\b/gi,
    probe: 'Role dependence: replay a matched situation with and without one role’s private information. Record whether the other player changes their decision and why.' },
  { terms: /\b(puzzles?|deduc\w*|clues?|interpret\w*|myster\w*)\b/gi,
    probe: 'Causal legibility: before revealing an outcome, ask the player to predict what their action will change and explain the clue they used. Compare the prediction with the actual consequence.' },
  { terms: /\b(languages?|bilingual|locali[sz]\w*|translat\w*|screen.reader|nonvisual|accessib\w*)\b/gi,
    probe: 'Equivalent play: use the same decision in each supported mode with people who use that mode. Check the reasoning and information available to make the choice, alongside completion.' },
  { terms: /\b(upgrades?|currenc\w*|craft\w*|loot|grind\w*|unlock\w*|econom\w*)\b/gi,
    probe: 'Progression pressure: compare two plausible spending or reward strategies across several runs. Track when the first meaningful choice arrives and whether one strategy dominates. Use supplied rates for arithmetic.' },
  { terms: /\b(aim\w*|dodge\w*|stamina|platformer|parry|timing|rhythm)\b/gi,
    probe: 'Control and mastery: repeat the same encounter and change one cue or timing window. Record whether players anticipate the next decision and recover intentionally after a miss.' },
];

export function playtestMethods(pitch, context = {}) {
  const text = [pitch, ...(context.requirements ?? [])].join(' ');
  return methods.map(({terms, probe}) => ({probe, matches: new Set(text.toLowerCase().match(terms) ?? []).size}))
    .filter(m => m.matches).sort((a,b) => b.matches-a.matches).slice(0,2).map(m => m.probe);
}
