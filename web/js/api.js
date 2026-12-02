// The web app's only door to the service. Session cookie auth is automatic
// (same origin); writes carry the CSRF header; submissions carry an idempotency
// key that is reused if a network failure forces a retry.
import { uuid } from './dom.js';

export class ApiError extends Error {
  constructor(status, message, requestId) {
    super(message);
    this.status = status;
    this.requestId = requestId;
  }
}

export async function api(path, { method = 'GET', body, idempotent = false } = {}) {
  const headers = { 'x-greybox-csrf': '1' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (idempotent) headers['idempotency-key'] = uuid();
  const init = { method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body) };
  let response;
  for (let attempt = 0; ; attempt++) {
    try { response = await fetch('/v1' + path, init); break; }
    catch (err) {
      // Only an idempotent write (or a read) is safe to resend.
      if (attempt || (method !== 'GET' && !idempotent)) throw new ApiError(0, 'Greybox could not be reached. Check that the server is running.');
      await new Promise(r => setTimeout(r, 800));
    }
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error ?? `Request failed (${response.status}).`, data.requestId);
  return data;
}

/** Follow a job live. Returns a function that stops listening. */
export function watchJob(id, { onProgress, onDone }) {
  let stopped = false;
  let poll;
  const source = new EventSource(`/v1/jobs/${id}/events`);
  source.addEventListener('progress', e => onProgress?.(JSON.parse(e.data)));
  source.addEventListener('done', e => { stop(); onDone(JSON.parse(e.data)); });
  source.onerror = () => {
    if (source.readyState !== EventSource.CLOSED || stopped) return;
    // Streams can be blocked by proxies; fall back to polling.
    poll = setInterval(async () => {
      try {
        const job = await api('/jobs/' + id);
        if (!['queued', 'running'].includes(job.state)) { stop(); onDone(job); } else onProgress?.(job);
      } catch { /* keep polling */ }
    }, 2000);
  };
  function stop() { stopped = true; source.close(); clearInterval(poll); }
  return stop;
}
