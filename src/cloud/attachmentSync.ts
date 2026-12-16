/**
 * Attachments in the cloud: photos, files and handwritten pages on tasks in
 * Cloud lists are copied to the account, so everyone a list is shared with has
 * them, and changes made on one phone reach the others. Attachments on tasks in
 * Local lists never leave the phone.
 *
 * Firebase's free plan has no file storage, so an attachment is kept in two
 * Firestore collections:
 *  - attachments/{id}: what it is (name, type, size, its task and list), small, followed live;
 *  - attachmentParts/{id}_{n}: its contents, cut in pieces that fit in a document
 *    (base64 of the bytes, plus a handwritten page's strokes). Only fetched when the
 *    contents changed.
 *
 * Like tasks, an attachment follows its list (the security rules check the list):
 * whoever can edit the list can add, change or remove its attachments; with the
 * view role they can only see them. Deciding what to copy is planSync, the same
 * as for folders, lists and tasks; the "shadow" rows are keyed attachments:<id>.
 */
import { liveQuery } from 'dexie';
import { db } from '../db/db';
import { attachmentRefs } from '../db/attachments';
import { locationOf, type Attachment, type List, type Task } from '../db/types';
import { base64ToBuffer, bufferToBase64, formatSize } from '../lib/attachments';
import { isInkDoc, type InkDoc } from '../lib/ink';
import { getFirebase } from './firebase';
import { createStore, useStore } from './store';
import { planSync, type SyncDoc } from './syncPlan';

/** Bigger attachments stay on the phone that has them: they would eat the free cloud quota. */
export const MAX_SYNC_BYTES = 5 * 1024 * 1024;
/** Characters per part. A Firestore document holds at most 1 MiB. */
export const PART_CHARS = 700_000;
/** The most parts one attachment may have (the security rules allow as many). */
export const MAX_PARTS = 12;
/** Parts written per batch, so one write stays well under Firestore's 10 MiB request limit. */
const PARTS_PER_BATCH = 6;

const PREFIX = 'attachments:';
const keyOf = (id: string) => PREFIX + id;

/** An attachment as the cloud describes it (its contents are in the parts). */
export interface AttachmentMeta extends SyncDoc {
  taskId: string;
  listId: string;
  /** The list's owner, like a task's ownerId: their query finds it. */
  ownerId: string;
  name: string;
  type: string;
  size: number;
  width?: number;
  height?: number;
  createdAt: number;
  /** When its contents last changed: the parts carry the same value, so a half-written set is noticed. */
  dataAt: number;
  parts: number;
  updatedBy?: string | null;
}

export interface AttachmentContent {
  data: ArrayBuffer;
  ink?: InkDoc;
}

/** Our own query (attachments of my lists), or the attachments of one list someone shared with me. */
export type AttachmentSource = 'own' | `list:${string}`;

export interface AttachmentHandlers {
  /** `trusted` is false while the answer only comes from a cache, when a missing item proves nothing. */
  onData(source: AttachmentSource, metas: AttachmentMeta[], trusted: boolean): void;
  /** That source has stopped (its query was refused, or failed). */
  onError(source: AttachmentSource, e: unknown): void;
}

export interface AttachmentWatch {
  stop(): void;
  /** Follow the attachments of exactly these lists (lists other people own). */
  watchLists(listIds: string[]): void;
}

export interface AttachmentRemote {
  listen(uid: string, handlers: AttachmentHandlers): Promise<AttachmentWatch>;
  /** The parts of an attachment, in order; null when they are not all there (yet) for its `dataAt`. */
  fetchParts(meta: AttachmentMeta): Promise<string[] | null>;
  /**
   * Save the description, and the contents when `parts` is given. `oldParts`: how many parts
   * the cloud had, so extra old ones are removed. Resolves when the cloud has confirmed it.
   */
  save(meta: AttachmentMeta, parts: string[] | null, oldParts: number): Promise<void>;
  remove(id: string, parts: number): Promise<void>;
}

