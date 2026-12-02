// The Slop Taxonomy: single source of truth.
// Used by the deterministic linter (phrase rules), and rendered into the critic
// and judge prompts (categories). Human-readable version: docs/slop-taxonomy.md.

export const CATEGORIES = [
  {
    id: 'S1',
    name: 'Swap-test failure',
    test: 'Would this point still make sense pasted into a critique of a different game? If yes, it is slop.',
    bad: 'Make sure the core gameplay loop is fun and rewarding.',
    good: 'Your repair minigame repeats every night with no new failure states; by night 4 it is muscle memory, not tension.',
  },
  {
    id: 'S2',
    name: 'Feature-list reflex',
    test: 'Does it suggest a stock feature (crafting, skill tree, multiplayer, procedural generation, daily rewards, leaderboards) without tying it to this game\'s loop and fantasy?',
    bad: 'Add procedural generation for replayability.',
    good: 'Randomise which two lighthouse systems fail each night, so the repair order becomes the decision.',
  },
  {
    id: 'S3',
    name: 'Buzzword fog',
    test: 'Does it lean on words that sound like analysis but carry none: immersive, engaging, unique, dynamic, rich, compelling, seamless, meaningful (unqualified)?',
    bad: 'Create a more immersive and engaging atmosphere.',
    good: 'Cut the HUD at night; make the lamp\'s flicker the only fuel gauge.',
  },
  {
    id: 'S4',
    name: 'Cheerleading',
    test: 'Does it praise the idea instead of evaluating it (great idea, love this, lots of potential, exciting concept)?',
    bad: 'What a cool concept! This has huge potential.',
    good: 'The strongest thing here is the dawn trade: it is the only moment of calm. Protect it.',
  },
  {
    id: 'S5',
    name: 'Hedge mush',
    test: 'Does it hide the opinion behind maybe / you might consider / it could be worth exploring / it depends, without committing?',
    bad: 'You might want to consider possibly exploring a different progression approach.',
    good: 'Drop the XP system. Progression should be the lighthouse itself getting upgraded.',
  },
  {
    id: 'S6',
    name: 'Breadth over depth',
    test: 'More than 3 points, or a list of many shallow ideas instead of a few deep ones.',
    bad: '10 ways to improve your game: 1) better art 2) more levels 3) ...',
    good: 'Three points, ranked by how much they change whether the game works.',
  },
  {
    id: 'S7',
    name: 'Free lunch',
    test: 'Does a suggestion pretend to have no cost? Every design change costs scope, clarity, or another feature.',
    bad: 'Add a story mode to give players more context.',
    good: 'A story mode costs you ~40% of your timeline and fights the roguelike structure; only do it if runs feel meaningless in playtests.',
  },
  {
    id: 'S8',
    name: 'Unsupported claim',
    test: 'Does it claim what players like or how something works without a concrete reference game or reasoning?',
    bad: 'Players love base-building, so add more of it.',
    good: 'Darkwood splits day scavenging from night defence the same way; the night half carries the game and the day half is where reviews complain.',
  },
  {
    id: 'S9',
    name: 'Scope blindness',
    test: 'Does it ignore the team size, timeline, or platform the user gave (e.g. telling a solo dev to add online co-op)?',
    bad: 'Add online co-op so friends can play together.',
    good: 'Solo, 3 months: co-op is off the table. Fake the social feel with an async ghost of a friend\'s best night.',
  },
  {
    id: 'S10',
    name: 'Not testable',
    test: 'Is there no cheap, concrete way to check the advice (a paper prototype, a one-weekend greybox, a 5-player test)?',
    bad: 'Iterate on the balance until it feels right.',
    good: 'Paper-prototype one night with dice for failures; if you are bored by round 3, the night needs a second verb.',
  },
  {
    id: 'S11',
    name: 'Priority inversion',
    test: 'Does it spend attention on surface (art style, UI polish, monetisation, marketing) while the core loop has a bigger unaddressed problem?',
    bad: 'Consider a pixel art style to stand out on Steam.',
    good: 'Art style is irrelevant until the night phase survives a greybox playtest.',
  },
  {
    id: 'S12',
    name: 'AI-isms',
    test: 'Tell-tale chatbot phrasing: delve, tapestry, testament to, it\'s not just X it\'s Y, elevate, game-changer, in today\'s landscape, at the end of the day.',
    bad: 'This isn\'t just a game, it\'s a testament to the rich tapestry of survival.',
    good: '(Say the actual thing.)',
  },
];

