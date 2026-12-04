/**
 * Cloud sync. The phone's own database stays the working copy, so everything
 * works offline; this keeps the items that live in Cloud folders and lists
 * (and the tasks and notes in them) in step with the signed-in account's
 * copies, both ways. See syncPlan.ts for how it decides what to copy.
 *
 * Things worth knowing:
 *  - Nothing is marked "in sync" until the cloud has confirmed the write, so an
 *    app that is closed mid-send simply sends again next time.
 *  - Nothing is deleted here because the cloud lacks it until the cloud has
 *    answered for real (not from a cache).
 *  - Local-only items are never touched.
 */
import { liveQuery, type Table } from 'dexie';
import { db } from '../db/db';
import { locationOf, type Folder, type List, type Task } from '../db/types';
import type { CloudUser } from './auth';
import { createStore, useStore } from './store';
import { firestoreRemote, KINDS, MAX_BATCH, type Kind, type RemoteStore } from './remote';
import { planSync, type Plan, type SyncDoc } from './syncPlan';

export interface SyncStatus {
  phase: 'off' | 'starting' | 'synced' | 'syncing' | 'offline' | 'error';
  /** Plain words about what went wrong, when phase is 'error'. */
  error: string | null;
  lastSyncAt: number | null;
  /** Changes sent but not yet confirmed. */
  pending: number;
}

const OFF: SyncStatus = { phase: 'off', error: null, lastSyncAt: null, pending: 0 };
export const syncStatus = createStore<SyncStatus>(OFF);

export function useSyncStatus(): SyncStatus {
  return useStore(syncStatus);
}

const UID_KEY = 'tt.cloud.uid';

type Scope = { all: SyncDoc[]; cloud: SyncDoc[] };

/** What this device has, split into the items that belong in the cloud and the rest. */
async function readLocal(): Promise<Record<Kind, Scope>> {
  const [folders, lists, tasks] = await Promise.all([db.folders.toArray(), db.lists.toArray(), db.tasks.toArray()]);
  const isCloud = (x: Folder | List) => locationOf(x) === 'cloud';
  const cloudLists = lists.filter(isCloud);
  const cloudListIds = new Set(cloudLists.map((l) => l.id));
  return {
    folders: { all: folders as unknown as SyncDoc[], cloud: folders.filter(isCloud) as unknown as SyncDoc[] },
    lists: { all: lists as unknown as SyncDoc[], cloud: cloudLists as unknown as SyncDoc[] },
    tasks: { all: tasks as unknown as SyncDoc[], cloud: tasks.filter((t: Task) => cloudListIds.has(t.listId)) as unknown as SyncDoc[] },
  };
}

const keyOf = (kind: Kind, id: string) => `${kind}:${id}`;
const byId = (docs: SyncDoc[]) => new Map(docs.map((d) => [d.id, d]));

function friendlyCloudError(e: unknown): string {
  const code = String((e as { code?: string })?.code ?? '');
  if (code.includes('permission-denied')) {
    return 'The cloud refused to save. Publish the security rules in Firebase (Firestore Database → Rules); the guide is docs/FIREBASE_SETUP.md, step 7.';
  }
  if (code.includes('unauthenticated')) return 'Sign in again to keep syncing.';
  if (code.includes('unavailable') || code.includes('deadline')) return 'Cannot reach the cloud right now. It will retry.';
  return 'Cloud sync hit a problem and will retry.';
}

export interface Engine {
  stop(): void;
  /** Resolves true once everything here is confirmed by the cloud, false if `ms` ran out first. */
  flush(ms: number): Promise<boolean>;
  /** How many local changes the cloud has not confirmed yet. */
  unsynced(): Promise<number>;
}

