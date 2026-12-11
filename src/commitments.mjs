// High-precision contradictions in recommendations. Broader questions about
// feasibility and relevance still go through the per-requirement model audit.
const nonvisual = /\bscreen[ -]reader\b|\bnonvisual\b|\bnon-visual\b|\bwithout sight\b/i;
const unlimitedUndo = /\bundo any (?:move|action)|\b(?:infinite|unlimited|unbounded) undos?\b/i;
const cappedUndo = /\b(?:limit|cap|restrict) (?:the )?undo (?:stack|history|depth) to (?:exactly )?(?:\d+|one|two|three|four|five)\b|\bcap of (?:\d+|one|two|three|four|five) undos?\b/i;
const visualOnly = /\b(?:pivot|switch|revert|convert|resort) to (?:a |an )?(?:purely visual|visual[ -]only|sighted[ -]only)\b/i;
const soloDeveloper = /(?:^solo\s*[,;:]|\bas a solo (?:developer|dev|designer)\b|\byou(?:'re| are) (?:working )?(?:a )?solo (?:developer|dev|designer)\b)/i;
const multipleDevelopers = /\b(?:[2-9]|[1-9]\d+|two|three|four|five|six|seven|eight|nine|ten)\s*[- ]?\s*(?:students?|dev(?:eloper)?s?|designers?|people|persons?|artists?|programmers?|members?|person team)\b/i;
const countWords = ['zero','one','two','three','four','five','six','seven','eight'];
const countToken = '(?:[1-8]|one|two|three|four|five|six|seven|eight)';
const asCount = token => /^[1-8]$/.test(token) ? Number(token) : countWords.indexOf(token);
const fixedParty = new RegExp('\\b(?:exactly|designed for|played by) (' + countToken + ') (?:human )?players?\\b(?! (?:or|and up|minimum|at least))','gi');
const dividedParty = new RegExp('\\b(?:one (?:player|person)|the (?:player|person) (?:who|holding))\\b[^.!?\\n]{0,160}\\b(?:while|and|but) the other (' + countToken + ') (?:(?:players?|participants?|people)\\b|(?:must|can|see|hold|choose|remember|read|wait|steer)\\b)','gi');
const smallTrial = new RegExp('\\b(?:playtests?|tests?|sessions?|rounds?|trials?)\\b[^.!?;\\n]{0,70}?\\bwith (?:only )?(' + countToken + ') (?:students?|testers?|participants?|players?)\\b','gi');

// Only infer a roster from explicit fixed counts or an exhaustive division
// of participants. Team size and the number of people recruited are separate.
export function sessionSize(pitch, context = {}) {
  const text = [pitch,...(context.requirements ?? [])].join('\n');
  const counts = new Set();
  for (const m of text.matchAll(fixedParty)) counts.add(asCount(m[1].toLowerCase()));
  for (const m of text.matchAll(dividedParty)) counts.add(1 + asCount(m[1].toLowerCase()));
  return counts.size === 1 ? [...counts][0] : null;
}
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
  const party = sessionSize(pitch,context);
  const roster = party ? [`The full group interaction uses ${party} players per session. A smaller component check can test individual inputs but cannot validate the full group.`] : [];
  return [...new Set([...(context.requirements ?? []), ...quoted, ...roster])];
}

export function recommendationIssues(sentence, pitch, context = {}, { experiment = true } = {}) {
  const issues = [];
  const requirements = [pitch, ...(context.requirements ?? [])].join('\n');
  // Quoting a rejected alternative ("do not switch to ...") is legitimate.
  const affirmative = sentence.replace(/\b(?:do not|don't|never|avoid)\s+[^.;!?]{0,60}?(?:visual[ -]only|sighted[ -]only|purely visual)/gi,'');
  if (nonvisual.test(requirements) && visualOnly.test(affirmative)) {
    issues.push('the recommendation removes required nonvisual access.');
  }
  if (unlimitedUndo.test(requirements) && cappedUndo.test(sentence) &&
      !/\b(?:do not|don't|never) (?:limit|cap|restrict)\b/i.test(sentence)) {
    issues.push('retain the explicitly unlimited undo; test receipt readback or restore history visibility without capping undo.');
  }
  if (experiment && nonvisual.test(requirements) && /\bblindfold(?:ed)?\b|\beyes closed\b/i.test(sentence) &&
      !/\b(?:NVDA|VoiceOver|TalkBack|JAWS|screen[ -]reader users?)\b/i.test(sentence)) {
    issues.push('verify screen-reader interaction with the target reader and a user of that reader. A blindfold exercise alone cannot establish compatibility.');
  }
  if (multipleDevelopers.test(context.team ?? '') && soloDeveloper.test(sentence)) {
    issues.push('the recommendation incorrectly describes the stated development team as solo.');
  }
  if (experiment) {
    const party = sessionSize(pitch,context);
    for (const clause of sentence.split(/[.!?;\n]/)) {
      if (!party || !/\b(?:hand[ -]?off|pass(?:ing)?|recall|coordinat\w*|communicat\w*|group interaction|shared|co-?op\w*)\b/i.test(sentence)) continue;
      if (/\b(?:component|control arm|control group|control condition|individual|observers?|moderators?|facilitators?|additional|at least|plus|and (?:one|two|three|another|a third))\b/i.test(clause)) continue;
      if ([...clause.matchAll(smallTrial)].some(m => asCount(m[1].toLowerCase()) < party)) {
        issues.push(`use ${party} players for the full group test. A smaller session cannot reproduce the stated roles; separate any individual component check.`);
        break;
      }
    }
  }
  const language = droppedLanguage(sentence,pitch,context.requirements ?? []);
  if (language) issues.push('retain required language support for ' + language + ' in the test and its fallback.');
  return issues;
}

export function commitmentIssues(output, pitch, context = {}) {
  const issues = [];
  for (const [i, point] of output.points.entries()) {
    const findings = [
      ...recommendationIssues(point.fix, pitch, context, { experiment: false }),
      ...recommendationIssues(point.cheap_test, pitch, context),
    ];
    for (const finding of findings) issues.push('Point ' + (i + 1) + ': ' + finding);
  }
  return [...new Set(issues)];
}
