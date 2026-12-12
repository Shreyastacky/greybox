import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './env.mjs';
import { calculateBalance } from './balance.mjs';
import { analyzeStrategy, strategyBrief } from './strategy.mjs';
import { analyzeTiming, timingBrief } from './timing.mjs';
import { matchmakingContext } from './matchmaking.mjs';
import { analyzeCues } from './cue-analysis.mjs';
import { CATEGORIES, renderTaxonomyForPrompt } from './taxonomy.mjs';

export const INTENSITIES = {
  gentle: 'Same honesty, warmer delivery. Lead with what to protect. No jokes at the idea\'s expense. Still never praise without evaluating.',
  honest: 'Direct and dry, like notes from a respected lead designer. No softening words, no padding.',
  brutal: 'Roast mode. Sharp, funny one-liners that land a real design point each. Short sentences. Merciless about the design, never about the person. The verdict should be quotable.',
};

const templates = new Map();
const compactTaxonomy = CATEGORIES.map(c => c.id + ' ' + c.name + ': ' + c.test).join('\n');
const fullTaxonomy = renderTaxonomyForPrompt();
export function loadPrompt(name, vars = {}) {
  const all = { taxonomy: name === 'judge' ? fullTaxonomy : compactTaxonomy, ...vars };
  if (!templates.has(name)) templates.set(name, readFileSync(join(ROOT, 'prompts', `${name}.md`), 'utf8'));
  const text = templates.get(name);
  return text.replace(/\{\{(\w+)\}\}/g, (m, key) => (key in all ? String(all[key]) : m));
}

export function roastPrompt(intensity = 'honest') {
  if (!INTENSITIES[intensity]) throw new Error(`Unknown intensity "${intensity}". Use: ${Object.keys(INTENSITIES).join(', ')}`);
  return loadPrompt('roast', { intensity, intensity_rules: INTENSITIES[intensity] });
}

// Renders a pitch + its context the same way everywhere (pipeline, critic, judge).
export function formatPitch({ pitch, context = {} }, computed = {}) {
  const lines = [`Pitch: ${pitch}`];
  if (context.platform) lines.push(`Platform: ${context.platform}`);
  if (context.team) lines.push(`Team: ${context.team}`);
  if (context.timeline) lines.push(`Timeline: ${context.timeline}`);
  if (context.references?.length) lines.push(`References: ${context.references.join(', ')}`);
  if (context.notes) lines.push(`Notes: ${context.notes}`);
  if (context.balance) lines.push('Calculated balance worksheet (use these results within their assumptions): ' + JSON.stringify(computed.worksheet ?? calculateBalance(context.balance)));
  if (context.strategy) lines.push('Player strategy under the supplied rules (independent outcomes, repeatable actions, fixed durations, no extra costs):\n' + strategyBrief(computed.strategy ?? analyzeStrategy(context.strategy)));
  if (context.timing) lines.push('Measured timing worksheet:\n' + timingBrief(computed.timing ?? analyzeTiming(context.timing)));
  if (context.cues) lines.push('Calculated player information. A redundant cue can bypass a role even if the score stays the same. Test the actual move in matched situations with and without the proposed cue. Name the cue, the expected move change and what would reverse your advice. Silence or repeating a call cannot establish whether a player used information.\n' +
    (computed.cues ?? analyzeCues(context.cues)).summary);
  const matchmaking = computed.matchmaking ?? (context.matchmaking ? matchmakingContext(pitch,context) : undefined);
  if (matchmaking) lines.push((matchmaking.kind === 'replay' ? 'Calculated queue replay: ' : 'Matchmaking playtest question: ') + matchmaking.summary);
  if (context.requirements?.length) lines.push('Required design constraints: ' + JSON.stringify(context.requirements));
  return lines.join('\n');
}
