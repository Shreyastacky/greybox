// Model clients.
// - OpenAI-compatible HTTP: Gemini (AI Studio), Groq, OpenRouter all speak it.
// - codex: your ChatGPT plan through the local Codex CLI. Dev-time only (judge,
//   ceiling tests). Never use it to serve other people: that's what the API is for.
// - mock: fake outputs for testing the harness.
import { mockChat } from './mock.mjs';
import { makeCodexClient } from './codex.mjs';
import { setTimeout as wait } from 'node:timers/promises';

const PRESETS = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};

// The generator client, plus a separate judge client when LLM_JUDGE_PROVIDER differs.
export function makeClient(cfg) {
  const client = makeBaseClient(cfg);
  client.auditModel = cfg.provider === 'mock' ? 'mock' : cfg.auditModel || client.model;
  client.repairModel = cfg.provider === 'mock' ? 'mock' : cfg.repairModel || client.model;
  if (cfg.judgeProvider && cfg.judgeProvider !== cfg.provider) {
    const judgeClient = makeBaseClient({ ...cfg, provider: cfg.judgeProvider, model: cfg.judgeModel,
      apiKey: cfg.judgeApiKey, baseUrl: cfg.judgeBaseUrl, reasoningEffort: cfg.judgeReasoningEffort });
    client.judgeClient = judgeClient;
    client.judgeModel = `${judgeClient.provider}:${judgeClient.model}`;
  }
  return client;
}

function makeBaseClient(cfg) {
  const usage = { calls: 0, promptTokens: 0, completionTokens: 0 };

  if (cfg.provider === 'mock') {
    return {
      usage, provider: 'mock', model: 'mock', judgeModel: 'mock',
      async chat(req) { req.onAttempt?.(req.stage); usage.calls++; return mockChat(req); },
    };
  }

  if (cfg.provider === 'codex') return makeCodexClient(cfg, usage);

  const baseUrl = (cfg.baseUrl ?? PRESETS[cfg.provider])?.replace(/\/$/, '');
  if (!baseUrl) throw new Error(`Unknown provider "${cfg.provider}". Use gemini, groq, openrouter, custom (with LLM_BASE_URL) or mock.`);
  if (!cfg.apiKey) throw new Error('LLM_API_KEY is not set. Copy .env.example to .env and add a key, or run with --provider mock.');
  if (!cfg.model) throw new Error('LLM_MODEL is not set. Add it to .env.');

  let nextCallAt = 0;
  let jsonModeSupported = true;
  async function chat({ system, user, json = true, temperature = 0.7, model, stage,
    signal = cfg.signal, onAttempt = cfg.onAttempt, maxOutputTokens = cfg.maxOutputTokens, responseSchema, maxAttempts = 6 }) {
    let schema = responseSchema;
    let transientFailures = 0;
    const sleep = ms => wait(ms, undefined, { signal });
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      signal?.throwIfAborted();
      const spacing = Math.ceil(cfg.delayMs || 0);
      if (spacing > 0) {
        let delay;
        if (cfg.reserveProviderSlot) {
          delay = cfg.reserveProviderSlot(spacing);
        } else {
          const now = Date.now();
          const scheduled = Math.max(now,nextCallAt);
          nextCallAt = scheduled + spacing;
          delay = scheduled - now;
        }
        if (delay > 0) await sleep(delay);
      }
      const body = {
        model: model ?? cfg.model,
        temperature,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      };
      if (json && jsonModeSupported) body.response_format = schema
        ? { type:'json_schema', json_schema:{name:stage,strict:true,schema} } : { type:'json_object' };

      if (cfg.reasoningEffort) body.reasoning_effort = cfg.reasoningEffort;
      if (maxOutputTokens) body.max_tokens = maxOutputTokens;

      let res;
      signal?.throwIfAborted();
      const attemptId = onAttempt?.(stage, body.model);
      try {
        const timeout = AbortSignal.timeout(cfg.timeoutMs);
        res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
          body: JSON.stringify(body),
        });
      } catch (err) {
        signal?.throwIfAborted();
        const timedOut = err.name === 'TimeoutError';
        if (++transientFailures >= 3 || attempt === maxAttempts - 1) {
          throw new Error(`[${stage}] ${timedOut ? `no response within ${Math.round(cfg.timeoutMs / 1000)}s` : `network error: ${err.message}`}`);
        }
        process.stderr.write(`  [${stage}] ${timedOut ? 'timed out' : 'network error'}, retrying\n`);
        await sleep(2000 * 2 ** attempt);
        continue;
      }

      if (res.ok) {
        const data = await res.json();
        cfg.onUsage?.(attemptId, data.usage ?? {});
        usage.calls++;
        usage.promptTokens += data.usage?.prompt_tokens ?? 0;
        usage.completionTokens += data.usage?.completion_tokens ?? 0;
        const content = data.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          throw new Error(`[${stage}] empty response from model (finish_reason: ${data.choices?.[0]?.finish_reason ?? 'unknown'})`);
        }
        return content;
      }

      const text = await res.text();
      if (res.status === 400 && body.response_format && /response_format|json/i.test(text)) {
        if (schema) { schema = undefined; continue; }
        jsonModeSupported = false; // provider/model rejects JSON mode; fall back to prompt-only JSON
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get('retry-after'));
        const backoff = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 3000 * 2 ** attempt;
        if (++transientFailures < 3 && attempt < maxAttempts - 1) {
          process.stderr.write(`  [${stage}] ${res.status}, retrying in ${Math.round(backoff / 1000)}s\n`);
          await sleep(backoff);
          continue;
        }
      }
      throw new Error(`[${stage}] ${res.status} ${res.statusText}: ${text.slice(0, 500)}`);
    }
    throw new Error(`[${stage}] gave up after retries`);
  }

  return { usage, provider: cfg.provider, model: cfg.model, judgeModel: cfg.judgeModel ?? cfg.model, chat };
}

// Ask for JSON; if the model returns something unparseable (it happens, especially
// with small models), ask once more at a lower temperature before failing.
export class ModelContractError extends Error {}

export async function chatJson(client, req, accepts = () => true) {
  let request = req;
  for (let attempt = 0; ; attempt++) {
    const raw = await client.chat(request);
    try {
      const value = parseJson(raw, req.stage);
      if (!accepts(value)) throw new Error(`[${req.stage}] model response did not match the expected fields`);
      return value;
    } catch (error) {
      if (attempt) throw new ModelContractError(`[${req.stage}] invalid structured response`, {cause:error});
      process.stderr.write(`  [${req.stage}] invalid model output, retrying once\n`);
      request = { ...req, temperature: Math.min(req.temperature ?? 0.7, 0.3),
        system: req.system + '\nReturn valid JSON with the exact fields and types requested above.' };
    }
  }
}

// Models wrap JSON in prose or code fences more often than you'd hope.
export function parseJson(text, stage = 'model') {
  if (text && typeof text === 'object') return text;
  const cleaned = String(text).replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(cleaned); } catch { /* fall through */ }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { /* fall through */ }
  }
  throw new Error(`[${stage}] could not parse JSON from model output: ${cleaned.slice(0, 200)}`);
}