export function startEngine(remote: RemoteStore, uid: string): Engine {
  const remoteMaps: Record<Kind, Map<string, SyncDoc>> = { folders: new Map(), lists: new Map(), tasks: new Map() };
  const loaded = new Set<Kind>();
  const trusted = new Set<Kind>();
  /** key → the `updatedAt` being sent (-1: a delete), until the cloud confirms. */
  const inFlight = new Map<string, number>();
  let stopped = false;
  let running = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let blockedUntil = 0;
  let lastError: string | null = null;
  let lastSyncAt: number | null = null;
  let unlisten: (() => void) | undefined;

  const publish = () => {
    if (stopped) return;
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    let phase: SyncStatus['phase'];
    if (lastError) phase = 'error';
    else if (loaded.size < KINDS.length) phase = online ? 'starting' : 'offline';
    else if (!online) phase = 'offline';
    else if (inFlight.size > 0) phase = 'syncing';
    else phase = 'synced';
    syncStatus.set({ phase, error: lastError, lastSyncAt, pending: inFlight.size });
  };

  const schedule = (delay = 400) => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(() => void run(), delay);
  };

  async function plans(): Promise<{ plans: Record<Kind, Plan>; local: Record<Kind, Scope> }> {
    const [local, shadowRows] = await Promise.all([readLocal(), db.syncShadow.toArray()]);
    const shadow: Record<Kind, Map<string, number>> = { folders: new Map(), lists: new Map(), tasks: new Map() };
    for (const row of shadowRows) {
      const i = row.key.indexOf(':');
      const kind = row.key.slice(0, i) as Kind;
      if (shadow[kind]) shadow[kind].set(row.key.slice(i + 1), row.at);
    }
    const out = {} as Record<Kind, Plan>;
    for (const kind of KINDS) {
      const cloudIds = new Set(local[kind].cloud.map((d) => d.id));
      out[kind] = planSync({
        local: byId(local[kind].cloud),
        outOfScope: new Set(local[kind].all.filter((d) => !cloudIds.has(d.id)).map((d) => d.id)),
        remote: remoteMaps[kind],
        shadow: shadow[kind],
        remoteTrusted: trusted.has(kind),
      });
    }
    // A task only comes down together with its list.
    const knownLists = new Set([...local.lists.cloud.map((d) => d.id), ...out.lists.pull.map((d) => d.id)]);
    out.tasks.pull = out.tasks.pull.filter((t) => knownLists.has(String(t.listId)));
    return { plans: out, local };
  }

  async function applyLocal(p: Record<Kind, Plan>, local: Record<Kind, Scope>) {
    // The three tables are used the same way here, so treat them as one shape.
    const tables = { folders: db.folders, lists: db.lists, tasks: db.tasks } as unknown as Record<Kind, Table<SyncDoc, string>>;
    const empty = KINDS.every((k) => !p[k].pull.length && !p[k].localDelete.length && !p[k].settled.size && !p[k].forget.length);
    if (empty) return;
    await db.transaction('rw', [db.folders, db.lists, db.tasks, db.syncShadow], async () => {
      for (const kind of KINDS) {
        const plan = p[kind];
        // The plan was made a moment ago. If an item was edited here since, leave it for the next round
        // instead of overwriting (or deleting) the newer edit.
        const planned = byId(local[kind].cloud);
        const unchanged = async (ids: string[]) => {
          const now = await tables[kind].bulkGet(ids);
          return new Set(ids.filter((id, i) => (now[i] as SyncDoc | undefined)?.updatedAt === planned.get(id)?.updatedAt));
        };
        if (plan.pull.length) {
          const ok = await unchanged(plan.pull.map((d) => d.id));
          const pulled = plan.pull.filter((d) => ok.has(d.id));
          // `ownerId` is the cloud's bookkeeping, not part of the item; lists and folders here are cloud ones.
          const rows = pulled.map((d) => {
            const { ownerId: _owner, ...item } = d;
            void _owner;
            return kind === 'tasks' ? item : { ...item, location: 'cloud' };
          });
          await tables[kind].bulkPut(rows as SyncDoc[]);
          await db.syncShadow.bulkPut(pulled.map((d) => ({ key: keyOf(kind, d.id), at: d.updatedAt })));
        }
        if (plan.localDelete.length) {
          const ok = await unchanged(plan.localDelete);
          const edited = new Set(plan.localDelete.filter((id) => !ok.has(id)));
          plan.localDelete = plan.localDelete.filter((id) => ok.has(id));
          plan.forget = plan.forget.filter((id) => !edited.has(id)); // keep its shadow: it is handled next round
          await tables[kind].bulkDelete(plan.localDelete);
        }
        if (plan.settled.size) await db.syncShadow.bulkPut([...plan.settled].map(([id, at]) => ({ key: keyOf(kind, id), at })));
        const drop = [...plan.localDelete, ...plan.forget].map((id) => keyOf(kind, id));
        if (drop.length) await db.syncShadow.bulkDelete(drop);
      }
    });
  }

  function send(p: Record<Kind, Plan>) {
    if (Date.now() < blockedUntil) return;
    for (const kind of KINDS) {
      const set = p[kind].push.filter((d) => inFlight.get(keyOf(kind, d.id)) !== d.updatedAt);
      const del = p[kind].remoteDelete.filter((id) => inFlight.get(keyOf(kind, id)) !== -1);
      for (let i = 0; i < Math.max(set.length, del.length); i += MAX_BATCH) {
        const chunkSet = set.slice(i, i + MAX_BATCH);
        const chunkDel = del.slice(i, i + MAX_BATCH);
        if (!chunkSet.length && !chunkDel.length) continue;
        for (const d of chunkSet) inFlight.set(keyOf(kind, d.id), d.updatedAt);
        for (const id of chunkDel) inFlight.set(keyOf(kind, id), -1);
        remote.commit(uid, kind, chunkSet, chunkDel).then(
          async () => {
            if (stopped) return;
            // Confirmed: this is now the agreed state, unless it changed while it was on its way.
            await db.syncShadow.bulkPut(chunkSet.map((d) => ({ key: keyOf(kind, d.id), at: d.updatedAt })));
            await db.syncShadow.bulkDelete(chunkDel.map((id) => keyOf(kind, id)));
            for (const d of chunkSet) inFlight.delete(keyOf(kind, d.id));
            for (const id of chunkDel) inFlight.delete(keyOf(kind, id));
            lastError = null;
            lastSyncAt = Date.now();
            publish();
          },
          (e) => {
            for (const d of chunkSet) inFlight.delete(keyOf(kind, d.id));
            for (const id of chunkDel) inFlight.delete(keyOf(kind, id));
            lastError = friendlyCloudError(e);
            blockedUntil = Date.now() + 30_000; // do not hammer a refusal; try again shortly
            schedule(31_000);
            publish();
          },
        );
      }
    }
    publish();
  }

  async function reconcile() {
    if (loaded.size < KINDS.length) return;
    const { plans: p, local } = await plans();
    if (stopped) return;
    await applyLocal(p, local);
    send(p);
  }

  async function run() {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        await reconcile();
      } while (again && !stopped);
    } catch {
      lastError = 'Cloud sync hit a problem and will retry.';
      publish();
      schedule(10_000);
    } finally {
      running = false;
    }
  }

  // Follow the cloud...
  void remote
    .listen(
      uid,
      (kind, docs, isTrusted) => {
        remoteMaps[kind] = byId(docs);
        loaded.add(kind);
        if (isTrusted) {
          trusted.add(kind);
          lastError = lastError && lastError.startsWith('Cannot reach') ? null : lastError;
        }
        publish();
        schedule(100);
      },
      (e) => {
        lastError = friendlyCloudError(e);
        publish();
        schedule(30_000);
      },
    )
    .then((stop) => {
      if (stopped) stop();
      else unlisten = stop;
    })
    .catch((e) => {
      lastError = friendlyCloudError(e);
      publish();
    });

  // ...and this device's own changes.
  const watch = liveQuery(() => Promise.all([db.folders.toArray(), db.lists.toArray(), db.tasks.toArray()])).subscribe({
    next: () => schedule(500),
    error: () => undefined,
  });

  const onNet = () => {
    publish();
    schedule(500);
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onNet);
    window.addEventListener('offline', onNet);
  }
  publish();

  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      watch.unsubscribe();
      unlisten?.();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onNet);
        window.removeEventListener('offline', onNet);
      }
    },

    async unsynced() {
      if (loaded.size < KINDS.length) return countUnshadowed();
      const { plans: p } = await plans();
      return KINDS.reduce((n, k) => n + p[k].push.length + p[k].remoteDelete.length, 0);
    },

    async flush(ms) {
      const end = Date.now() + ms;
      while (!stopped && Date.now() < end) {
        blockedUntil = 0;
        await run();
        if (inFlight.size === 0 && (await this.unsynced()) === 0) return true;
        await new Promise((r) => setTimeout(r, 250));
      }
      return false;
    },
  };
}

