// Reusable playtest designs for plain-text briefs. Every match must cite the
// designer's words. These are experiments to consider, never measured facts.
const probes = [
  {
    id:'shared-device', title:'What happens between turns?',
    cost:'Shorter turns mean more handoffs. A task for waiting players can also compete with the information they need to remember.',
    when:[/\b(?:pass(?:ing)?|hand(?:ing)? off|shar(?:e|ed|ing)|one|single|same)\b.{0,36}\b(?:phone|device|tablet|controller|keyboard|handset)\b/i,
      /\b(?:co-?op(?:erative(?:ly)?)?|players|person|people|friends|others?|pass.and.play|partners?|team[ -]?mates?)\b/i],
    test:'Run two rotations on one device with equivalent tasks. Shorten only the wait in one. At each handoff, privately ask the waiting players what they remember and what they plan to contribute. Record time since their last meaningful action, missed facts and choices before the device returns.',
    decide:'If recall improves but waiting players still have no decision, let them prepare the next move during the active turn. If they plan but forget, shorten the gap before they use that information.'
  },
  {
    id:'state', title:'Can the player reconstruct the present?',
    cost:'An extra state cue takes attention on every turn and can give away a deduction if it describes the solution.',
    when:[/\b(?:history|log|last|previous|recent|memory|remember|trail|forget\w*)\b/i,
      /\b(?:undo|puzzle|commands?|map|track|navigate|inventory|location|journal|rooms?)\b/i],
    test:'Save one legal sequence of recent actions. Replay that exact sequence from two different earlier states that lead to different best moves now. Give the player only the usual information and ask for their current state and next move before they act. Verify the histories really look or sound identical.',
    decide:'If the states are indistinguishable even to the designer, name just the missing fact in plain language through the existing channel. If the cue is present but missed, compare its placement. Keep history limits and legal moves intact.'
  },
  {
    id:'access',title:'What changed after that action?',
    cost:'Extra speech can interrupt rapid input. Check what a player hears when two actions arrive close together.',
    when:[/\b(?:screen[ -]reader|voiceover|talkback|nvda|non[ -]?visual|without sight)\b/i],
    test:'Have a regular user of the intended screen reader navigate a short route using that reader. Include a wrong turn and, where allowed, consecutive undos. Record what the reader announces, where focus lands and what the player believes changed after each step.',
    decide:'Compare each report and next action with the actual restored state. If a transition goes silent or leaves stale focus, repair that event and replay it with the same reader. Preserve the available actions and nonvisual access.'
  },
  {
    id:'localization',title:'Does the same reasoning survive translation?',
    cost:'Preserving the same inference can mean giving up a favorite turn of phrase. A clue edit then needs checking in every version.',
    when:[/\b(?:bilingual|multilingual|locali[sz]\w+|translat\w+|languages|(?:English|Spanish|French|German|Japanese|Hindi|Portuguese|Mandarin|Korean) and [A-Za-z]+)\b/i],
    test:'Author one small case in every required language now. Keep consequences fixed. Ask fluent players in each version to choose and explain which words licensed their inference before the result appears.',
    decide:'If one wording eliminates a plausible alternative, change that clue and compare explanations again. A shared correct answer can hide different reasoning.'
  },
  {
    id:'deduction',title:'Could a guess look like a deduction?',
    cost:'A stronger clue can turn elimination into simple matching. Check that the player still needs more than one fact.',
    when:[/\b(?:contradict\w*|deduc\w*|mistaken|unreliable|alibi\w*|evidence|false|lying|lies|ambiguous|overlap\w*)\b/i,
      /\b(?:truth|true|clue\w*|statements?|claims?|describ\w*|suspects?|identif\w*|infer\w*|witness\w*|testimon\w*)\b/i],
    test:'Make a tiny grid of possible answers against the stated clues. Cross out only answers forbidden by the rules. Give players one uniquely solvable case and one where two answers survive. Ask for the alternatives they can rule out and why before they commit.',
    decide:'If even the grid leaves two answers, treat that case as ambiguous. If the grid singles out one but players guess, change how the decisive evidence is presented. Retest with the decisive clue swapped and order shuffled.'
  },
  {
    id:'consequence',title:'Can the player trace the consequences?',
    cost:'More explicit feedback can spoil an intended surprise. Reveal what changed without explaining the next move.',
    when:[/\b(?:irreversible|permanent\w*|cannot (?:undo|reverse)|one[ -]way|consequences?|affect\w*|interpret\w*|rippl\w*|chain reaction|branch\w*)\b/i],
    test:'Before a consequential choice, ask the player to predict each affected outcome separately. Resolve it. Ask what changed, why, and what can still be undone. Compare with the intended outcomes one by one. Run a matched alternate choice on a separate fresh copy.',
    decide:'If the prediction was wrong, clarify the stakes before commitment. If the prediction was right but the result went unnoticed, make each change readable afterward. Preserve any irreversible decision in the actual game.'
  },
  {
    id:'cooperation',title:'Whose information changes the move?',
    cost:'Giving each role a crucial fact makes a missed call more costly. Check that a pair can still recover from a misunderstanding.',
    when:[/\b(?:co-?op(?:erative(?:ly)?)?|co-?pilots?|team[ -]?mates?|partners?|pass.and.play|asymmetric\w*|two[ -]player|work together)\b/i],
    test:'Keep the decision maker’s view fixed. Change one private fact for a partner so the other move becomes preferable. Privately record each initial plan, then allow normal communication. Log the shared move and who supplied the deciding fact. Swap roles and reverse order.',
    decide:'If one person dictates both moves alone, give a partner sole access to the fact that distinguishes the two cases. If that fact arrives but the move stays wrong, clarify its consequence. Keep the actual decision with the players.'
  },
  {
    id:'cycle',title:'Can one repeating pattern win?',
    cost:'Reducing the payoff for repetition can also remove a recovery option for beginners. Check a run starting low on resources.',
    when:[/\b(?:refills?|recovers?|restores?|regenerat\w*|refunds?|recharge\w*|replenish\w*|resets?)\b/i,
      /\b(?:stamina|energy|mana|charges?|cooldowns?|resources?|durability|ammunition|fuel|boost)\b/i],
    test:'Trace the shortest repeating input cycle that could renew its own cost. Log each action, each resource before and after it, and progress. Compare with deliberate choices from the same starting state. Mark unspecified costs and caps as prototype assumptions.',
    decide:'A loop that only stalls is different from one that also advances. If repetition advances just as reliably across different choices, change one incentive and repeat. Otherwise keep the rule and find out whether players can see when to break the cycle.'
  },
  {
    id:'execution',title:'Did they choose it or miss the input?',
    cost:'A clearer cue can make the answer obvious. A wider input window can reduce the advantage of precise play.',
    when:[/\b(?:climb\w*|grips?|platformer|parry|rhythm|jump\w*|dodg\w*|combos?|timing|steer\w*|dri(?:ve|ving))\b/i],
    test:'Reuse one short section. Mark two decision points that favor different moves. Ask for the intended input and reason before each attempt, then log the actual input, route and outcome. Reverse the starting conditions and check whether the plans switch.',
    decide:'Correct plans with missed inputs point to execution. Identical plans despite different incentives call for a clearer cue. If either action works equally well everywhere, change the decision itself before making more levels.'
  },
  {
    id:'input',title:'Did the game read the intended action?',
    cost:'Filtering accidental inputs can suppress quick deliberate ones. Include both in the next pass.',
    when:[/\b(?:webcam|microphone|gesture\w*|motion controls?|voice controls?|touchscreen|eye tracking|hand tracking|controllers?|vr|typing)\b/i],
    test:'Prototype a single encounter with the target input. Record the intended action, the event the game received and when feedback appeared. Include deliberate inaction. Replay with the same decisions triggered by hand as a diagnostic control.',
    decide:'If the control succeeds but the real input fails, investigate missed or accidental triggers before tuning the challenge. If both fail at the same decision, inspect the rule and feedback first.'
  },
  {
    id:'transfer',title:'Does the player learn the rule or memorize the answer?',
    cost:'More varied examples take longer to author and can make the first lesson harder.',
    when:[/\b(?:teach\w*|educational|tutorial|training game|learn to|onboarding|practice mode)\b/i],
    test:'Teach one rule through play. Then give a fresh task using that rule with different surface details, and a familiar-looking task where the old answer is wrong. Ask for a prediction and explanation before either result.',
    decide:'If success follows familiar labels, vary the examples. If the explanation is sound but applying the rule fails, simplify the input and try a new transfer task.'
  },
  {
    id:'agency',title:'What can the player change under this restriction?',
    cost:'An added cost can make experimentation less inviting. Check whether a first mistake discourages a second try.',
    when:[/\b(?:cannot|can.t|unable to|can only|immobile|fixed in place|stationary|without moving|rooted in place)\b/i],
    test:'Keep the restriction. Build a small scene with two competing needs. Give a player one chance to intervene, then repeat with priorities reversed. Compare both outcomes with a run where the player does nothing.',
    decide:'If acting and waiting produce the same outcome, give an existing action a visible consequence. If one action wins both situations, introduce a cost that makes timing or targeting matter before expanding the scene.'
  },
  {
    id:'authorship',title:'How many distinct outcomes must the team author?',
    cost:'Rejoining paths saves writing but can make later decisions feel predetermined.',
    when:[/\b(?:dialogue|branching|endings|story choices|conversation\w*|multiple paths|social simulation|narrative game)\b/i],
    test:'Map one scene on cards. Count the distinct states that must survive into the next scene. Replay after changing a single early choice and ask which later reaction the player attributes to it.',
    decide:'If branches are costly but feel identical, rejoin them earlier and preserve one recognizable consequence. If players cannot see why a later result changed, test an earlier reaction to the same choice.'
  },
  {
    id:'inference',title:'Which observation changes the player’s theory?',
    cost:'An extra explanation creates room for bluffing but makes a correct accusation harder to justify.',
    when:[/\b(?:social deduction|traitor|hidden roles?|impostors?|bluff\w*|deception|investigation)\b/i],
    test:'Replay one short incident with the hidden role assigned differently. Record what each player could actually see and whom they suspect before and after discussion. Ask which observation changed their mind.',
    decide:'If the same player is blamed regardless of the evidence, vary the evidence available before the vote. If one observation gives the answer away, give it a plausible innocent explanation and retest.'
  },
  {
    id:'generation',title:'Can the generator produce an unfair situation?',
    cost:'Rejecting difficult cases can make successive runs feel alike. Keep a record of which layouts disappear.',
    when:[/\b(?:procedural\w*|generated|randomi[sz]\w*|shuffl\w*|random layouts?|random encounters?|random spawn\w*)\b/i],
    test:'Keep the starting conditions for a typical case and two extremes. Trace the earliest moment the player can recognize the next challenge and the last moment they could still respond. Replay the same cases after a mistake.',
    decide:'If the response window vanishes, reject or repair that case. If a path exists but the player cannot see it in time, test earlier information before narrowing the range of possible layouts.'
  },
  {
    id:'feedback',title:'Can the player explain a loss and prevent it?',
    cost:'Earlier warnings can ease tension. Try the latest warning that still leaves room for a deliberate response.',
    when:[/\b(?:unhappy|happiness|reputation|morale|impatient|approval|survival|survive|pressure|countdown|running out|starv\w*|time limit)\b/i],
    test:'Stop just before a consequential loss. Ask what is about to happen, which prior action caused it and what could still be done. Replay from the last recoverable state after changing just one decision.',
    decide:'If players identify the cause too late, move the warning to the last useful decision. If they predict the loss but no available response helps, adjust the recovery window.'
  },
  {
    id:'scale',title:'Does the smallest version deserve more content?',
    cost:'One area is cheap to revise but cannot establish that distant areas will interact well.',
    when:[/\b(?:open[ -]world|mmo\w*|hundreds of|thousands of|massively multiplayer|entire city|real[ -]world scale)\b/i],
    test:'Build one representative area with one repeatable activity and just enough content for a return visit. Time the work needed to make and check that area. Ask the player what they would do differently on the return.',
    decide:'If the second visit repeats unchanged, improve the decision before multiplying areas. If it works, estimate the cost of a second area from the measured work and identify what can be reused.'
  },
  {
    id:'progression',title:'What would an optimizer skip?',
    cost:'Reducing safe income can punish players who need practice. Compare a new player’s first purchase as well.',
    when:[/\b(?:farm (?:for|loot|xp|gold)|grind\w*|unlock\w*|upgrades?|currency|idle|tycoon|economy|spend\w*|earn\w*)\b/i],
    test:'Start two fresh runs. In one, repeat the safest available earning action. In the other, take the intended progression path. Keep time equal. Log rewards, meaningful choices, unlocks and which parts of the game each path bypasses.',
    decide:'If repetition earns at least as much while skipping the core activity, change where progress comes from and replay both routes. Check whether the player pursuing a particular unlock would make a different choice.'
  },
  {
    id:'participation',title:'Can the first arrival actually play?',
    cost:'Smaller groups change the mix of possible interactions. Coordinated starts restrict when players can join.',
    when:[/\b(?:matchmak\w*|concurrent|lobb(?:y|ies)|battle royale|auction house|player.driven market|other players|twitch chat|viewers)\b/i],
    test:'Open an empty session. Stagger arrivals across the required roles and include a departure. Record time until each participant can make a consequential choice. Count those who leave or are still waiting separately.',
    decide:'If the active role depends on an absent one, test a smaller session or a coordinated start while retaining the required participants. If everyone starts promptly but waits between actions, shorten the turn cycle instead.'
  },
  {
    id:'recovery',title:'What survives a mistake?',
    cost:'Signaling failure sooner can invite constant restarts. Watch whether players still try a difficult recovery.',
    when:[/\b(?:one chance|one jump|exactly one|permadeath|breaks?|crumbles?|decay\w*|vanish\w*|lose access|consum\w*|destroy\w*)\b/i],
    test:'Spend or lose a critical option at the earliest legal moment. Trace the remaining path to the goal. Compare with a run that saves it. Ask the player when they realized that the option would be gone and how they tried to recover.',
    decide:'If recovery exists but players immediately restart, make the remaining route easier to discover. If no path remains, reveal that outcome promptly or provide a deliberate reset within the stated rules.'
  },
];

