// The evaluation generator and the customer-facing worker use the same limits.
export const inferenceLimits = Object.freeze({ deadlineMs:240000, maxAttempts:12, maxOutputTokens:4096 });

export async function withInferenceBudget(client, run, limits = inferenceLimits) {
  const signal = AbortSignal.timeout(limits.deadlineMs);
  let attempts = 0;
  function reserve() {
    signal.throwIfAborted();
    if (attempts >= limits.maxAttempts) throw new Error('Per-review provider request budget exhausted.');
    attempts++;
  }
  const scoped = { ...client, chat: req => {
    signal.throwIfAborted();
    return client.chat({ ...req, signal, onAttempt:reserve, maxOutputTokens:limits.maxOutputTokens });
  }};
  return run(scoped);
}