/** Without the cloud's answer yet: items here that differ from what was last in sync. */
async function countUnshadowed(): Promise<number> {
  const [local, rows] = await Promise.all([readLocal(), db.syncShadow.toArray()]);
  const shadow = new Map(rows.map((r) => [r.key, r.at]));
  let n = 0;
  const seen = new Set<string>();
  for (const kind of KINDS) {
    for (const d of local[kind].cloud) {
      seen.add(keyOf(kind, d.id));
      if (shadow.get(keyOf(kind, d.id)) !== d.updatedAt) n++;
    }
  }
  for (const key of shadow.keys()) if (!seen.has(key)) n++;
  return n;
}

// ---------------------------------------------------------------------------
// The running engine, for the rest of the app
// ---------------------------------------------------------------------------

let engine: Engine | null = null;
let generation = 0;

/** Remove this phone's copies of cloud items (they stay in the account). */
export async function purgeCloudData(): Promise<void> {
  await db.transaction('rw', [db.folders, db.lists, db.tasks, db.syncShadow], async () => {
    const cloudLists = (await db.lists.toArray()).filter((l) => locationOf(l) === 'cloud').map((l) => l.id);
    if (cloudLists.length) await db.tasks.where('listId').anyOf(cloudLists).delete();
    await db.lists.bulkDelete(cloudLists);
    const cloudFolders = (await db.folders.toArray()).filter((f) => locationOf(f) === 'cloud').map((f) => f.id);
    await db.folders.bulkDelete(cloudFolders);
    await db.syncShadow.clear();
  });
}

