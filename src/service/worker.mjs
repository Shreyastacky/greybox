import { makeClient, ModelContractError } from '../llm.mjs';
import { runRoast } from '../pipeline.mjs';
import { answerQuestion } from '../discussion.mjs';
import { NeedsInputError, QualityError, qualityVersion } from '../quality.mjs';
import { inferenceLimits } from '../inference.mjs';
import { createHash } from 'node:crypto';

export function workerProfile(cfg) {
  const model = cfg.provider === 'mock' ? 'mock' : cfg.model;
  const profile = [cfg.provider,model,cfg.auditModel || model,qualityVersion];
  if (cfg.provider !== 'mock' && cfg.repairModel && cfg.repairModel !== model) profile.push(cfg.repairModel);
  if (cfg.provider !== 'mock' && cfg.reasoningEffort) profile.push({ reasoningEffort:cfg.reasoningEffort });
  return JSON.stringify(profile);
}

export async function processNext(db, cfg, { leaseMs = 60000, deadlineMs = inferenceLimits.deadlineMs, maxAttempts = inferenceLimits.maxAttempts } = {}) {
  const job = db.claim(leaseMs,cfg.queueProfile);
  if (!job) return false;
  const start = Date.now();
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort('deadline'), deadlineMs);
  const heartbeat = setInterval(() => {
    try { if (!db.renew(job, leaseMs)) controller.abort('lease_lost'); }
    catch { controller.abort('lease_lost'); }
  }, Math.max(10, Math.floor(leaseMs / 3)));
  let client, output = null, error = null, diagnostic = null, attempts = 0, activeStage = null;
  try {
    const account = createHash('sha256').update(JSON.stringify([cfg.baseUrl || cfg.provider,cfg.apiKey])).digest('hex');
    client = makeClient({ ...cfg, judgeProvider: undefined, signal: controller.signal, maxOutputTokens: inferenceLimits.maxOutputTokens,
      reserveProviderSlot: spacing => db.reserveProviderSlot(account,spacing),
      onAttempt(stage, model) {
        activeStage = stage;
        const reservation = db.reserveCall(job,stage,maxAttempts,cfg.provider,model);
        if (reservation.error) { controller.abort(reservation.error); controller.signal.throwIfAborted(); }
        attempts++;
        return reservation.seq;
      },
      onUsage: (seq, usage) => db.recordUsage(job, seq, usage) });
    const identity = { provider: client.provider, model: client.model };
    if (job.kind === 'review') {
      const result = await runRoast(client, job.input);
      const d = result.design ?? {};
      // The designer-facing reading of their brief: powers the Idea Card.
      const design = { fantasy: d.fantasy ?? null, verbs: d.verbs ?? [], core_loop: d.core_loop ?? [],
        session_shape: d.session_shape ?? null, unknowns: d.unknowns ?? [] };
      output = { ...identity, output: result.output, design, ...(result.worksheet ? { worksheet: result.worksheet } : {}),
        ...(result.cues ? {cues:result.cues} : {}),
        ...(result.strategy ? { strategy: result.strategy } : {}), ...(result.timing ? { timing: result.timing } : {}),
        ...(result.matchmaking ? { matchmaking:result.matchmaking } : {}), quality: { version: result.quality.version,
        evidenceVersion: result.quality.evidenceVersion, auditModel:result.quality.auditModel,
        requirements:result.quality.requirements, passes: result.quality.checks.length, path: result.quality.path } };
    } else {
      output = { ...identity, answer: await answerQuestion(client, job.input), quality: { version: qualityVersion } };
    }
  } catch (err) {
    if (err instanceof NeedsInputError) output = { questions: err.questions };
    else if (err instanceof QualityError) {
      error = 'quality_withheld';
      diagnostic = { issues:err.issues, passes:err.checks };
    } else if (err instanceof ModelContractError) {
      error = 'model_contract';
      diagnostic = { stage:err.message.match(/^\[(\w+)\]/)?.[1] };
    }
    else if (controller.signal.aborted) {
      error = controller.signal.reason;
      diagnostic = { stage:activeStage };
    } else {
      error = 'provider_failed';
      // Never persist an upstream message. It can echo headers or the submitted brief.
      const message = String(err?.message ?? '');
      const http = /^\[\w+\] ([45]\d{2})\b/.exec(message);
      const cause = http ? 'http' : /^\[\w+\] no response within/.test(message) ? 'timeout'
        : /^\[\w+\] network error/.test(message) ? 'network'
        : /^\[\w+\] empty response/.test(message) ? 'empty' : 'unknown';
      diagnostic = { stage:activeStage,cause,...(http ? {status:Number(http[1])} : {}) };
    }
  } finally {
    clearInterval(heartbeat);
    clearTimeout(deadline);
  }
  db.finish(job, output, error, { ...client?.usage, providerAttempts: attempts, durationMs: Date.now()-start }, diagnostic);
  return true;
}
