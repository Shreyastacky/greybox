import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/service/database.mjs';

test('standalone API keeps serving and a separate worker completes its queued review', { timeout:20000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(),'greybox-split-'));
  const file = join(dir,'service.sqlite');
  const db = openDatabase(file);
  const headers = { authorization:'Bearer ' + db.issue('split-test'), 'content-type':'application/json', 'idempotency-key':'review' };
  db.close();
  const children = [];
  function start(mode) {
    const cli = fileURLToPath(new URL('../src/cli/backend.mjs',import.meta.url));
    const child = spawn(process.execPath,[cli,mode,'--db',file,'--provider','mock','--port','0','--workers','1','--quiet'], {
      stdio:['ignore','pipe','inherit'], windowsHide:true,
      env:{ ...process.env, GREYBOX_HOST:'127.0.0.1', GREYBOX_ALLOWED_HOSTS:'' },
    });
    children.push(child);
    return child;
  }
  try {
    const api = start('api');
    const [announcement] = await Promise.race([
      once(api.stdout,'data'),
      once(api,'exit').then(() => { throw new Error('API exited before startup'); }),
      sleep(5000, null, { ref:false }).then(() => { throw new Error('API startup timed out'); }),
    ]);
    const base = String(announcement).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    assert.ok(base,'API should announce its loopback address');
    const response = await fetch(base + '/v1/reviews',{ method:'POST', headers,
      body:JSON.stringify({ pitch:'Two pilots share a map. One reads the route and the other steers.' }), signal:AbortSignal.timeout(3000) });
    assert.equal(response.status,202);
    const job = await response.json();
    assert.equal(job.state,'queued');
    start('worker');
    let state = job.state;
    const until = Date.now() + 8000;
    while (['queued','running'].includes(state) && Date.now() < until) {
      await sleep(60);
      const poll = await fetch(base + '/v1/jobs/' + job.id,{ headers, signal:AbortSignal.timeout(3000) });
      assert.equal(poll.status,200);
      state = (await poll.json()).state;
    }
    assert.equal(state,'succeeded');
  } finally {
    await Promise.all(children.map(async child => {
      if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
      const done = once(child,'exit');
      child.kill();
      await done;
    }));
    await rm(dir,{ recursive:true, force:true });
  }
});
