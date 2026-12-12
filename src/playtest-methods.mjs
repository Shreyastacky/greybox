import { activeMentions } from './decision-probes.mjs';
// Design methods guide the test setup. They never count as facts about a game.
const methods = [
  { id:'supply', terms: /\b(matchmak\w*|lobb(?:y|ies)|queue|concurrent|population|auction house)\b/gi,
    probe: 'Supply at low density: vary arrival spacing or supply while keeping the rules fixed. Measure time until a real player can take a meaningful action. Include an empty or sparse session.' },
  { terms: /\b(co-?op\w*|asymmetric\w*|partners?|teammates?|co-pilot\w*|shared screen|split.screen|pass.and.play)\b/gi,
    hint: 'Role dependence: vary one role’s private information and check whether it changes the other player’s decision and why.',
    probe: 'Keep every role. Repeat a decision with one fact changed for just one participant. Before discussion, privately record what each person remembers and intends to do. Log who supplied the decisive fact and whether the final move changed appropriately. Rotate roles. If one person can dictate both answers alone, revisit who needs whose information.' },
  { terms: /\b(screen.reader|nonvisual|without sight|voiceover|talkback|nvda)\b/gi,
    hint: 'Nonvisual play: can a user of the target screen reader distinguish states requiring different next moves, including after reversing actions?',
    probe: 'Have a regular user of the target screen reader play through it. Construct two states requiring different next moves. Check whether they sound identical. After each action and any reversal, log the announced change, the state the player infers and their next choice. If distinct states sound alike, revise the spoken feedback and retest both.' },
  { terms: /\b(languages?|bilingual|locali[sz]\w*|translat\w*|multilingual|english and \w+)\b/gi,
    hint: 'Equivalent play: compare player reasoning and observable consequences of the same decision in each supported language.',
    probe: 'Prototype the same small decision in every required language now. Ask fluent players in each to predict each consequence before it appears and point to the words that led them there. If a clue gives away the answer or loses a meaning in one version, revise that clue and repeat across versions.' },
  { terms: /\b(accessib\w*|remappable|assistive)\b/gi,
    probe: 'Use the same decision in each supported mode with people who use that mode. Check the reasoning and information available to make the choice, alongside completion.' },
  { terms: /\b(puzzles?|deduc\w*|clues?|interpret\w*|myster\w*|irreversible|mistaken|ambigu\w*)\b/gi,
    hint: 'Causal legibility: before revealing an outcome, ask the player to predict what their action will change and explain the clue they used. Compare the prediction with the actual consequence.',
    probe: 'Build a pair of cases that differ by one decisive clue. Before committing, ask what the player expects to change and why. Log whether the choice flips with the clue and whether they can identify each consequence afterward. Separate an unclear clue from unreadable feedback by checking where the prediction first diverged.' },
  { terms: /\b(upgrades?|currenc\w*|craft\w*|loot|grind\w*|unlock\w*|econom\w*)\b/gi,
    probe: 'Progression pressure: compare two plausible spending or reward strategies across several runs. Track when the first meaningful choice arrives and whether one strategy dominates. Use supplied rates for arithmetic.' },
  { terms: /\b(aim\w*|dodge\w*|stamina|platformer|parry|timing|rhythm|climb\w*|movement|refills?)\b/gi,
    hint: 'Control and mastery: repeat the same encounter and change one cue or timing window. Record whether players anticipate the next decision and recover intentionally after a miss.',
    probe: 'Try the simplest repeating input pattern against deliberate choices in the same encounter. Vary one starting condition that should favor a different move. Trace the input sequence, resource state and result. If the pattern still wins, revisit the incentive. If players miss a useful alternative, test whether they can predict its effect first.' },
];

// Detailed instructions are for the person running a test. Use short prompts
// for the writer so it has to supply the actual game situation.
export function playtestMethods(pitch, context = {}, { supplyCovered = false, compact = false } = {}) {
  const text = [pitch, ...(context.requirements ?? [])].join(' ');
  return methods.filter(method => !supplyCovered || method.id !== 'supply')
    .map(({terms, probe,hint}) => {
      return {probe:compact && hint ? hint : probe, matches:new Set(activeMentions(text.toLowerCase(),terms)).size};
    })
    .filter(m => m.matches).sort((a,b) => b.matches-a.matches).slice(0,2).map(m => m.probe);
}
