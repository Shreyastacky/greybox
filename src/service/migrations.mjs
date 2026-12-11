// Append one entry per schema revision. Existing databases skip applied entries.
export const migrations = Object.freeze([
  `
    CREATE TABLE credentials (digest TEXT PRIMARY KEY, tenant TEXT NOT NULL);
    CREATE TABLE jobs (
      id TEXT PRIMARY KEY, tenant TEXT NOT NULL, nonce TEXT NOT NULL, fingerprint TEXT NOT NULL,
      kind TEXT NOT NULL, parent TEXT REFERENCES jobs(id), payload TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'queued', created INTEGER NOT NULL, finished INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0, lease TEXT, expires INTEGER,
      output TEXT, error TEXT, usage TEXT, UNIQUE(tenant,nonce)
    );
    CREATE INDEX queue ON jobs(state,created);
    CREATE INDEX tenant_usage ON jobs(tenant,created);
    CREATE INDEX discussion ON jobs(tenant,parent,finished);
    CREATE TABLE feedback (job TEXT PRIMARY KEY REFERENCES jobs(id), decision TEXT NOT NULL, note TEXT NOT NULL);
  `,
  `
    CREATE TABLE model_calls (
      job TEXT NOT NULL REFERENCES jobs(id), seq INTEGER NOT NULL, stage TEXT NOT NULL,
      answered INTEGER NOT NULL DEFAULT 0, prompt INTEGER NOT NULL DEFAULT 0,
      completion INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(job,seq)
    );
  `,
  `
    ALTER TABLE jobs ADD COLUMN profile TEXT;
    CREATE INDEX queue_profile ON jobs(profile,state,created);
  `,
  `
    CREATE TABLE job_diagnostics (job TEXT PRIMARY KEY REFERENCES jobs(id), detail TEXT NOT NULL);
  `,
  `
    CREATE TABLE projects (
      id TEXT PRIMARY KEY, tenant TEXT NOT NULL, title TEXT NOT NULL,
      created INTEGER NOT NULL, updated INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX project_list ON projects(tenant,archived,updated);
    ALTER TABLE jobs ADD COLUMN project TEXT REFERENCES projects(id);
    CREATE INDEX project_jobs ON jobs(project,created);
    CREATE TABLE playtests (
      id TEXT PRIMARY KEY, job TEXT NOT NULL REFERENCES jobs(id), point INTEGER NOT NULL,
      note TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX playtest_job ON playtests(job,created);
    CREATE TABLE sessions (digest TEXT PRIMARY KEY, tenant TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE INDEX session_tenant ON sessions(tenant);
    CREATE TABLE login_codes (digest TEXT PRIMARY KEY, tenant TEXT NOT NULL, expires INTEGER NOT NULL);
  `,
  `
    CREATE INDEX project_reviews ON jobs(project,created) WHERE kind='review';
    CREATE INDEX tenant_pending ON jobs(tenant) WHERE state IN ('running','queued');
  `,
  `
    ALTER TABLE playtests ADD COLUMN cohort TEXT;
  `,
  `
    CREATE TABLE provider_pacing (account TEXT PRIMARY KEY, next_start INTEGER NOT NULL);
  `,
  `
    ALTER TABLE model_calls ADD COLUMN provider TEXT;
    ALTER TABLE model_calls ADD COLUMN model TEXT;
  `,
  `
    CREATE TABLE choice_trials (
      job TEXT NOT NULL REFERENCES jobs(id), trial TEXT NOT NULL, decision INTEGER NOT NULL,
      outcome TEXT NOT NULL CHECK(outcome IN ('intended','shortcut','other','unobserved')),
      PRIMARY KEY (job,trial)
    ) WITHOUT ROWID;
  `,
]);

export function migrate(db) {
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > migrations.length) throw new Error('Unsupported service database version.');
  for (let i = version; i < migrations.length; i++) {
    db.exec(migrations[i]);
    db.exec('PRAGMA user_version=' + (i + 1));
  }
}
