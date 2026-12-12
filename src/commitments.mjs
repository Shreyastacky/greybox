// High-precision contradictions in recommendations. Broader questions about
// feasibility and relevance still go through the per-requirement model audit.
const nonvisual = /\bscreen[ -]reader\b|\bnonvisual\b|\bnon-visual\b|\bwithout sight\b/i;
const unlimitedUndo = /\bundo any (?:move|action)|\b(?:infinite|unlimited|unbounded) undos?\b/i;
const cappedUndo = /\b(?:limit|cap|restrict) (?:the )?undo(?: stack| history| depth)? to (?:(?:exactly|precisely|only|the|last) ){0,3}(?:\d+|one|two|three|four|five)\b|\bcap of (?:\d+|one|two|three|four|five) undos?\b|\b(?:\d+|one|two|three|four|five)[ -]undo (?:limit|cap)\b/i;
const visualOnly = /\b(?:pivot|switch|revert|convert|resort) to (?:a |an )?(?:purely visual|visual[ -]only|sighted[ -]only)\b/i;
const soloDeveloper = /(?:^solo\s*[,;:]|\bas a solo (?:developer|dev|designer)\b|\byou(?:'re| are) (?:working )?(?:a )?solo (?:developer|dev|designer)\b)/i;
const multipleDevelopers = /\b(?:[2-9]|[1-9]\d+|two|three|four|five|six|seven|eight|nine|ten)\s*[- ]?\s*(?:students?|dev(?:eloper)?s?|designers?|people|persons?|artists?|programmers?|members?|person team)\b/i;
const displayNames = new Intl.DisplayNames(['en'], {type:'language',fallback:'none'});
const languageNames = new Set();
for (const first of 'abcdefghijklmnopqrstuvwxyz') {
  for (const second of 'abcdefghijklmnopqrstuvwxyz') {
    const name = displayNames.of(first+second);
    if (name) languageNames.add(name.toLowerCase());
  }
}

function droppedLanguage(recommendation, pitch, explicit) {
  const requiredSentences = pitch.split(/[.!?\n]/).filter(s => /\b(?:must|required|requires?|both|supports?)\b/i.test(s));
  const locked = [...explicit,...requiredSentences].join(' ').toLowerCase().match(/\p{L}+/gu) ?? [];
  const remove = /\b(?:cut|drop|remove|abandon|disable|omit)\s+(?:support for )?([a-z]+)(?=$|[.,;!]|\s+(?:from|entirely|altogether|support|localization|if)\b)/gi;
  for (const match of recommendation.matchAll(remove)) {
    const name = match[1].toLowerCase();
    const negated = /(?:do not|don't|never|cannot|can't)\s*$/i.test(recommendation.slice(0,match.index));
    if (!negated && languageNames.has(name) && locked.includes(name)) return name;
  }
}

export function requiredConditions(pitch, context, extracted) {
  // Keep explicitly signalled obligations even if the extractor overlooks
  // them. Its additional quotes can capture requirements expressed implicitly.
  const clauses = pitch.match(/[^.!?\n]+[.!?]?/gu) ?? [];
  const signalled = clauses.filter(s => /\bmust\b|\brequired to\b|\bhas to work\b/i.test(s) || nonvisual.test(s) || unlimitedUndo.test(s));
  const quoted = [...new Set([...signalled.map(s=>s.trim()), ...extracted])].slice(0,8);
  return [...new Set([...(context.requirements ?? []), ...quoted])];
}

export function recommendationIssues(sentence, pitch, context = {}, { experiment = true } = {}) {
  const issues = [];
  const requirements = [pitch, ...(context.requirements ?? [])].join('\n');
  // Quoting a rejected alternative ("do not switch to ...") is legitimate.
  const affirmative = sentence.replace(/\b(?:do not|don't|never|avoid)\s+[^.;!?]{0,60}?(?:visual[ -]only|sighted[ -]only|purely visual)/gi,'');
  if (nonvisual.test(requirements) && visualOnly.test(affirmative)) {
    issues.push('the recommendation removes required nonvisual access.');
  }
  const uncapped = /\b(?:do not|don't|never|avoid|remove|drop|without|reject)(?: adding| add| impose| imposing)?(?: a| the)?\s*$/i;
  if (unlimitedUndo.test(requirements) && [...sentence.matchAll(new RegExp(cappedUndo,'gi'))]
      .some(match => !uncapped.test(sentence.slice(0,match.index)))) {
    issues.push('retain the explicitly unlimited undo; test receipt readback or restore history visibility without capping undo.');
  }
  if (experiment && nonvisual.test(requirements) && /\bblindfold(?:ed)?\b|\beyes closed\b/i.test(sentence) &&
      !/\b(?:NVDA|VoiceOver|TalkBack|JAWS|screen[ -]reader users?)\b/i.test(sentence)) {
    issues.push('verify screen-reader interaction with the target reader and a user of that reader. A blindfold exercise alone cannot establish compatibility.');
  }
  if (multipleDevelopers.test(context.team ?? '') && soloDeveloper.test(sentence)) {
    issues.push('the recommendation incorrectly describes the stated development team as solo.');
  }
  const language = droppedLanguage(sentence,pitch,context.requirements ?? []);
  if (language) issues.push('retain required language support for ' + language + ' in the test and its fallback.');
  return issues;
}

export function commitmentIssues(output, pitch, context = {}) {
  const issues = [];
  const implementation = /\b(?:relies on|requires|depends on|needs)\s+(?:a |an )?(natural language (?:processing|parsing)|NLP|machine learning|generative AI|large language model|LLM|real[ -]time translation)\b/i.exec(output.verdict);
  const conditional = implementation && /\b(?:if|whether|unless|assuming|suppose)\b[^.!?]*$/i.test(output.verdict.slice(0,implementation.index));
  if (implementation && !conditional && ![pitch,...(context.requirements ?? []),context.notes ?? ''].some(text =>
      text.toLowerCase().includes(implementation[1].toLowerCase()))) {
    issues.push('The verdict assumes a technical implementation the designer did not specify. Base the decision on the player interaction and treat implementation options as proposals.');
  }
  for (const [i, point] of output.points.entries()) {
    const findings = [
      ...recommendationIssues(point.fix, pitch, context, { experiment: false }),
      ...recommendationIssues(point.cheap_test, pitch, context),
    ];
    for (const finding of findings) issues.push('Point ' + (i + 1) + ': ' + finding);
  }
  return [...new Set(issues)];
}