// Deterministic phrase rules. `hard` = never acceptable in Greybox output.
// `soft` = suspicious; acceptable only when made concrete (the critic decides).
// Patterns are case-insensitive and matched on output text fields (never on quotes of the user's pitch).
export const PHRASE_RULES = [
  // S2 feature-list reflex
  { id: 'add-crafting', cat: 'S2', severity: 'soft', re: /\badd(ing)?\s+(a\s+)?crafting\b/i },
  { id: 'add-multiplayer', cat: 'S2', severity: 'soft', re: /\badd(ing)?\s+(online\s+)?(multiplayer|co-?op)\b/i },
  { id: 'add-skill-tree', cat: 'S2', severity: 'soft', re: /\badd(ing)?\s+(a\s+)?skill\s*trees?\b/i },
  { id: 'procgen-replay', cat: 'S2', severity: 'hard', re: /procedural(ly)?\s+generat\w*[^.]{0,60}replay(ability|value)/i },
  { id: 'for-replayability', cat: 'S2', severity: 'soft', re: /\bfor\s+(more\s+|added\s+|increased\s+)?replay(ability|\s+value)\b/i },
  { id: 'daily-rewards', cat: 'S2', severity: 'soft', re: /\bdaily\s+(login\s+)?rewards?\b/i },

  // S3 buzzword fog
  { id: 'immersive', cat: 'S3', severity: 'soft', re: /\bimmersi(ve|on)\b/i },
  { id: 'engaging', cat: 'S3', severity: 'soft', re: /\b(engaging|engagement)\b/i },
  { id: 'unique-experience', cat: 'S3', severity: 'hard', re: /\bunique\s+(and\s+\w+\s+)?(experience|gameplay|twist)\b/i },
  { id: 'compelling', cat: 'S3', severity: 'soft', re: /\bcompelling\b/i },
  { id: 'rich-world', cat: 'S3', severity: 'hard', re: /\brich\s+(lore|world|story|narrative|experience)\b/i },
  { id: 'dynamic', cat: 'S3', severity: 'soft', re: /\bdynamic\b/i },
  { id: 'seamless', cat: 'S3', severity: 'hard', re: /\bseamless(ly)?\b/i },
  { id: 'sense-of-progression', cat: 'S3', severity: 'soft', re: /\bsense\s+of\s+(progression|accomplishment|achievement)\b/i },
  { id: 'keep-players-hooked', cat: 'S3', severity: 'hard', re: /\bkeep\s+(the\s+)?players?\s+(hooked|engaged|coming\s+back)\b/i },
  { id: 'fun-and-rewarding', cat: 'S3', severity: 'hard', re: /\bfun\s+and\s+(rewarding|engaging)\b/i },

  // S4 cheerleading
  { id: 'great-idea', cat: 'S4', severity: 'hard', re: /\b(great|cool|awesome|fantastic|amazing|interesting|exciting)\s+(idea|concept|premise|pitch)\b/i },
  { id: 'love-this', cat: 'S4', severity: 'hard', re: /\bi\s+(really\s+)?love\s+(this|the|your)\b/i },
  { id: 'potential', cat: 'S4', severity: 'hard', re: /\b(has|have|with)\s+(a\s+lot\s+of|lots\s+of|huge|great|tons\s+of)\s+potential\b/i },

  // S5 hedge mush
  { id: 'might-want-to', cat: 'S5', severity: 'soft', re: /\byou\s+(might|may)\s+want\s+to\b/i },
  { id: 'consider-adding', cat: 'S5', severity: 'soft', re: /\bconsider\s+(adding|implementing|incorporating|exploring)\b/i },
  { id: 'worth-exploring', cat: 'S5', severity: 'soft', re: /\b(could|might)\s+be\s+worth\s+(exploring|considering|looking)\b/i },
  { id: 'its-important-to', cat: 'S5', severity: 'soft', re: /\bit'?s\s+(important|crucial|essential|vital)\s+to\b/i },

  // S10 not testable
  { id: 'iterate-until', cat: 'S10', severity: 'soft', re: /\biterate\s+(on\s+\w+\s+)?until\b/i },
  { id: 'playtest-generic', cat: 'S10', severity: 'soft', re: /\bplaytest(ing)?\s+(it\s+)?(a\s+lot|extensively|thoroughly|often)\b/i },

  // S12 AI-isms
  { id: 'delve', cat: 'S12', severity: 'hard', re: /\bdelv(e|es|ing)\b/i },
  { id: 'tapestry', cat: 'S12', severity: 'hard', re: /\btapestry\b/i },
  { id: 'testament', cat: 'S12', severity: 'hard', re: /\btestament\s+to\b/i },
  { id: 'not-just-x', cat: 'S12', severity: 'hard', re: /\b(it'?s|this\s+is|isn'?t)\s+not\s+just\b|\bisn'?t\s+just\s+(a|an)\b/i },
  { id: 'elevate', cat: 'S12', severity: 'hard', re: /\belevat(e|es|ing)\b/i },
  { id: 'game-changer', cat: 'S12', severity: 'hard', re: /\bgame[-\s]?changer\b/i },
  { id: 'landscape', cat: 'S12', severity: 'hard', re: /\bin\s+today'?s\s+(\w+\s+)?landscape\b/i },
  { id: 'end-of-day', cat: 'S12', severity: 'hard', re: /\bat\s+the\s+end\s+of\s+the\s+day\b/i },
  { id: 'resonate', cat: 'S12', severity: 'soft', re: /\bresonat(e|es|ing)\s+with\s+players\b/i },
];

export function renderTaxonomyForPrompt() {
  return CATEGORIES.map(
    (c) => `${c.id} ${c.name}\n  Test: ${c.test}\n  Slop: "${c.bad}"\n  Greybox: "${c.good}"`
  ).join('\n');
}
