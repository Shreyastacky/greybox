import { setTimeout as delay } from 'node:timers/promises';
import { digest } from './release.mjs';

// A producer saves a growing snapshot by atomic rename. Never join answers
// from two runs or carry a score over to a changed answer.
export function runHeader(source) {
  const {records,...header}=source;
  return header;
}

export function verifyPrefix(source,prior) {
  const n=prior.sourceLength;
  if (!Number.isInteger(n) || n<0 || !Array.isArray(source.records) || n>source.records.length ||
      digest({...source,records:source.records.slice(0,n)})!==prior.sourceDigest)
    throw new Error('The delivery snapshot was replaced, truncated or edited. Keep one file per run.');
}

export async function* streamGrades(first,read,size,{idleMs=300000,intervalMs=2000}={}) {
  let source=first;
  let index=0;
  for (;;) {
    while (index<source.records.length) yield {source,row:source.records[index++]};
    if (index>=size) return;
    const checkpoint={sourceLength:index,sourceDigest:digest(source)};
    const until=Date.now()+idleMs;
    do {
      const next=read();
      verifyPrefix(next,checkpoint);
      if (next.records.length>index) {
        source=next;
        break;
      }
      if (Date.now()>=until) throw new Error('Delivery stalled. Resume with the same --follow command after the next delivery.');
      await delay(intervalMs);
    } while (true);
  }
}
