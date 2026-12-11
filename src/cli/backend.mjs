#!/usr/bin/env node
// Greybox service entry point.
//
//   studio            API + workers + web app, prints a one-click sign-in link (local use)
//   serve             API + workers + web app (deployments; sign in with a studio key)
//   api | worker      run admission and inference as separate processes on one database
//   key TENANT        issue a studio key          revoke TENANT   disable a tenant
//   login TENANT      print a one-time browser sign-in link (10 minutes)
//   stats | diagnose JOB
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { getConfig, parseArgs, ROOT } from '../env.mjs';
import { openDatabase } from '../service/database.mjs';
import { createService } from '../service/api.mjs';
import { processNext, workerProfile } from '../service/worker.mjs';
import { makeClient } from '../llm.mjs';

function number(value, fallback, min, max, name) {
  const n = Number(value ?? fallback);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`Invalid ${name}: use a whole number from ${min} to ${max}.`);
  return n;
}

const args = parseArgs(process.argv.slice(2));
const [command = 'serve', subject] = args._;
const env = process.env;
let server;
let db;

try {
  const cfg = getConfig({ provider: args.provider });
  cfg.queueProfile = workerProfile(cfg);
  const file = resolve(args.db || env.GREYBOX_DB || join(ROOT, '.greybox', 'service.sqlite'));
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  db = openDatabase(file, {
    dailyLimit: number(env.GREYBOX_DAILY_LIMIT, 30, 1, 100000, 'GREYBOX_DAILY_LIMIT'),
    pendingLimit: number(env.GREYBOX_PENDING_LIMIT, 4, 1, 1000, 'GREYBOX_PENDING_LIMIT'),
  });
  const host = env.GREYBOX_HOST || '127.0.0.1';
  const port = number(args.port ?? env.GREYBOX_PORT, 4174, 0, 65535, 'port');
  const studioTenant = env.GREYBOX_STUDIO_TENANT || 'local';
  const origin = p => `http://${host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host}:${p}`;

  if (command === 'key' || command === 'revoke' || command === 'login') {
    if (!subject) throw new Error(`Specify a tenant identifier after ${command}.`);
    if (command === 'key') console.log(db.issue(subject));
    else if (command === 'revoke') console.log('Revoked credentials:', db.revoke(subject));
    else console.log(`${origin(port)}/auth/local?code=${db.issueLoginCode(subject)}`);
  } else if (command === 'stats') {
    console.log(JSON.stringify(db.stats(), null, 2));
  } else if (command === 'diagnose') {
    if (!subject) throw new Error('Specify the job ID after diagnose.');
    console.log(JSON.stringify(db.diagnose(subject), null, 2));
  } else if (['studio', 'serve', 'api', 'worker'].includes(command)) {
    if (cfg.provider === 'codex') throw new Error('Codex is a development-only judge. Configure an API provider, or use --provider mock.');
    if (cfg.provider === 'mock' && args.provider !== 'mock') {
      throw new Error('No model provider configured. Add an API key to .env, or run with --provider mock for a demo.');
    }
    const client = makeClient({ ...cfg, judgeProvider: undefined }); // validates the configuration up front
    const identity = { provider: client.provider, model: client.model };
    db.bindLegacyQueue(cfg.queueProfile);

    let stopping = false;
    const stop = () => {
      if (stopping) { console.log('Forced exit.'); process.exit(130); }
      stopping = true;
      console.log('Stopping: finishing in-flight reviews (Ctrl+C again to force)…');
      server?.close();
      server?.closeAllConnections?.();
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);

    if (command !== 'worker') {
      const allowedHosts = env.GREYBOX_ALLOWED_HOSTS ? env.GREYBOX_ALLOWED_HOSTS.split(',').map(s => s.trim()).filter(Boolean) : null;
      const quiet = args.quiet || env.GREYBOX_ACCESS_LOG === 'off';
      server = createService(db, cfg.queueProfile, {
        webRoot: join(ROOT, 'web'), identity, allowedHosts,
        secureCookies: env.GREYBOX_SECURE_COOKIES === '1',
        log: quiet ? null : entry => console.log(JSON.stringify(entry)),
      });
      await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, host, ok); });
      const url = origin(server.address().port);
      console.log(`Greybox ${command} on ${url}  ·  ${identity.provider} / ${identity.model}`);
      if (command === 'studio') {
        const link = `${url}/auth/local?code=${db.issueLoginCode(studioTenant)}`;
        console.log(`\n  Open Greybox: ${link}\n  (one-time link, valid 10 minutes; run "node src/cli/backend.mjs login ${studioTenant}" for another)\n`);
        if (args.open) {
          const opener = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', link]]
            : process.platform === 'darwin' ? ['open', [link]] : ['xdg-open', [link]];
          spawn(opener[0], opener[1], { stdio: 'ignore', detached: true }).unref();
        }
      }
    }

    // Inference workers. Each claims one job at a time; leases make a crashed
    // worker's job recoverable by another.
    const workers = command === 'api' ? 0 : number(args.workers ?? env.GREYBOX_WORKERS, 2, 1, 32, 'GREYBOX_WORKERS');
    const loop = async () => {
      while (!stopping) {
        let worked = false;
        try { worked = await processNext(db, cfg); }
        catch (err) { console.error('Worker error:', err.code ?? err.name); }
        if (!worked) await wait(350);
      }
    };
    const running = Array.from({ length:workers }, loop);
    if (server) running.push(new Promise(resolve => server.once('close', resolve)));
    await Promise.all(running);
  } else {
    throw new Error('Commands: studio, serve, api, worker, key TENANT, revoke TENANT, login TENANT, stats, diagnose JOB');
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  server?.close();
  db?.close();
}