// ---- contents <-> parts ------------------------------------------------------------------

export function encodeContent(c: AttachmentContent): string[] {
  const payload = JSON.stringify({ d: bufferToBase64(c.data), ...(c.ink ? { ink: c.ink } : {}) });
  const parts: string[] = [];
  for (let i = 0; i < payload.length; i += PART_CHARS) parts.push(payload.slice(i, i + PART_CHARS));
  return parts;
}

export function decodeContent(parts: string[]): AttachmentContent | null {
  try {
    const o = JSON.parse(parts.join('')) as { d?: unknown; ink?: unknown };
    if (typeof o?.d !== 'string') return null;
    return { data: base64ToBuffer(o.d), ...(isInkDoc(o.ink) ? { ink: o.ink } : {}) };
  } catch {
    return null;
  }
}

export const partId = (id: string, i: number) => `${id}_${i}`;

// ---- status, for the attachments section of the task editor --------------------------------

export interface AttachmentSyncStatus {
  on: boolean;
  /** The cloud refused attachments: the security rules that allow them are not published yet. */
  refused: boolean;
  /** What was refused: reading them (this device can't get them) or saving one from here. */
  refusedWhat: 'read' | 'save' | null;
  /** Attachments here the cloud has not confirmed yet. */
  pending: number;
  /** Attachments that could not be sent because they are too big. */
  tooBig: string[];
}

const OFF: AttachmentSyncStatus = { on: false, refused: false, refusedWhat: null, pending: 0, tooBig: [] };
export const attachmentSyncStatus = createStore<AttachmentSyncStatus>(OFF);

export function useAttachmentSyncStatus(): AttachmentSyncStatus {
  return useStore(attachmentSyncStatus);
}

/** Will this attachment be copied to the cloud (if its list is a Cloud list)? */
export function syncsToCloud(a: Pick<Attachment, 'size'>): boolean {
  return a.size <= MAX_SYNC_BYTES;
}

export const SYNC_LIMIT_TEXT = formatSize(MAX_SYNC_BYTES);

const isRefusal = (e: unknown) => String((e as { code?: string })?.code ?? '').includes('permission-denied');

// ---- the engine ----------------------------------------------------------------------------

export interface AttachmentEngine {
  stop(): void;
  /** How many attachment changes here the cloud has not confirmed yet. */
  unsynced(): Promise<number>;
  /** Resolves true once everything is confirmed, false if `ms` ran out first. */
  flush(ms: number): Promise<boolean>;
}

/** What planSync sees of a local attachment. */
type LocalDoc = SyncDoc & { taskId: string; listId: string };

