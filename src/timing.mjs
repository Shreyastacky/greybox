import { RequestError } from './request-error.mjs';

// A tap offset is recorded input time minus target time. Positive offsets are
// late. A positive calibration subtracts a constant delay from every sample.
const maxShift = 500;
function integer(value, min, max, name) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RequestError(400, `${name} must be an integer from ${min} to ${max} ms.`);
  }
  return value;
}

function fields(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !allowed.includes(k))) {
    throw new RequestError(400, 'Invalid fields in ' + label + '.');
  }
}

function timingWindow(raw) {
  fields(raw, ['earlyMs','lateMs','calibrationMs'], 'timing window');
  return { earlyMs:integer(raw.earlyMs,0,1000,'Early allowance'), lateMs:integer(raw.lateMs,0,1000,'Late allowance'),
    calibrationMs:integer(raw.calibrationMs === undefined ? 0 : raw.calibrationMs,-maxShift,maxShift,'Calibration') };
}

export function timingInputs(raw) {
  fields(raw, ['current','candidate','offsetsMs'], 'timing analysis');
  if (!Array.isArray(raw.offsetsMs) || !raw.offsetsMs.length || raw.offsetsMs.length > 2000) {
    throw new RequestError(400, 'Supply between 1 and 2000 recorded offsets, one per intended input.');
  }
  return { current:timingWindow(raw.current),
    ...(raw.candidate === undefined ? {} : { candidate:timingWindow(raw.candidate) }),
    offsetsMs:raw.offsetsMs.map(n => integer(n,-5000,5000,'Recorded offset')) };
}

function verdict(offset, window) {
  const corrected = offset - window.calibrationMs;
  if (corrected < -window.earlyMs) return 'early';
  if (corrected > window.lateMs) return 'late';
  return 'hit';
}

export function analyzeTiming(raw) {
  const { current, candidate, offsetsMs } = timingInputs(raw);
  const baseline = { ...current, hit:0, early:0, late:0 };
  const variant = candidate && { ...candidate, hit:0, early:0, late:0, rescued:0, lost:0 };
  // Each recorded tap votes for a closed interval of integer calibrations.
  // A difference array counts all viable shifts in O(samples + shift range).
  const changes = new Int32Array(2 * maxShift + 2);
  for (const offset of offsetsMs) {
    const before = verdict(offset,current);
    baseline[before]++;
    if (variant) {
      const after = verdict(offset,candidate);
      variant[after]++;
      if (before === 'hit' && after !== 'hit') variant.lost++;
      if (before !== 'hit' && after === 'hit') variant.rescued++;
    }
    const start = Math.max(-maxShift,offset-current.lateMs);
    const end = Math.min(maxShift,offset+current.earlyMs);
    if (start <= end) {
      changes[start + maxShift]++;
      changes[end + maxShift + 1]--;
    }
  }
  let hit = 0;
  const fitted = { calibrationMs:current.calibrationMs, hit:baseline.hit };
  for (let shift = -maxShift; shift <= maxShift; shift++) {
    hit += changes[shift + maxShift];
    if (hit > fitted.hit || (hit === fitted.hit && Math.abs(shift-current.calibrationMs) < Math.abs(fitted.calibrationMs-current.calibrationMs))) {
      fitted.calibrationMs = shift;
      fitted.hit = hit;
    }
  }
  return { samples:offsetsMs.length, current:baseline, ...(variant ? { candidate:variant } : {}), fitted };
}

export function timingBrief(sheet) {
  const { samples, current, candidate, fitted } = sheet;
  const settings = window => `${window.earlyMs} ms early, ${window.lateMs} ms late, calibration ${window.calibrationMs} ms`;
  const lines = [`Current window (${settings(current)}): ${current.hit}/${samples} hits. Misses: ${current.early} early, ${current.late} late.`];
  if (candidate) lines.push(`Candidate (${settings(candidate)}): ${candidate.hit}/${samples} hits on the same inputs. Misses recovered: ${candidate.rescued}. Previous hits lost: ${candidate.lost}.`);
  lines.push(`With the current window widths, subtracting ${fitted.calibrationMs} ms from the recorded offsets gives ${fitted.hit}/${samples} hits. This calibration was fitted on these inputs. Check it on a fresh recording before adopting it.`);
  return lines.join('\n');
}
