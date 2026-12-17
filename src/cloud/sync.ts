/**
 * Cloud sync. The phone's own database stays the working copy, so everything
 * works offline; this keeps the items that live in Cloud and Shared-with-me
 * folders and lists (and the tasks and notes in them) in step with the signed-in
 * account's copies, both ways. See syncPlan.ts for how it decides what to copy.
 *
 * Things worth knowing:
 *  - Nothing is marked "in sync" until the cloud has confirmed the write, so an
 *    app that is closed mid-send simply sends again next time.
 *  - Nothing is deleted here because the cloud lacks it until the cloud has
 *    answered for real (not from a cache).
 *  - Lists someone else owns are read-only copies here: only their owner changes
 *    them. Tasks in them can be changed only with the "edit" role.
 *  - Local-only items are never touched.
 */
import { liveQuery, type Table } from 'dexie';
import { db } from '../db/db';
import { setCurrentAccount } from '../db/repo';
import { locationOf, type Folder, type List, type Person, type Task } from '../db/types';
import { createStore, useStore } from './store';
import { firestoreRemote, KINDS, MAX_BATCH, type Kind, type RemoteStore, type RemoteWatch, type Source } from './remote';
import { planSync, type Plan, type SyncDoc } from './syncPlan';
import { pruneAttachments } from '../db/attachments';
import { attachmentsUnsynced, firestoreAttachments, flushAttachments, startAttachmentSync, stopAttachmentSync, type AttachmentRemote } from './attachmentSync';

export interface SyncStatus {
  phase: 'off' | 'starting' | 'synced' | 'syncing' | 'offline' | 'error';
  /** Plain words about what went wrong, when phase is 'error'. */
  error: string | null;
  lastSyncAt: number | null;
  /** Changes sent but not yet confirmed. */
  pending: number;
  /** When the cloud last answered (sent news, or confirmed a change): "Synced 1 min ago". */
  lastHeardAt: number | null;
}

const OFF: SyncStatus = { phase: 'off', error: null, lastSyncAt: null, pending: 0, lastHeardAt: null };
export const syncStatus = createStore<SyncStatus>(OFF);

export function useSyncStatus(): SyncStatus {
  return useStore(syncStatus);
}

const UID_KEY = 'tt.cloud.uid';

/** Who is signed in, as far as sync is concerned. */
export interface SyncIdentity {
  uid: string;
  email: string | null;
  name: string | null;
}

type Scope = { all: SyncDoc[]; cloud: SyncDoc[] };

/**
 * Where a list someone shared with me sits on this device. In its owner's folder
 * when that folder is shared with me too (so we work in the same folder);
 * otherwise where I put it, or at the top level. The owner's folder can't be
 * used when it isn't shared with me: I don't have it, and the list would show nowhere.
 */
export function folderForSharedList(ownersFolder: string | null, mine: string | null, foldersHere: ReadonlySet<string>): string | null {
  if (ownersFolder && foldersHere.has(ownersFolder)) return ownersFolder;
  if (mine && foldersHere.has(mine)) return mine;
  return null;
}

/** Items in the cloud, mine or shared with me (`location` is 'cloud' or 'shared'). */
const inCloud = (x: Folder | List) => locationOf(x) !== 'local';

/** What this device has, split into the items that belong in the cloud and the rest. */
async function readLocal(): Promise<Record<Kind, Scope>> {
  const [folders, lists, tasks] = await Promise.all([db.folders.toArray(), db.lists.toArray(), db.tasks.toArray()]);
  const cloudLists = lists.filter(inCloud);
  const cloudListIds = new Set(cloudLists.map((l) => l.id));
  return {
    folders: { all: folders as unknown as SyncDoc[], cloud: folders.filter(inCloud) as unknown as SyncDoc[] },
    lists: { all: lists as unknown as SyncDoc[], cloud: cloudLists as unknown as SyncDoc[] },
    tasks: { all: tasks as unknown as SyncDoc[], cloud: tasks.filter((t: Task) => cloudListIds.has(t.listId)) as unknown as SyncDoc[] },
  };
}

const keyOf = (kind: Kind, id: string) => `${kind}:${id}`;
const byId = (docs: SyncDoc[]) => new Map(docs.map((d) => [d.id, d]));