export function startAttachmentEngine(remote: AttachmentRemote, uid: string, opts: { listRetryMs?: number } = {}): AttachmentEngine {
  const answers = new Map<AttachmentSource, Map<string, AttachmentMeta>>();
  const trusted = new Set<AttachmentSource>();
  /** Lists other people own (and shared with me) whose attachments we follow. */
  let sharedLists: string[] = [];
  /**
   * Shared lists whose query was refused: left alone (nothing pulled, pushed or deleted for them)
   * and asked again shortly. Refused because the rules were not published yet, or because I was
   * just removed from the list (it then leaves this phone with the list sync).
   */
  const failedLists = new Set<string>();
  let listRetry: ReturnType<typeof setTimeout> | undefined;
  const FIRST_LIST_RETRY = opts.listRetryMs ?? 30_000;
  let listRetryDelay = FIRST_LIST_RETRY;
  let watch: AttachmentWatch | null = null;
  /** key → `updatedAt` being sent (-1: being deleted), until the cloud confirms. */
  const inFlight = new Map<string, number>();
  /** Contents that were not all in the cloud yet: id → when to try again. */
  const notReady = new Map<string, number>();
  const tooBig = new Set<string>();
  let sending: Promise<void> = Promise.resolve();
  let stopped = false;
  let running = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let relisten: ReturnType<typeof setTimeout> | undefined;
  let blockedUntil = 0;
  /** The cloud refused our query (reading), or our last save or removal (saving). Each clears when that works again. */
  let readRefused = false;
  let saveRefused = false;
  const FIRST_RETRY = 15_000;
  let listenDelay = FIRST_RETRY;
  /** Bumped each time we start listening again, so answers from a stopped listener are ignored. */
  let listenGen = 0;

  const sources = (): AttachmentSource[] => ['own', ...sharedLists.filter((id) => !failedLists.has(id)).map((id) => `list:${id}` as const)];
  const loaded = () => sources().every((s) => answers.has(s));
  const allTrusted = () => sources().every((s) => trusted.has(s));

  function merged(): Map<string, AttachmentMeta> {
    const out = new Map<string, AttachmentMeta>();
    for (const s of sources()) for (const [id, m] of answers.get(s) ?? []) out.set(id, m);
    return out;
  }

  const publish = () => {
    if (stopped) return;
    attachmentSyncStatus.set({
      on: true,
      refused: readRefused || saveRefused,
      refusedWhat: readRefused ? 'read' : saveRefused ? 'save' : null,
      pending: inFlight.size,
      tooBig: [...tooBig],
    });
  };

  const schedule = (delay = 400) => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(() => void run(), delay);
  };

  /** Ask again for the shared lists that were refused. */
  function retryFailedLists() {
    clearTimeout(listRetry);
    if (stopped || !failedLists.size) return;
    failedLists.clear();
    watch?.watchLists(sharedLists);
    schedule(100);
  }

  /** Follow the attachments of the lists shared with me that this phone has. */
  function followLists(lists: List[]) {
    const next = lists
      .filter((l) => locationOf(l) === 'shared')
      .map((l) => l.id)
      .sort();
    if (next.length === sharedLists.length && next.every((id, i) => id === sharedLists[i])) return;
    sharedLists = next;
    failedLists.clear(); // the lists changed: give refused ones another go
    const live = new Set(sources());
    for (const s of [...answers.keys()]) if (!live.has(s)) answers.delete(s);
    for (const s of [...trusted]) if (!live.has(s)) trusted.delete(s);
    watch?.watchLists(sharedLists);
  }

  interface Planned {
    plan: ReturnType<typeof planSync>;
    local: Map<string, LocalDoc>;
    remoteNow: Map<string, AttachmentMeta>;
    tasks: Map<string, Task>;
    lists: Map<string, List>;
  }

  async function makePlan(): Promise<Planned> {
    const [refs, listRows, shadowRows, listShadows] = await Promise.all([
      attachmentRefs(),
      db.lists.toArray(),
      db.syncShadow.where('key').startsWith(PREFIX).toArray(),
      db.syncShadow.where('key').startsWith('lists:').primaryKeys(),
    ]);
    /** My lists the cloud has confirmed (the security rules check the list exists before taking an attachment). */
    const listsInCloud = new Set((listShadows as string[]).map((k) => k.slice('lists:'.length)));
    followLists(listRows);
    const remoteNow = merged();
    const taskIds = [...new Set([...refs.map((r) => r.taskId), ...[...remoteNow.values()].map((m) => m.taskId)])];
    const taskRows = await db.tasks.bulkGet(taskIds);
    const tasks = new Map<string, Task>();
    taskRows.forEach((t) => t && tasks.set(t.id, t));
    const lists = new Map(listRows.map((l) => [l.id, l]));

    const local = new Map<string, LocalDoc>();
    const outOfScope = new Set<string>();
    /**
     * Not planned at all this round: attachments of shared lists whose query failed, and of my
     * new Cloud lists that have not reached the cloud yet (they go once the list has).
     */
    const skip = new Set<string>();
    for (const r of refs) {
      const task = tasks.get(r.taskId);
      const list = task ? lists.get(task.listId) : undefined;
      const notYet = !!list && locationOf(list) === 'cloud' && !listsInCloud.has(list.id);
      if (list && (failedLists.has(list.id) || notYet)) skip.add(r.id);
      else if (list && locationOf(list) !== 'local' && r.size <= MAX_SYNC_BYTES) {
        local.set(r.id, { id: r.id, updatedAt: r.updatedAt, taskId: r.taskId, listId: list.id });
      } else outOfScope.add(r.id);
    }
    const shadow = new Map<string, number>();
    for (const row of shadowRows) {
      const id = row.key.slice(PREFIX.length);
      if (!skip.has(id)) shadow.set(id, row.at);
    }
    const plan = planSync({
      local,
      outOfScope,
      remote: remoteNow,
      shadow,
      remoteTrusted: allTrusted(),
      // An attachment follows its list (where it is now on this phone, else where the cloud has it):
      // changeable unless the list is view-only here. With the list gone from this phone, only ours to delete if the list was ours.
      canWrite: (l, r) => {
        const listId = String((l as LocalDoc | undefined)?.listId ?? r?.listId);
        const list = lists.get(listId);
        if (list) return list.access !== 'view';
        return r !== undefined && r.ownerId === uid;
      },
    });
    return { plan, local, remoteNow, tasks, lists };
  }

  /** Bring the cloud's copies here: descriptions at once, contents one by one. */
  async function pull(p: Planned) {
    for (const r of p.plan.pull as AttachmentMeta[]) {
      if (stopped) return;
      const task = p.tasks.get(r.taskId);
      const list = task ? p.lists.get(task.listId) : undefined;
      // Its task has not arrived yet (or is not in a Cloud list here): next round.
      if (!task || !list || locationOf(list) === 'local') continue;
      const planned = p.local.get(r.id)?.updatedAt;
      const existing = await db.attachments.get(r.id);
      if ((existing?.updatedAt ?? undefined) !== planned) continue; // changed here meanwhile
      let content: AttachmentContent | null = null;
      if (!existing || existing.dataAt !== r.dataAt) {
        if ((notReady.get(r.id) ?? 0) > Date.now()) continue;
        const parts = await remote.fetchParts(r).catch(() => null);
        content = parts ? decodeContent(parts) : null;
        if (!content) {
          // Still being written, or cut short: try again in a little while.
          notReady.set(r.id, Date.now() + 15_000);
          schedule(15_500);
          continue;
        }
        notReady.delete(r.id);
      }
      if (stopped) return;
      await db.transaction('rw', db.attachments, db.syncShadow, async () => {
        const now = await db.attachments.get(r.id);
        if ((now?.updatedAt ?? undefined) !== planned) return;
        const base = content ?? (now ? { data: now.data, ...(now.ink ? { ink: now.ink } : {}) } : null);
        if (!base) return;
        const row: Attachment = {
          id: r.id,
          taskId: r.taskId,
          name: r.name || 'attachment',
          type: r.type || '',
          size: base.data.byteLength,
          data: base.data,
          ...(r.width && r.height ? { width: r.width, height: r.height } : {}),
          ...(base.ink ? { ink: base.ink } : {}),
          createdAt: r.createdAt || r.updatedAt,
          updatedAt: r.updatedAt,
          dataAt: r.dataAt,
        };
        await db.attachments.put(row);
        await db.syncShadow.put({ key: keyOf(r.id), at: r.updatedAt });
      });
    }
  }

  /** Deletions and bookkeeping here. */
  async function applyLocal(p: Planned) {
    const { localDelete, settled, forget } = p.plan;
    if (!localDelete.length && !settled.size && !forget.length) return;
    await db.transaction('rw', db.attachments, db.syncShadow, async () => {
      const rows = await db.attachments.bulkGet(localDelete);
      // Edited here since the plan was made: leave it (and its shadow) for the next round.
      const ok = localDelete.filter((id, i) => rows[i]?.updatedAt === p.local.get(id)?.updatedAt);
      const edited = new Set(localDelete.filter((id) => !ok.includes(id)));
      await db.attachments.bulkDelete(ok);
      if (settled.size) await db.syncShadow.bulkPut([...settled].map(([id, at]) => ({ key: keyOf(id), at })));
      const drop = [...ok, ...forget.filter((id) => !edited.has(id))].map(keyOf);
      if (drop.length) await db.syncShadow.bulkDelete(drop);
    });
  }

  function refusedNow(e: unknown) {
    if (isRefusal(e)) saveRefused = true;
    blockedUntil = Date.now() + 30_000; // do not hammer a refusal; try again shortly
    schedule(31_000);
  }

  function send(p: Planned) {
    if (Date.now() < blockedUntil) return;
    for (const L of p.plan.push as LocalDoc[]) {
      const key = keyOf(L.id);
      if (inFlight.get(key) === L.updatedAt || tooBig.has(L.id)) continue;
      inFlight.set(key, L.updatedAt);
      const job = async () => {
        if (stopped) return;
        try {
          const row = await db.attachments.get(L.id);
          if (!row || row.updatedAt !== L.updatedAt) return; // changed again: the next round sends it
          const list = p.lists.get(L.listId);
          const owner = list?.ownerId ?? uid;
          const R = p.remoteNow.get(L.id);
          // The contents go up when they changed, or when it moved to another list (the parts carry the list, for the rules).
          const withContent = !R || R.dataAt !== row.dataAt || R.listId !== L.listId || R.ownerId !== owner || !R.parts;
          const parts = withContent ? encodeContent({ data: row.data, ...(row.ink ? { ink: row.ink } : {}) }) : null;
          if (parts && parts.length > MAX_PARTS) {
            tooBig.add(L.id);
            return;
          }
          const meta: AttachmentMeta = {
            id: row.id,
            taskId: row.taskId,
            listId: L.listId,
            ownerId: owner,
            name: row.name,
            type: row.type,
            size: row.size,
            ...(row.width && row.height ? { width: row.width, height: row.height } : {}),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            dataAt: row.dataAt,
            parts: parts ? parts.length : (R?.parts ?? 0),
            updatedBy: uid,
          };
          await remote.save(meta, parts, R?.parts ?? 0);
          if (stopped) return;
          await db.syncShadow.put({ key, at: row.updatedAt });
          saveRefused = false;
        } catch (e) {
          refusedNow(e);
        } finally {
          inFlight.delete(key);
          publish();
        }
      };
      sending = sending.then(job, job);
    }
    for (const id of p.plan.remoteDelete) {
      const key = keyOf(id);
      if (inFlight.get(key) === -1) continue;
      inFlight.set(key, -1);
      const parts = p.remoteNow.get(id)?.parts ?? 0;
      const job = async () => {
        if (stopped) return;
        try {
          await remote.remove(id, parts);
          saveRefused = false;
          if (!stopped) await db.syncShadow.delete(key);
        } catch (e) {
          refusedNow(e);
        } finally {
          inFlight.delete(key);
          publish();
        }
      };
      sending = sending.then(job, job);
    }
    publish();
  }

  async function reconcile() {
    const p = await makePlan();
    if (!loaded() || stopped) return;
    await applyLocal(p);
    send(p);
    await pull(p);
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
      schedule(10_000);
    } finally {
      running = false;
    }
  }

  function listen() {
    const gen = ++listenGen;
    const current = () => !stopped && gen === listenGen;
    void remote
      .listen(uid, {
        onData(source, metas, isTrusted) {
          if (!current()) return;
          answers.set(source, new Map(metas.map((m) => [m.id, m])));
          if (isTrusted) trusted.add(source);
          if (source === 'own') {
            // The cloud answered our query: reading is allowed (again). If it had refused before (rules
            // not published yet), the shared lists it refused then are worth asking again now.
            listenDelay = FIRST_RETRY;
            if (readRefused) retryFailedLists();
            readRefused = false;
          } else {
            listRetryDelay = FIRST_LIST_RETRY;
          }
          publish();
          schedule(100);
        },
        onError(source, e) {
          if (!current()) return;
          answers.delete(source);
          trusted.delete(source);
          if (source !== 'own') {
            // That list's attachments can't be read: leave them alone for now, and ask again soon.
            failedLists.add(source.slice('list:'.length));
            clearTimeout(listRetry);
            listRetry = setTimeout(retryFailedLists, listRetryDelay);
            listRetryDelay = Math.min(listRetryDelay * 2, 5 * 60_000);
            schedule(100);
            return;
          }
          // Our own query stopped: start again soon (the rules may be published in the meantime; Firebase
          // can take a few minutes to apply new rules).
          if (isRefusal(e)) readRefused = true;
          publish();
          listenGen++;
          watch?.stop();
          watch = null;
          answers.clear();
          trusted.clear();
          clearTimeout(relisten);
          relisten = setTimeout(listen, listenDelay);
          listenDelay = Math.min(listenDelay * 2, 2 * 60_000);
        },
      })
      .then((w) => {
        if (!current()) {
          w.stop();
          return;
        }
        watch = w;
        w.watchLists(sharedLists.filter((id) => !failedLists.has(id)));
      })
      .catch(() => {
        if (!current()) return;
        clearTimeout(relisten);
        relisten = setTimeout(listen, listenDelay);
      });
  }

  listen();

  // Coming back to the app (or the browser tab) while refused: ask again now rather than wait.
  const onVisible = () => {
    if (stopped || typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    if (readRefused && watch === null) {
      clearTimeout(relisten);
      listen();
    }
    if (failedLists.size) retryFailedLists();
    if (saveRefused) {
      blockedUntil = 0;
      schedule(200);
    }
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);

  // This phone's own changes: attachments added, changed or removed, tasks arriving or moving, lists moving.
  const watching = liveQuery(() =>
    Promise.all([
      db.attachments.orderBy('[taskId+updatedAt+size]').keys(),
      db.tasks.toCollection().primaryKeys(),
      db.lists.toArray(),
      // A new Cloud list confirmed by the cloud: its attachments can go now.
      db.syncShadow.where('key').startsWith('lists:').primaryKeys(),
    ]),
  ).subscribe({ next: () => schedule(500), error: () => undefined });

  publish();

  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(relisten);
      clearTimeout(listRetry);
      watching.unsubscribe();
      watch?.stop();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
      attachmentSyncStatus.set(OFF);
    },

    async unsynced() {
      if (!loaded()) return 0;
      const { plan } = await makePlan();
      return plan.push.filter((d) => !tooBig.has(d.id)).length + plan.remoteDelete.length;
    },

    async flush(ms) {
      const end = Date.now() + ms;
      while (!stopped && Date.now() < end) {
        blockedUntil = 0;
        await run();
        await sending;
        if (inFlight.size === 0 && (await this.unsynced()) === 0) return true;
        await new Promise((r) => setTimeout(r, 250));
      }
      return false;
    },
  };
}

