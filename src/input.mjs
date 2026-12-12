import { INTENSITIES } from './prompts.mjs';
import { balanceInputs, calculateBalance } from './balance.mjs';
import { RequestError } from './request-error.mjs';
import { strategyInputs } from './strategy.mjs';
import { timingInputs } from './timing.mjs';
import { matchmakingInputs } from './matchmaking.mjs';
import { cueInputs } from './cue-analysis.mjs';
export { RequestError };

export function field(value, label, max, required = true) {
  if (!required && value == null) return '';
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    throw new RequestError(400, `${label} must contain ${required ? 1 : 0}–${max} characters.`);
  }
  return value.trim();
}

export function brief(input) {
  const title = field(input.title, 'Title', 100);
  const pitch = field(input.pitch, 'Pitch', 8000);
  const intensity = input.intensity ?? 'honest';
  if (!Object.hasOwn(INTENSITIES, intensity)) throw new RequestError(400, 'Choose a listed critique tone.');
  const ctx = input.context ?? {};
  if (typeof ctx !== 'object' || Array.isArray(ctx)) throw new RequestError(400, 'Context must be a JSON object.');
  const context = {};
  for (const key of ['team', 'platform', 'timeline']) context[key] = field(ctx[key], key, 160, false);
  const refs = ctx.references ?? [];
  if (!Array.isArray(refs) || refs.length > 8) throw new RequestError(400, 'Use up to eight reference games.');
  context.references = refs.map(r => field(r, 'Reference game', 100));
  const requirements = ctx.requirements ?? [];
  if (!Array.isArray(requirements) || requirements.length > 8) throw new RequestError(400, 'Use up to eight required design constraints.');
  if (requirements.length) context.requirements = requirements.map(r => field(r, 'Requirement', 240));
  if (ctx.balance !== undefined) context.balance = balanceInputs(calculateBalance(ctx.balance));
  if (ctx.strategy !== undefined) context.strategy = strategyInputs(ctx.strategy);
  if (ctx.timing !== undefined) context.timing = timingInputs(ctx.timing);
  if (ctx.matchmaking !== undefined) context.matchmaking = matchmakingInputs(ctx.matchmaking);
  if (ctx.cues !== undefined) context.cues = cueInputs(ctx.cues);
  return { title, pitch, context, intensity };
}
