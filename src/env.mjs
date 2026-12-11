import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Minimal .env loader. Never overrides variables already set in the shell.
export function loadEnv(file = join(ROOT, '.env')) {
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

export function getConfig(overrides = {}) {
  loadEnv();
  const e = process.env;
  const provider = overrides.provider ?? e.LLM_PROVIDER;
  if (!provider) {
    process.stderr.write('No LLM_PROVIDER set (no .env?). Using the MOCK model: outputs are fake. See README to add a free API key.\n\n');
  }
  return {
    provider: provider || 'mock',
    baseUrl: overrides.baseUrl ?? e.LLM_BASE_URL,
    apiKey: e.LLM_API_KEY,
    model: overrides.model ?? e.LLM_MODEL,
    auditModel: e.LLM_AUDIT_MODEL || undefined,
    repairModel: overrides.repairModel ?? (e.LLM_REPAIR_MODEL || undefined),
    judgeModel: overrides.judgeModel ?? e.LLM_JUDGE_MODEL ?? overrides.model ?? e.LLM_MODEL,
    judgeProvider: overrides.judgeProvider ?? e.LLM_JUDGE_PROVIDER ?? undefined,
    judgeApiKey: e.LLM_JUDGE_API_KEY,
    judgeBaseUrl: e.LLM_JUDGE_BASE_URL,
    judgeReasoningEffort: e.LLM_JUDGE_REASONING_EFFORT || undefined,
    codexModel: overrides.codexModel ?? e.LLM_CODEX_MODEL,
    codexBin: e.LLM_CODEX_BIN,
    delayMs: Number(overrides.delayMs ?? e.LLM_DELAY_MS ?? 0),
    timeoutMs: Number(e.LLM_TIMEOUT_MS ?? 120000),
    // Gemini/OpenAI "thinking" budget: low | medium | high. Unset = provider default.
    reasoningEffort: e.LLM_REASONING_EFFORT || undefined,
  };
}

// Tiny argv parser: --flag, --key value, --key=value, and positionals.
export function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { args._.push(a); continue; }
    const body = a.slice(2);
    const eq = body.indexOf('=');
    if (eq !== -1) { args[body.slice(0, eq)] = body.slice(eq + 1); continue; }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { args[body] = next; i++; }
    else args[body] = true;
  }
  return args;
}
