#!/usr/bin/env node
// Roast one pitch from the command line.
//   npm run roast -- "A roguelike where you're a lighthouse keeper..." --team solo --timeline "6 months" --intensity brutal
//   add --mode baseline|draft|full, --json for raw output, --provider mock for a dry run
import { getConfig, parseArgs } from '../env.mjs';
import { makeClient } from '../llm.mjs';
import { runRoast } from '../pipeline.mjs';
import { renderCritique, renderLint } from '../render.mjs';

const args = parseArgs(process.argv.slice(2));
const pitch = args._.join(' ').trim();
if (!pitch) {
  console.error('Usage: npm run roast -- "your pitch" [--platform PC] [--team solo] [--timeline "3 months"] [--intensity gentle|honest|brutal] [--mode full]');
  process.exit(1);
}

let client;
try {
  client = makeClient(getConfig({ provider: args.provider, model: args.model, delayMs: args.delay ?? 0 }));
} catch (err) { console.error(err.message); process.exit(1); }

const context = {
  platform: args.platform,
  team: args.team,
  timeline: args.timeline,
  references: args.references ? String(args.references).split(',') : undefined,
};

try {
  const r = await runRoast(client, { pitch, context, intensity: args.intensity ?? 'honest', mode: args.mode ?? 'full' });
  if (args.json) { console.log(JSON.stringify(r, null, 2)); process.exit(0); }

  console.log(renderCritique(r.output));
  console.log('');
  if (r.reviews?.length) {
    const cuts = r.reviews.flat().filter((v) => v.action !== 'keep');
    if (cuts.length) {
      console.log('Critic pass:');
      for (const v of cuts) console.log(`  - draft point ${v.point}: ${v.action} [${(v.violations ?? []).join(', ')}] ${v.note ?? ''}`);
    } else console.log('Critic pass: kept every draft point.');
  }
  console.log(renderLint(r.lint));
  console.error(`\n(${client.usage.calls} model calls)`);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
