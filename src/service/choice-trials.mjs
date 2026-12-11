import { RequestError } from '../request-error.mjs';
import { assessChoices } from '../choice-evidence.mjs';

const outcomes = ['intended','shortcut','other','unobserved'];

// A trial identifies one opportunity to choose in this build. Repeated turns
// from the same tester are separate opportunities, not independent players.
export function createChoiceTrials(db) {
  const totals = db.prepare('SELECT decision,outcome,count(*) n FROM choice_trials WHERE job=? GROUP BY decision,outcome');
  function decisions(job, hypotheses) {
    const measured = hypotheses.map(h => ({ ...h, opportunities:{ intended:0,shortcut:0,other:0,unobserved:0,total:0 } }));
    for (const {decision,outcome,n} of totals.all(job)) {
      const counts = measured[decision].opportunities;
      counts[outcome] = n;
      counts.total += n;
    }
    return measured.map(d => ({ ...d,assessment:assessChoices(d.opportunities) }));
  }

  return {
    decisions,
    // Called inside the database's write transaction after checking ownership.
    record(row, trial, {decision,outcome}) {
      const hypotheses = JSON.parse(row.output).decisions ?? [];
      if (!Number.isInteger(decision) || !hypotheses[decision]) throw new RequestError(400,'Choose a saved player decision from this review.');
      if (!outcomes.includes(outcome)) throw new RequestError(400,'Choose intended, shortcut, other or unobserved.');
      const old = db.prepare('SELECT decision,outcome FROM choice_trials WHERE job=? AND trial=?').get(row.id,trial);
      if (old?.decision === decision && old.outcome === outcome) return false;
      if (!old && db.prepare('SELECT count(*) n FROM choice_trials WHERE job=?').get(row.id).n >= 1000) {
        throw new RequestError(409,'This review already has 1000 recorded opportunities.');
      }
      db.prepare(`INSERT INTO choice_trials(job,trial,decision,outcome) VALUES (?,?,?,?)
        ON CONFLICT(job,trial) DO UPDATE SET decision=excluded.decision,outcome=excluded.outcome`).run(row.id,trial,decision,outcome);
      return true;
    },
    projectObservations(project) {
      const rows = db.prepare(`SELECT j.id,j.output FROM jobs j WHERE j.project=? AND j.kind='review'
        AND EXISTS (SELECT 1 FROM choice_trials WHERE job=j.id) ORDER BY j.created DESC,j.rowid DESC LIMIT 4`).all(project);
      return rows.reverse().flatMap(row => decisions(row.id,JSON.parse(row.output).decisions)
        .filter(d => d.opportunities.total).map(({anchor,intended,shortcut,opportunities}) => ({
          reviewId:row.id,anchor,intended,shortcut,recordedOpportunities:opportunities,
        })));
    },
  };
}
