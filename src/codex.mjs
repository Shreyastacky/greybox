// Use your ChatGPT plan as a model, through the local Codex CLI (`codex exec`).
//
// For DEVELOPMENT ONLY: eval judging, ceiling tests, research. A personal ChatGPT
// plan is not an API; don't use it to serve other people.
//
// Each call runs in a fresh empty temp folder with a read-only sandbox, skips your
// ~/.codex/config.toml (so no MCP servers, skills or unsupported default model),
// and saves no session files.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const DEFAULT_CODEX_MODEL = 'gpt-5.6-sol';

export function makeCodexClient(cfg, usage) {
  const bin = cfg.codexBin || 'codex';
  const model = cfg.codexModel || DEFAULT_CODEX_MODEL;
  const effort = cfg.reasoningEffort || 'medium';
  const timeoutMs = Math.max(cfg.timeoutMs ?? 0, 300000);

  // `schema`: optional path to a JSON Schema file; Codex then guarantees the final
  // message matches it (no more broken JSON from long outputs).
  async function chat({ system, user, json = true, stage, schema }) {
    const prompt = [
      'You are being used as a plain text-in, text-out model inside an evaluation script.',
      'Do not run commands, read files, browse, or use any tools. Answer from the text below only.',
      json ? 'Your final message must be ONLY a single JSON object: no prose, no code fences.' : '',
      '',
      '=== SYSTEM INSTRUCTIONS ===',
      system,
      '',
      '=== INPUT ===',
      user,
    ].join('\n');

    for (let attempt = 0; attempt < 2; attempt++) {
      const dir = mkdtempSync(join(tmpdir(), 'greybox-codex-'));
      const out = join(dir, 'last-message.txt');
      try {
        const { code, output } = await run(bin, [
          'exec', '--ignore-user-config',
          '-m', model,
          '-c', `model_reasoning_effort="${effort}"`,
          '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--color', 'never',
          '-C', dir, '-o', out,
          ...(schema ? ['--output-schema', schema] : []),
          '-',
        ], prompt, timeoutMs);

        const tokens = Number(output.match(/tokens used\s+([\d,]+)/i)?.[1]?.replace(/,/g, ''));
        if (Number.isFinite(tokens)) usage.promptTokens += tokens;

        const text = existsSync(out) ? readFileSync(out, 'utf8').trim() : '';
        if (code === 0 && text) { usage.calls++; return text; }

        const err = output.split(/\r?\n/).filter((l) => /error|limit|quota|not supported|unauthor/i.test(l)).slice(-3).join(' | ');
        if (/usage limit|rate limit|quota/i.test(err) || attempt === 1) {
          throw new Error(`[${stage}] codex exited ${code}: ${err || output.slice(-300)}`);
        }
        process.stderr.write(`  [${stage}] codex failed (${code}), retrying once\n`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
    throw new Error(`[${stage}] codex gave up`);
  }

  return { usage, provider: 'codex', model, judgeModel: model, chat };
}

function run(bin, args, stdin, timeoutMs) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (err) {
      reject(new Error(`could not start codex (${err.message}). Is the Codex CLI installed and on PATH?`));
      return;
    }
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    const timer = setTimeout(() => { child.kill(); reject(new Error(`codex timed out after ${Math.round(timeoutMs / 1000)}s`)); }, timeoutMs);
    child.on('error', (err) => { clearTimeout(timer); reject(new Error(`could not start codex (${err.message}). Is the Codex CLI installed and on PATH?`)); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, output }); });
    child.stdin.end(stdin);
  });
}
