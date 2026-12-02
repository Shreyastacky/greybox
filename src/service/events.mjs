// Server-sent events for one job: `progress` whenever the state or pipeline stage
// changes, then `done` with the full job. It polls the database, so it works when
// the worker runs in a different process. EventSource reconnects on its own after
// the stream's time limit.
export function streamJob(req, res, db, tenant, id, { intervalMs = 400, heartbeatMs = 15000, lifetimeMs = 600000 } = {}) {
  db.progress(tenant, id); // 404 before any headers are written
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store',
    connection: 'keep-alive', 'x-accel-buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  let last = '';
  let closed = false;
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const stop = () => {
    if (closed) return;
    closed = true;
    clearInterval(poll); clearInterval(beat); clearTimeout(limit);
    res.end();
  };
  const tick = () => {
    if (closed) return;
    try {
      const p = db.progress(tenant, id);
      if (p.done) { send('done', db.get(tenant, id)); return stop(); }
      const snapshot = JSON.stringify(p);
      if (snapshot !== last) { last = snapshot; send('progress', p); }
    } catch { stop(); }
  };
  const poll = setInterval(tick, intervalMs);
  const beat = setInterval(() => res.write(': keep-alive\n\n'), heartbeatMs);
  const limit = setTimeout(stop, lifetimeMs);
  req.on('close', stop);
  tick();
}