// Keep the same local exclusion rule in both the detailed and fallback guides.
export function activeMentions(source,pattern) {
  return [...source.matchAll(new RegExp(pattern,'gi'))].filter(hit=>{
    const before=source.slice(Math.max(0,hit.index-64),hit.index);
    const after=source.slice(hit.index+hit[0].length,hit.index+hit[0].length+48);
    return !/\b(?:no|without|removed?|disabled?|dropped|avoid|exclude|instead of|not (?:using|adding|supporting))\s+(?:(?:a|an|the|any|all|our|old|real|online|public|local)\s+){0,3}$/i.test(before) &&
      !/^\s+(?:(?:is|was|has been)\s+)?(?:off|removed|disabled|excluded|ruled out|not supported)\b/i.test(after);
  }).map(hit=>hit[0]);
}

export function decisionProbes(pitch,context={}, {supplyCovered=false}={}) {
  const sources=[pitch,...(context.requirements ?? [])];
  const result=[];
  for (const {when,...probe} of probes) {
    if (supplyCovered && probe.id==='participation') continue;
    const anchors=when.map(pattern=>{
      for (const source of sources) {
        const [hit]=activeMentions(source,pattern);
        if (hit) return hit;
      }
    });
    if (anchors.every(Boolean)) result.push({...probe,anchors:[...new Set(anchors)]});
  }
  return result.slice(0,supplyCovered ? 1 : 2);
}

export function probeInstructions(probes) {
  if (!probes.length) return '';
  return [
    'Review these possible failures independently. Use one finding per applicable question. Discard a suggestion if its premise is absent. Each is a proposed experiment, never a fact about the design.',
    ...probes.map(p=>[p.title,p.test,p.decide].join(' ')),
    'Turn each applicable test into a tiny worked example for this particular game. Supply actual contrasting situations and moves as proposed test material. Make the fix conditional on the observation. Keep the original rules in the first trial. No invented player statistics.',
  ].join('\n');
}