/** Called when the signed-in user appears: start syncing their account. */
export async function startSync(user: CloudUser, remote: RemoteStore = firestoreRemote): Promise<void> {
  const mine = ++generation;
  engine?.stop();
  engine = null;
  let previous: string | null = null;
  try {
    previous = localStorage.getItem(UID_KEY);
  } catch {
    /* no storage: treat as a first sign-in */
  }
  // Another account was signed in here before: its cloud copies must not be uploaded into this one.
  if (previous && previous !== user.uid) await purgeCloudData();
  try {
    localStorage.setItem(UID_KEY, user.uid);
  } catch {
    /* ignore */
  }
  if (mine !== generation) return;
  engine = startEngine(remote, user.uid);
}

export function stopSync(): void {
  generation++;
  engine?.stop();
  engine = null;
  syncStatus.set(OFF);
}

/** Changes on this phone that the cloud has not confirmed yet (0 when not syncing). */
export async function unsyncedCount(): Promise<number> {
  return engine ? engine.unsynced() : 0;
}

/** Try to get everything confirmed by the cloud, for up to `ms`. */
export async function flushSync(ms = 6000): Promise<boolean> {
  return engine ? engine.flush(ms) : true;
}

export function forgetAccount(): void {
  try {
    localStorage.removeItem(UID_KEY);
  } catch {
    /* ignore */
  }
}
