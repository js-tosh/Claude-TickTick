import { describe, expect, it } from 'vitest';
import { planSync, type SyncDoc } from './syncPlan';

const doc = (id: string, updatedAt: number, extra: Record<string, unknown> = {}): SyncDoc => ({ id, updatedAt, ...extra });
const map = (...docs: SyncDoc[]) => new Map(docs.map((d) => [d.id, d]));

function plan(opts: {
  local?: SyncDoc[];
  remote?: SyncDoc[];
  shadow?: Record<string, number>;
  outOfScope?: string[];
  trusted?: boolean;
  readOnly?: string[];
  stale?: string[];
  leave?: boolean;
}) {
  return planSync({
    local: map(...(opts.local ?? [])),
    remote: map(...(opts.remote ?? [])),
    shadow: new Map(Object.entries(opts.shadow ?? {})),
    outOfScope: new Set(opts.outOfScope ?? []),
    remoteTrusted: opts.trusted ?? true,
    canWrite: (l, r) => !(opts.readOnly ?? []).includes((l ?? r)!.id),
    stale: (r) => (opts.stale ?? []).includes(r.id),
    leaveWhenRemoved: opts.leave,
  });
}
const ids = (docs: SyncDoc[]) => docs.map((d) => d.id);

describe('planSync', () => {
  it('sends what is new here and takes what is new there', () => {
    const p = plan({ local: [doc('a', 5)], remote: [doc('b', 6)] });
    expect(ids(p.push)).toEqual(['a']);
    expect(ids(p.pull)).toEqual(['b']);
  });

  it('does nothing when both sides agree with the shadow', () => {
    const p = plan({ local: [doc('a', 5)], remote: [doc('a', 5)], shadow: { a: 5 } });
    expect(p).toMatchObject({ push: [], pull: [], remoteDelete: [], localDelete: [], forget: [] });
  });

  it('sends a change made here, takes a change made there', () => {
    expect(ids(plan({ local: [doc('a', 9)], remote: [doc('a', 5)], shadow: { a: 5 } }).push)).toEqual(['a']);
    expect(ids(plan({ local: [doc('a', 5)], remote: [doc('a', 9)], shadow: { a: 5 } }).pull)).toEqual(['a']);
  });

  it('still sends an edit made on a phone whose clock is behind', () => {
    // Last agreed at 5 (the other phone's clock); this edit is stamped 3.
    expect(ids(plan({ local: [doc('a', 3)], remote: [doc('a', 5)], shadow: { a: 5 } }).push)).toEqual(['a']);
  });

  it('lets the later edit win when both sides changed', () => {
    const here = plan({ local: [doc('a', 9)], remote: [doc('a', 7)], shadow: { a: 5 } });
    expect(ids(here.push)).toEqual(['a']);
    const there = plan({ local: [doc('a', 7)], remote: [doc('a', 9)], shadow: { a: 5 } });
    expect(ids(there.pull)).toEqual(['a']);
  });

  it('picks the newer copy when they were never in sync', () => {
    expect(ids(plan({ local: [doc('a', 9)], remote: [doc('a', 5)] }).push)).toEqual(['a']);
    expect(ids(plan({ local: [doc('a', 5)], remote: [doc('a', 9)] }).pull)).toEqual(['a']);
    expect(plan({ local: [doc('a', 5)], remote: [doc('a', 5)] }).settled.get('a')).toBe(5);
  });

  it('deletes in the cloud what was deleted here, and forgets what is gone everywhere', () => {
    expect(plan({ remote: [doc('a', 5)], shadow: { a: 5 } }).remoteDelete).toEqual(['a']);
    expect(plan({ shadow: { a: 5 } }).forget).toEqual(['a']);
  });

  it('deletes here what was deleted in the cloud, but only once the cloud has really answered', () => {
    const sure = plan({ local: [doc('a', 5)], shadow: { a: 5 }, trusted: true });
    expect(sure.localDelete).toEqual(['a']);
    const unsure = plan({ local: [doc('a', 5)], shadow: { a: 5 }, trusted: false });
    expect(unsure.localDelete).toEqual([]);
    expect(unsure.push).toEqual([]);
  });

  it('keeps an item that was edited here after it vanished from the cloud', () => {
    const p = plan({ local: [doc('a', 9)], shadow: { a: 5 } });
    expect(ids(p.push)).toEqual(['a']);
    expect(p.localDelete).toEqual([]);
  });

  it('never downloads an item that was moved back to local, and deletes its cloud copy', () => {
    expect(plan({ remote: [doc('a', 5)], outOfScope: ['a'] }).pull).toEqual([]);
    expect(plan({ remote: [doc('a', 5)], shadow: { a: 5 }, outOfScope: ['a'] }).remoteDelete).toEqual(['a']);
  });

  it('sends everything back instead of deleting it when the cloud suddenly has nothing', () => {
    const local = [doc('a', 1), doc('b', 1), doc('c', 1)];
    const p = plan({ local, shadow: { a: 1, b: 1, c: 1 } });
    expect(p.localDelete).toEqual([]);
    expect(ids(p.push).sort()).toEqual(['a', 'b', 'c']);
    // ...but a couple of deletions are believed.
    expect(plan({ local: [doc('a', 1), doc('b', 1)], shadow: { a: 1, b: 1 } }).localDelete.sort()).toEqual(['a', 'b']);
  });

  it('rewrites an item stored in an older format even though nothing changed', () => {
    const p = plan({ local: [doc('a', 5)], remote: [doc('a', 5)], shadow: { a: 5 }, stale: ['a'] });
    expect(ids(p.push)).toEqual(['a']);
    expect(plan({ local: [doc('a', 5)], remote: [doc('a', 5)], shadow: { a: 5 } }).push).toEqual([]);
  });
});

