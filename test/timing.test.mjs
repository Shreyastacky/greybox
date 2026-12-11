import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeTiming } from '../src/timing.mjs';

test('timing replay reports individual rescues and losses behind the net improvement', () => {
  const example = JSON.parse(readFileSync(new URL('../examples/rhythm-timing.json', import.meta.url)));
  const result = analyzeTiming(example);
  assert.deepEqual(result.current, { earlyMs:30, lateMs:30, calibrationMs:0, hit:2, early:1, late:7 });
  assert.deepEqual(result.candidate, { earlyMs:30, lateMs:50, calibrationMs:30, hit:7, early:2, late:1, rescued:6, lost:1 });
  assert.deepEqual(result.fitted, { calibrationMs:45, hit:7 });
});

test('the calibration search matches exhaustive signed, inclusive replay and keeps the closest optimal setting', () => {
  for (const offsetsMs of [[-5000,5000],[-500,500],[-3,0,4,4,9],[11],[-502,-200,-130,100,499,502]]) {
    for (const calibrationMs of [-500,-17,0,47,500]) {
      const current = { calibrationMs, earlyMs:3, lateMs:4 };
      const result = analyzeTiming({ current, offsetsMs });
      const scores = Array.from({ length:1001 }, (_,i) => i-500).map(shift => ({
        calibrationMs:shift, hit:offsetsMs.filter(n => n-shift >= -3 && n-shift <= 4).length,
      })).sort((a,b) => b.hit-a.hit || Math.abs(a.calibrationMs-calibrationMs) - Math.abs(b.calibrationMs-calibrationMs));
      assert.deepEqual(result.fitted, scores[0]);
    }
  }
  assert.throws(() => analyzeTiming({ offsetsMs:[], current:{} }), /recorded offsets/);
  assert.throws(() => analyzeTiming({ offsetsMs:[0], current:{ earlyMs:10, lateMs:-2 } }), /Late allowance/);
});