// ---- Firestore -----------------------------------------------------------------------------

function toMeta(id: string, data: Record<string, unknown>): AttachmentMeta {
  return {
    ...data,
    id,
    taskId: String(data.taskId ?? ''),
    listId: String(data.listId ?? ''),
    ownerId: String(data.ownerId ?? ''),
    name: String(data.name ?? ''),
    type: String(data.type ?? ''),
    size: Number(data.size) || 0,
    createdAt: Number(data.createdAt) || 0,
    updatedAt: Number(data.updatedAt) || 0,
    dataAt: Number(data.dataAt) || 0,
    parts: Number(data.parts) || 0,
  };
}

export const firestoreAttachments: AttachmentRemote = {
  async listen(uid, handlers) {
    const { db: fs, fsMod } = await getFirebase();
    const col = fsMod.collection(fs, 'attachments');
    const lists = new Map<string, () => void>();
    const follow = (source: AttachmentSource, q: ReturnType<typeof fsMod.query>, onStop?: () => void) =>
      fsMod.onSnapshot(
        q,
        (snap) => handlers.onData(source, snap.docs.map((d) => toMeta(d.id, d.data() as Record<string, unknown>)), !snap.metadata.fromCache),
        (e) => {
          onStop?.();
          handlers.onError(source, e);
        },
      );
    const own = follow('own', fsMod.query(col, fsMod.where('ownerId', '==', uid)));
    return {
      stop() {
        own();
        for (const stop of lists.values()) stop();
        lists.clear();
      },
      watchLists(listIds) {
        const wanted = new Set(listIds);
        for (const [id, stop] of lists) {
          if (!wanted.has(id)) {
            stop();
            lists.delete(id);
          }
        }
        for (const id of wanted) {
          if (lists.has(id)) continue;
          lists.set(id, follow(`list:${id}`, fsMod.query(col, fsMod.where('listId', '==', id)), () => lists.delete(id)));
        }
      },
    };
  },

  async fetchParts(meta) {
    const { db: fs, fsMod } = await getFirebase();
    const snaps = await Promise.all(Array.from({ length: meta.parts }, (_, i) => fsMod.getDoc(fsMod.doc(fs, 'attachmentParts', partId(meta.id, i)))));
    const parts: string[] = [];
    for (const s of snaps) {
      const d = s.exists() ? (s.data() as Record<string, unknown>) : null;
      if (!d || d.dataAt !== meta.dataAt || typeof d.part !== 'string') return null;
      parts.push(d.part);
    }
    return parts;
  },

  async save(meta, parts, oldParts) {
    const { db: fs, fsMod } = await getFirebase();
    const partRef = (i: number) => fsMod.doc(fs, 'attachmentParts', partId(meta.id, i));
    const partDoc = (i: number, part: string) => ({ attachmentId: meta.id, i, listId: meta.listId, ownerId: meta.ownerId, dataAt: meta.dataAt, part });
    const all = parts ?? [];
    // All but the last few parts go first; the description goes with the last ones, so nobody
    // sees a new description before its parts are all there.
    const lastStart = Math.max(0, all.length - PARTS_PER_BATCH);
    for (let i = 0; i < lastStart; i += PARTS_PER_BATCH) {
      const batch = fsMod.writeBatch(fs);
      for (let j = i; j < Math.min(i + PARTS_PER_BATCH, lastStart); j++) batch.set(partRef(j), partDoc(j, all[j]));
      await batch.commit();
    }
    const batch = fsMod.writeBatch(fs);
    for (let j = lastStart; j < all.length; j++) batch.set(partRef(j), partDoc(j, all[j]));
    batch.set(fsMod.doc(fs, 'attachments', meta.id), meta);
    if (parts) for (let j = parts.length; j < oldParts; j++) batch.delete(partRef(j));
    await batch.commit();
  },

  async remove(id, parts) {
    const { db: fs, fsMod } = await getFirebase();
    const batch = fsMod.writeBatch(fs);
    batch.delete(fsMod.doc(fs, 'attachments', id));
    for (let i = 0; i < parts; i++) batch.delete(fsMod.doc(fs, 'attachmentParts', partId(id, i)));
    await batch.commit();
  },
};

// ---- the running engine ----------------------------------------------------------------------

let engine: AttachmentEngine | null = null;

export function startAttachmentSync(uid: string, remote: AttachmentRemote = firestoreAttachments): void {
  engine?.stop();
  engine = startAttachmentEngine(remote, uid);
}

export function stopAttachmentSync(): void {
  engine?.stop();
  engine = null;
}

export function attachmentsUnsynced(): Promise<number> {
  return engine ? engine.unsynced() : Promise.resolve(0);
}

export function flushAttachments(ms = 6000): Promise<boolean> {
  return engine ? engine.flush(ms) : Promise.resolve(true);
}