describe('planSync: items that are not ours to change', () => {
  it('replaces a local edit with the cloud copy, and never sends it', () => {
    const p = plan({ local: [doc('a', 9)], remote: [doc('a', 5)], shadow: { a: 5 }, readOnly: ['a'] });
    expect(ids(p.pull)).toEqual(['a']);
    expect(p.pull[0].updatedAt).toBe(5);
    expect(p.push).toEqual([]);
  });

  it('takes a change made by the owner like any other', () => {
    const p = plan({ local: [doc('a', 5)], remote: [doc('a', 9)], shadow: { a: 5 }, readOnly: ['a'] });
    expect(ids(p.pull)).toEqual(['a']);
  });

  it('downloads what is shared with us, and settles when it is already here', () => {
    expect(ids(plan({ remote: [doc('a', 5)], readOnly: ['a'] }).pull)).toEqual(['a']);
    expect(plan({ local: [doc('a', 5)], remote: [doc('a', 5)], readOnly: ['a'] }).settled.get('a')).toBe(5);
  });

  it('removes it here once the cloud really no longer shares it, and never tries to send it', () => {
    const gone = plan({ local: [doc('a', 5)], shadow: { a: 5 }, readOnly: ['a'] });
    expect(gone.localDelete).toEqual(['a']);
    expect(gone.push).toEqual([]);
    const unsure = plan({ local: [doc('a', 5)], shadow: { a: 5 }, readOnly: ['a'], trusted: false });
    expect(unsure.localDelete).toEqual([]);
    expect(plan({ local: [doc('a', 9)], readOnly: ['a'] }).push).toEqual([]);
  });

  it('treats deleting someone else’s list here as leaving it, not deleting it', () => {
    const p = plan({ remote: [doc('a', 5)], shadow: { a: 5 }, readOnly: ['a'], leave: true });
    expect(p.leave).toEqual(['a']);
    expect(p.remoteDelete).toEqual([]);
  });

  it('brings back a task deleted here from a view-only list', () => {
    const p = plan({ remote: [doc('a', 5)], shadow: { a: 5 }, readOnly: ['a'], leave: false });
    expect(ids(p.pull)).toEqual(['a']);
    expect(p.remoteDelete).toEqual([]);
  });

  it('does not count someone else’s lists vanishing as a wipe, but still protects our own', () => {
    const shared = [doc('a', 1), doc('b', 1), doc('c', 1)];
    const lost = plan({ local: shared, shadow: { a: 1, b: 1, c: 1 }, readOnly: ['a', 'b', 'c'] });
    expect(lost.localDelete.sort()).toEqual(['a', 'b', 'c']);
    expect(lost.push).toEqual([]);
    const mine = [doc('x', 1), doc('y', 1), doc('z', 1)];
    const wiped = plan({ local: [...shared, ...mine], shadow: { a: 1, b: 1, c: 1, x: 1, y: 1, z: 1 }, readOnly: ['a', 'b', 'c'] });
    expect(wiped.localDelete.sort()).toEqual(['a', 'b', 'c']);
    expect(ids(wiped.push).sort()).toEqual(['x', 'y', 'z']);
  });
});