function friendlyCloudError(e: unknown): string {
  const code = String((e as { code?: string })?.code ?? '');
  if (code.includes('permission-denied')) {
    return 'The cloud refused to save. Publish the latest security rules in Firebase (Firestore Database → Rules); the guide is docs/FIREBASE_SETUP.md, step 7.';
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

export function startEngine(remote: RemoteStore, me: SyncIdentity): Engine {
  const uid = me.uid;
  // New tasks made on this phone from now on are this account's (who created a task decides whose phone rings).
  setCurrentAccount(uid);
  /** The newest answer from each source, per kind. */
  const answers: Record<Kind, Map<Source, Map<string, SyncDoc>>> = { folders: new Map(), lists: new Map(), tasks: new Map() };
  const trustedSources: Record<Kind, Set<Source>> = { folders: new Set(), lists: new Set(), tasks: new Set() };
  /** Lists other people own that we follow the tasks of. */
  let sharedLists: string[] = [];
  let watch: RemoteWatch | null = null;
  /** key → what is being sent (`updatedAt`; -1 delete, -2 leave) until the cloud confirms. */
  const inFlight = new Map<string, number>();
  /** Sends go out one after another, so a task is never written before the list it is in. */
  let sending: Promise<void> = Promise.resolve();
  let stopped = false;
  let running = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let blockedUntil = 0;
  let lastError: string | null = null;
  let lastSyncAt: number | null = null;
  let lastHeardAt: number | null = null;
  let unlisten: (() => void) | undefined;

  const sourcesOf = (kind: Kind): Source[] => (kind === 'tasks' ? ['own', ...sharedLists.map((id) => `list:${id}` as Source)] : ['own', 'member']);
  const isLoaded = (kind: Kind) => sourcesOf(kind).every((s) => answers[kind].has(s));
  const isTrusted = (kind: Kind) => sourcesOf(kind).every((s) => trustedSources[kind].has(s));
  const allLoaded = () => KINDS.every(isLoaded);

  /** Everything the sources currently say, one copy per id. */
  function merged(kind: Kind): Map<string, SyncDoc> {
    const out = new Map<string, SyncDoc>();
    for (const s of sourcesOf(kind)) for (const [id, d] of answers[kind].get(s) ?? []) out.set(id, d);
    return out;
  }

  const publish = () => {
    if (stopped) return;
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    let phase: SyncStatus['phase'];
    if (lastError) phase = 'error';
    else if (!allLoaded()) phase = online ? 'starting' : 'offline';
    else if (!online) phase = 'offline';
    else if (inFlight.size > 0) phase = 'syncing';
    else phase = 'synced';
    syncStatus.set({ phase, error: lastError, lastSyncAt, pending: inFlight.size, lastHeardAt });
  };

  const schedule = (delay = 400) => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(() => void run(), delay);
  };

  const ownerOf = (d: SyncDoc | undefined) => (d?.ownerId as string | undefined) ?? uid;

  async function plans(): Promise<{ plans: Record<Kind, Plan>; local: Record<Kind, Scope> }> {
    const [local, shadowRows] = await Promise.all([readLocal(), db.syncShadow.toArray()]);
    const shadow: Record<Kind, Map<string, number>> = { folders: new Map(), lists: new Map(), tasks: new Map() };
    for (const row of shadowRows) {
      const i = row.key.indexOf(':');
      const kind = row.key.slice(0, i) as Kind;
      if (shadow[kind]) shadow[kind].set(row.key.slice(i + 1), row.at);
    }
    const listsHere = new Map((local.lists.all as unknown as List[]).map((l) => [l.id, l]));
    const out = {} as Record<Kind, Plan>;
    for (const kind of KINDS) {
      const cloudIds = new Set(local[kind].cloud.map((d) => d.id));
      out[kind] = planSync({
        local: byId(local[kind].cloud),
        outOfScope: new Set(local[kind].all.filter((d) => !cloudIds.has(d.id)).map((d) => d.id)),
        remote: merged(kind),
        shadow: shadow[kind],
        remoteTrusted: isTrusted(kind),
        ...(kind === 'tasks'
          ? {
              // A task follows its list: changeable unless the list is view-only here. If the list is gone from
              // this device (left, or deleted), its tasks are only ours to delete when the list was ours.
              canWrite: (l: SyncDoc | undefined, r: SyncDoc | undefined) => {
                const doc = (r ?? l)!;
                const list = listsHere.get(String(doc.listId));
                if (list) return list.access !== 'view';
                return r !== undefined && r.ownerId === uid;
              },
            }
          : {
              // Folders and lists are changed by their owner only.
              canWrite: (l: SyncDoc | undefined, r: SyncDoc | undefined) => ownerOf(r ?? l) === uid,
              stale: (r: SyncDoc) => !Array.isArray(r.memberIds),
              leaveWhenRemoved: true,
            }),
      });
    }
    // A task only comes down together with its list.
    const knownLists = new Set([...local.lists.cloud.map((d) => d.id), ...out.lists.pull.map((d) => d.id)]);
    out.tasks.pull = out.tasks.pull.filter((t) => knownLists.has(String(t.listId)));
    return { plans: out, local };
  }

  /** A cloud document as it is kept here. `foldersHere`: the folders on this device (for lists). */
  function fromRemote(kind: Kind, d: SyncDoc, existing: SyncDoc | undefined, foldersHere: ReadonlySet<string> = new Set()): SyncDoc {
    const { memberIds: _members, schema: _schema, ...item } = d;
    void _members;
    void _schema;
    if (kind === 'tasks') {
      const { ownerId: owner, ...task } = item;
      // Tasks saved before creators were kept: count them as the list owner's.
      if (!task.createdBy && owner) task.createdBy = owner;
      return task as SyncDoc;
    }
    const mine = item.ownerId === uid;
    const out: SyncDoc = { ...item, location: mine ? 'cloud' : 'shared' };
    if (mine) {
      delete out.access;
    } else {
      out.access = (item.people as Record<string, Person> | undefined)?.[uid]?.role ?? 'view';
      // Where it sits in the list of lists, whether a folder is open, and whether it is excluded
      // from All Items are each person's own choice: the owner's choice doesn't decide mine.
      delete out.excludeFromAll;
      if (existing) {
        out.sortOrder = existing.sortOrder;
        if ('collapsed' in existing) out.collapsed = existing.collapsed;
        if (existing.excludeFromAll) out.excludeFromAll = true;
      }
      if (kind === 'lists') {
        out.folderId = folderForSharedList((item.folderId as string | null) ?? null, (existing?.folderId as string | null | undefined) ?? null, foldersHere);
      }
    }
    return out;
  }

  /** A local document as the cloud keeps it. */
  function toRemote(kind: Kind, d: SyncDoc, listsHere: Map<string, List>): SyncDoc {
    if (kind === 'tasks') {
      const owner = listsHere.get(String(d.listId))?.ownerId ?? uid;
      // Made on this phone (or before creators were kept): mine, unless it is in someone else's list.
      return { ...d, ownerId: owner, createdBy: d.createdBy ?? owner };
    }
    const { location: _location, access: _access, ...item } = d;
    void _location;
    void _access;
    const people = (d.people as Record<string, Person> | undefined) ?? {};
    return {
      ...item,
      ownerId: uid,
      ownerName: me.name ?? me.email,
      ownerEmail: me.email,
      people,
      memberIds: [uid, ...Object.keys(people)],
      schema: 2,
    };
  }

  async function applyLocal(p: Record<Kind, Plan>, local: Record<Kind, Scope>) {
    // The three tables are used the same way here, so treat them as one shape.
    const tables = { folders: db.folders, lists: db.lists, tasks: db.tasks } as unknown as Record<Kind, Table<SyncDoc, string>>;
    const empty = KINDS.every((k) => !p[k].pull.length && !p[k].localDelete.length && !p[k].settled.size && !p[k].forget.length);
    if (empty) return;
    const removing = p.tasks.localDelete.length > 0 || p.lists.localDelete.length > 0;
    await db.transaction('rw', [db.folders, db.lists, db.tasks, db.syncShadow], async () => {
      for (const kind of KINDS) {
        const plan = p[kind];
        // The plan was made a moment ago. If an item was edited here since, leave it for the next round
        // instead of overwriting (or deleting) the newer edit.
        const planned = byId(local[kind].cloud);
        const rows = async (ids: string[]) => {
          const got = await tables[kind].bulkGet(ids);
          return new Map(ids.map((id, i) => [id, got[i] as SyncDoc | undefined]));
        };
        const unchanged = (ids: string[], now: Map<string, SyncDoc | undefined>) =>
          new Set(ids.filter((id) => now.get(id)?.updatedAt === planned.get(id)?.updatedAt));

        if (plan.pull.length) {
          const now = await rows(plan.pull.map((d) => d.id));
          const ok = unchanged(plan.pull.map((d) => d.id), now);
          const pulled = plan.pull.filter((d) => ok.has(d.id));
          // Folders are applied before lists, so a list can be put in a folder that just arrived.
          const foldersHere = kind === 'lists' ? new Set((await db.folders.toCollection().primaryKeys()) as string[]) : undefined;
          await tables[kind].bulkPut(pulled.map((d) => fromRemote(kind, d, now.get(d.id), foldersHere)));
          await db.syncShadow.bulkPut(pulled.map((d) => ({ key: keyOf(kind, d.id), at: d.updatedAt })));
        }
        if (plan.localDelete.length) {
          const now = await rows(plan.localDelete);
          const ok = unchanged(plan.localDelete, now);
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
    // Tasks deleted elsewhere (or whose list went) take their attachments with them.
    if (removing) await pruneAttachments();
  }

  function send(p: Record<Kind, Plan>, listsHere: Map<string, List>) {
    if (Date.now() < blockedUntil) return;
    for (const kind of KINDS) {
      const set = p[kind].push.filter((d) => inFlight.get(keyOf(kind, d.id)) !== d.updatedAt);
      const del = p[kind].remoteDelete.filter((id) => inFlight.get(keyOf(kind, id)) !== -1);
      const leave = p[kind].leave.filter((id) => inFlight.get(keyOf(kind, id)) !== -2);
      for (let i = 0; i < Math.max(set.length, del.length, leave.length); i += MAX_BATCH) {
        const chunkSet = set.slice(i, i + MAX_BATCH);
        const chunkDel = del.slice(i, i + MAX_BATCH);
        const chunkLeave = leave.slice(i, i + MAX_BATCH);
        if (!chunkSet.length && !chunkDel.length && !chunkLeave.length) continue;
        for (const d of chunkSet) inFlight.set(keyOf(kind, d.id), d.updatedAt);
        for (const id of chunkDel) inFlight.set(keyOf(kind, id), -1);
        for (const id of chunkLeave) inFlight.set(keyOf(kind, id), -2);
        const done = () => {
          for (const d of chunkSet) inFlight.delete(keyOf(kind, d.id));
          for (const id of [...chunkDel, ...chunkLeave]) inFlight.delete(keyOf(kind, id));
        };
        const docs = chunkSet.map((d) => toRemote(kind, d, listsHere));
        const job = () => {
          if (stopped) return Promise.resolve();
          return remote.commit(uid, kind, docs, chunkDel, chunkLeave).then(
            async () => {
              if (stopped) return;
              // Confirmed: this is now the agreed state, unless it changed while it was on its way.
              await db.syncShadow.bulkPut(chunkSet.map((d) => ({ key: keyOf(kind, d.id), at: d.updatedAt })));
              await db.syncShadow.bulkDelete([...chunkDel, ...chunkLeave].map((id) => keyOf(kind, id)));
              done();
              lastError = null;
              lastSyncAt = Date.now();
              lastHeardAt = lastSyncAt;
              publish();
            },
            (e) => {
              done();
              lastError = friendlyCloudError(e);
              blockedUntil = Date.now() + 30_000; // do not hammer a refusal; try again shortly
              schedule(31_000);
              publish();
            },
          );
        };
        sending = sending.then(job, job);
      }
    }
    publish();
  }

  async function reconcile() {
    if (!allLoaded()) return;
    const { plans: p, local } = await plans();
    if (stopped) return;
    await applyLocal(p, local);
    send(p, new Map((local.lists.all as unknown as List[]).map((l) => [l.id, l])));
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

  /** The lists other people own, from what the cloud says: their tasks need their own queries. */
  function updateSharedLists() {
    const next = [...merged('lists').values()].filter((l) => l.ownerId !== uid).map((l) => l.id);
    const same = next.length === sharedLists.length && next.every((id) => sharedLists.includes(id));
    if (same) return;
    sharedLists = next.sort();
    // Forget what dropped lists said, and wait for what new ones will say.
    const live = new Set(sourcesOf('tasks'));
    for (const s of [...answers.tasks.keys()]) if (!live.has(s)) answers.tasks.delete(s);
    for (const s of [...trustedSources.tasks]) if (!live.has(s)) trustedSources.tasks.delete(s);
    watch?.watchSharedLists(sharedLists);
  }

  // Follow the cloud...
  void remote
    .listen(uid, {
      onData(kind, source, docs, isTrusted) {
        if (stopped) return;
        answers[kind].set(source, byId(docs));
        if (isTrusted) {
          lastHeardAt = Date.now();
          trustedSources[kind].add(source);
          if (lastError?.startsWith('Cannot reach')) lastError = null;
        }
        if (kind === 'lists') updateSharedLists();
        publish();
        schedule(100);
      },
      onError(e) {
        lastError = friendlyCloudError(e);
        publish();
        schedule(30_000);
      },
    })
    .then((w) => {
      if (stopped) {
        w.stop();
        return;
      }
      watch = w;
      unlisten = () => w.stop();
      w.watchSharedLists(sharedLists);
    })
    .catch((e) => {
      lastError = friendlyCloudError(e);
      publish();
    });

  // ...and this device's own changes.
  const watching = liveQuery(() => Promise.all([db.folders.toArray(), db.lists.toArray(), db.tasks.toArray()])).subscribe({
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
      watching.unsubscribe();
      unlisten?.();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onNet);
        window.removeEventListener('offline', onNet);
      }
    },

    async unsynced() {
      if (!allLoaded()) return countUnshadowed();
      const { plans: p } = await plans();
      return KINDS.reduce((n, k) => n + p[k].push.length + p[k].remoteDelete.length + p[k].leave.length, 0);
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
      // Someone else's lists and folders are never ours to send.
      if (kind !== 'tasks' && locationOf(d as unknown as List) === 'shared') continue;
      if (shadow.get(keyOf(kind, d.id)) !== d.updatedAt) n++;
    }
  }
  // Only folders, lists and tasks: attachments keep their own count (attachmentSync.ts).
  for (const key of shadow.keys()) if (!seen.has(key) && KINDS.some((k) => key.startsWith(`${k}:`))) n++;
  return n;
}

// ---------------------------------------------------------------------------
// The running engine, for the rest of the app
// ---------------------------------------------------------------------------

let engine: Engine | null = null;
let generation = 0;

/** Remove this phone's copies of cloud items, mine and shared with me (they stay in the cloud). */
export async function purgeCloudData(): Promise<void> {
  await db.transaction('rw', [db.folders, db.lists, db.tasks, db.syncShadow], async () => {
    const cloudLists = (await db.lists.toArray()).filter(inCloud).map((l) => l.id);
    if (cloudLists.length) await db.tasks.where('listId').anyOf(cloudLists).delete();
    await db.lists.bulkDelete(cloudLists);
    const cloudFolders = (await db.folders.toArray()).filter(inCloud).map((f) => f.id);
    await db.folders.bulkDelete(cloudFolders);
    await db.syncShadow.clear();
  });
  // Their photos, files and handwritten pages too.
  await pruneAttachments();
}

/** Called when the signed-in user appears: start syncing their account. */
export async function startSync(
  user: SyncIdentity,
  remote: RemoteStore = firestoreRemote,
  attachments: AttachmentRemote = firestoreAttachments,
): Promise<void> {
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
  engine = startEngine(remote, user);
  startAttachmentSync(user.uid, attachments);
}

export function stopSync(): void {
  generation++;
  engine?.stop();
  engine = null;
  stopAttachmentSync();
  syncStatus.set(OFF);
}

/** Changes on this phone that the cloud has not confirmed yet (0 when not syncing). */
export async function unsyncedCount(): Promise<number> {
  if (!engine) return 0;
  const [items, attachments] = await Promise.all([engine.unsynced(), attachmentsUnsynced()]);
  return items + attachments;
}

/** Try to get everything confirmed by the cloud, for up to `ms`. */
export async function flushSync(ms = 6000): Promise<boolean> {
  if (!engine) return true;
  const [items, attachments] = await Promise.all([engine.flush(ms), flushAttachments(ms)]);
  return items && attachments;
}

export function forgetAccount(): void {
  try {
    localStorage.removeItem(UID_KEY);
  } catch {
    /* ignore */
  }
}
