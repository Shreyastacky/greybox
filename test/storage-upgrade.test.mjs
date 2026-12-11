import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/service/database.mjs';
import { migrations } from '../src/service/migrations.mjs';

const brief = { title: 'Signal', pitch: 'Guide two lost pilots home through fog.', context: {}, intensity: 'honest' };
const fingerprint = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

test('separate workers share provider reservations across connections and restart', async t => {
  const dir = await mkdtemp(join(tmpdir(),'greybox-pacing-'));
  const file = join(dir,'service.sqlite');
  let clock = 10000;
  const options = { now:() => clock };
  const a = openDatabase(file,options);
  const b = openDatabase(file,options);
  t.after(async () => { a.close(); await rm(dir,{ recursive:true, force:true }); });
  try {
    assert.equal(a.reserveProviderSlot('one-account',4000),0);
    assert.equal(b.reserveProviderSlot('one-account',4000),4000);
    assert.equal(b.reserveProviderSlot('other-account',4000),0);
  } finally { b.close(); }
  clock += 1000;
  const restarted = openDatabase(file,options);
  try {
    assert.equal(restarted.reserveProviderSlot('one-account',4000),7000);
    clock += 20000;
    assert.equal(a.reserveProviderSlot('one-account',4000),0);
  } finally { restarted.close(); }
});

async function historicalDatabase(t, version, seed) {
  const dir = await mkdtemp(join(tmpdir(), 'greybox-upgrade-'));
  const file = join(dir, 'service.sqlite');
  const raw = new DatabaseSync(file);
  try {
    for (const sql of migrations.slice(0, version)) raw.exec(sql);
    raw.exec('PRAGMA user_version=' + version);
    seed(raw);
  } finally {
    raw.close();
  }
  const db = openDatabase(file);
  t.after(async () => { db.close(); await rm(dir, { recursive: true, force: true }); });
  return db;
}

test('upgrading v6 retains plain observations on an accepted project review', async t => {
  const db = await historicalDatabase(t, 6, raw => {
    raw.exec("INSERT INTO projects VALUES ('p','studio','Signal',0,5,0)");
    const result = { provider: 'fixture', output: { verdict: 'Follow the pilot.', points: [{ title: 'Compass', impact: 'high' }] } };
    raw.prepare(`INSERT INTO jobs(id,tenant,nonce,fingerprint,kind,payload,state,created,finished,output,project)
      VALUES ('one','studio','retry','original','review',?,'succeeded',0,5,?,'p')`)
      .run(JSON.stringify(brief), JSON.stringify(result));
    raw.exec("INSERT INTO playtests VALUES ('note','one',0,'Pilots checked the compass.',5)");
  });
  const [revision] = db.getProject('studio','p').revisions;
  assert.equal(revision.playtests[0].note, 'Pilots checked the compass.');
  assert.equal(revision.playtests[0].cohort, undefined);
  assert.equal(db.addPlaytest('studio','one',0,'Second observation').note, 'Second observation');
});

test('upgrading a v4 queue preserves retries, ownership and worker profile', async t => {
  const db = await historicalDatabase(t, 4, raw => {
    raw.prepare(`INSERT INTO jobs(id,tenant,nonce,kind,fingerprint,payload,created,profile)
      VALUES ('original','studio','retry','review',?,?,0,'live')`)
      .run(fingerprint(['review', null, brief]), JSON.stringify(brief));
  });
  assert.equal(db.submit('studio', 'retry', 'review', null, brief, 'new-profile').id, 'original');
  assert.throws(() => db.submit('studio', 'retry', 'review', null, { ...brief, title: 'Changed' }), { status: 409 });
  assert.throws(() => db.createProject('studio', 'retry', brief), { status: 409 });
  assert.throws(() => db.get('other', 'original'), { status: 404 });
  assert.equal(db.claim(1000, 'new-profile'), null);
  assert.equal(db.claim(1000, 'live').id, 'original');
});

test('v5 creation, parentless revision and linked review retain distinct retry identities', async t => {
  const db = await historicalDatabase(t, 5, raw => {
    raw.exec("INSERT INTO projects VALUES ('p','studio','Renamed',0,5,1)");
    const insert = raw.prepare(`INSERT INTO jobs(id,tenant,nonce,kind,fingerprint,payload,created,project,state,parent)
      VALUES (?,'studio',?,'review',?,?,0,'p',?,?)`);
    for (const [id, parent, explicitProject, state] of [
      ['one', null, 'p', 'failed'], ['two', null, 'p', 'needs_input'], ['three', 'two', null, 'queued'],
    ]) {
      insert.run(id, id, fingerprint(['review', parent, brief, explicitProject]), JSON.stringify(brief), state, parent);
    }
  });
  assert.equal(db.createProject('studio', 'one', brief).job.id, 'one');
  const replay = db.reviseProject('studio', 'two', 'p', brief);
  assert.equal(replay.job.id, 'two');
  assert.equal(replay.project.title, 'Renamed');
  assert.equal(replay.project.archived, true);
  assert.equal(replay.project.revisions, 3);
  assert.equal(db.submit('studio', 'three', 'review', 'two', brief).id, 'three');
  assert.throws(() => db.createProject('studio', 'two', brief), { status: 409 });
  assert.throws(() => db.reviseProject('studio', 'one', 'p', brief), { status: 409 });
  assert.throws(() => db.reviseProject('studio', 'three', 'p', brief), { status: 409 });
});
