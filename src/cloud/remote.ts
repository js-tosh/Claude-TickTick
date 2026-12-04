/**
 * The cloud side of sync: three Firestore collections (folders, lists, tasks),
 * each document holding one item.
 *
 *  - Folders and lists carry `ownerId`, `people` (who they are shared with, by account id) and
 *    `memberIds` (the owner and those people, so one query finds everything a person can see).
 *  - A task carries `ownerId` of its list's owner and follows its list: whoever can read or edit
 *    the list can read or edit the task.
 *
 * The security rules (firestore.rules) enforce all of it; nothing here is trusted by the server.
 */
import { getFirebase } from './firebase';
import type { SyncDoc } from './syncPlan';

export type Kind = 'folders' | 'lists' | 'tasks';
/** Folders and lists first, so a task never arrives before the list it is in. */
export const KINDS: Kind[] = ['folders', 'lists', 'tasks'];

/** Where a batch of documents came from: our own query, or the tasks of one shared list. */
export type Source = 'own' | 'member' | `list:${string}`;

export interface RemoteHandlers {
  /**
   * A fresh answer from one source. `trusted` is false while the answer only comes from a local
   * cache (e.g. offline), when a missing item proves nothing.
   */
  onData(kind: Kind, source: Source, docs: SyncDoc[], trusted: boolean): void;
  onError(e: unknown): void;
}

export interface RemoteWatch {
  stop(): void;
  /** Follow the tasks of exactly these lists (lists owned by other people); the rest are dropped. */
  watchSharedLists(listIds: string[]): void;
}

export interface RemoteStore {
  /** Follow everything the account can see. Folders and lists: what it owns, and what is shared with it. */
  listen(uid: string, handlers: RemoteHandlers): Promise<RemoteWatch>;
  /**
   * Write, delete and leave in one go; resolves when the cloud has confirmed it (never, while offline).
   * `leave` removes this account from the people someone else's items are shared with.
   */
  commit(uid: string, kind: Kind, set: SyncDoc[], del: string[], leave: string[]): Promise<void>;
}

/** Firestore allows 500 operations per batch. */
export const MAX_BATCH = 400;

export const firestoreRemote: RemoteStore = {
  async listen(uid, handlers) {
    const { db, fsMod } = await getFirebase();
    const stops: (() => void)[] = [];
    const sharedStops = new Map<string, () => void>();

    const follow = (kind: Kind, source: Source, q: ReturnType<typeof fsMod.query>) =>
      fsMod.onSnapshot(
        q,
        (snap) => {
          const docs = snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return { ...data, id: d.id, updatedAt: Number(data.updatedAt) || 0 } as SyncDoc;
          });
          handlers.onData(kind, source, docs, !snap.metadata.fromCache);
        },
        handlers.onError,
      );

    for (const kind of ['folders', 'lists'] as const) {
      const col = fsMod.collection(db, kind);
      // Own items by owner (this also finds ones saved before sharing existed), shared ones by membership.
      stops.push(follow(kind, 'own', fsMod.query(col, fsMod.where('ownerId', '==', uid))));
      stops.push(follow(kind, 'member', fsMod.query(col, fsMod.where('memberIds', 'array-contains', uid))));
    }
    stops.push(follow('tasks', 'own', fsMod.query(fsMod.collection(db, 'tasks'), fsMod.where('ownerId', '==', uid))));

    return {
      stop() {
        for (const stop of stops) stop();
        for (const stop of sharedStops.values()) stop();
        sharedStops.clear();
      },
      watchSharedLists(listIds) {
        const wanted = new Set(listIds);
        for (const [id, stop] of sharedStops) {
          if (!wanted.has(id)) {
            stop();
            sharedStops.delete(id);
          }
        }
        for (const id of wanted) {
          if (sharedStops.has(id)) continue;
          sharedStops.set(id, follow('tasks', `list:${id}`, fsMod.query(fsMod.collection(db, 'tasks'), fsMod.where('listId', '==', id))));
        }
      },
    };
  },

  async commit(uid, kind, set, del, leave) {
    const { db, fsMod } = await getFirebase();
    const batch = fsMod.writeBatch(db);
    for (const d of set) batch.set(fsMod.doc(db, kind, d.id), d);
    for (const id of del) batch.delete(fsMod.doc(db, kind, id));
    for (const id of leave) {
      batch.update(fsMod.doc(db, kind, id), {
        [`people.${uid}`]: fsMod.deleteField(),
        memberIds: fsMod.arrayRemove(uid),
        updatedAt: Date.now(),
      });
    }
    await batch.commit();
  },
};
