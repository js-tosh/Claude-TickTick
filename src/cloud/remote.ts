/**
 * The cloud side of sync: three Firestore collections (folders, lists, tasks),
 * each document holding one item plus `ownerId`, the account it belongs to.
 * The security rules (firestore.rules) only let that account read and write them.
 */
import { getFirebase } from './firebase';
import type { SyncDoc } from './syncPlan';

export type Kind = 'folders' | 'lists' | 'tasks';
/** Folders and lists first, so a task never arrives before the list it is in. */
export const KINDS: Kind[] = ['folders', 'lists', 'tasks'];

export interface RemoteStore {
  /**
   * Follow the account's items. `trusted` is false while the answer only comes from a
   * local cache (e.g. offline), when a missing item proves nothing.
   */
  listen(uid: string, onData: (kind: Kind, docs: SyncDoc[], trusted: boolean) => void, onError: (e: unknown) => void): Promise<() => void>;
  /** Write and delete in one go; resolves when the cloud has confirmed it (never, while offline). */
  commit(uid: string, kind: Kind, set: SyncDoc[], del: string[]): Promise<void>;
}

/** Firestore allows 500 operations per batch. */
export const MAX_BATCH = 400;

export const firestoreRemote: RemoteStore = {
  async listen(uid, onData, onError) {
    const { db, fsMod } = await getFirebase();
    const stops = KINDS.map((kind) =>
      fsMod.onSnapshot(
        fsMod.query(fsMod.collection(db, kind), fsMod.where('ownerId', '==', uid)),
        (snap) => {
          const docs = snap.docs.map((d) => {
            const { ownerId: _owner, ...rest } = d.data() as Record<string, unknown>;
            void _owner;
            return { ...rest, id: d.id, updatedAt: Number(rest.updatedAt) || 0 } as SyncDoc;
          });
          onData(kind, docs, !snap.metadata.fromCache);
        },
        onError,
      ),
    );
    return () => stops.forEach((stop) => stop());
  },

  async commit(uid, kind, set, del) {
    const { db, fsMod } = await getFirebase();
    const batch = fsMod.writeBatch(db);
    for (const d of set) batch.set(fsMod.doc(db, kind, d.id), { ...d, ownerId: uid });
    for (const id of del) batch.delete(fsMod.doc(db, kind, id));
    await batch.commit();
  },
};
