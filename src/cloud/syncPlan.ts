/**
 * Deciding what to copy where, for one kind of item (folders, lists or tasks).
 * Pure, so it can be tested without a database or a network.
 *
 * Each device keeps its own copy, and for each item a "shadow": the `updatedAt`
 * both sides had when they last agreed. From the two current copies and the
 * shadow we can tell what happened since:
 *
 *   changed here only → send it        changed there only → take it
 *   changed on both   → the later `updatedAt` wins
 *   gone here, still there, shadow    → deleted here: delete it there
 *   there gone, still here, shadow    → deleted there: delete it here
 *   (no shadow means it was never in sync: new here → send, new there → take)
 *
 * Some items are not this device's to change: a list someone else owns, and the
 * tasks of a list shared view-only. For those the cloud copy is the truth: edits
 * made here are replaced by it, and deleting one here means "leave", never "delete".
 */
export interface SyncDoc {
  id: string;
  updatedAt: number;
  [field: string]: unknown;
}

export interface PlanInput {
  /** This device's items that belong in the cloud. */
  local: Map<string, SyncDoc>;
  /** Items this device has that are not cloud items (moved back to local): never copied down. */
  outOfScope: Set<string>;
  /** The cloud's copies. */
  remote: Map<string, SyncDoc>;
  /** id → the `updatedAt` at the last sync. */
  shadow: Map<string, number>;
  /**
   * The cloud has answered for real (not just from a cache). Until then a missing
   * item proves nothing, so nothing is deleted here because the cloud lacks it.
   */
  remoteTrusted: boolean;
  /** May this device change the cloud copy? Default yes. */
  canWrite?: (local: SyncDoc | undefined, remote: SyncDoc | undefined) => boolean;
  /** Is the cloud copy in an older format that should be rewritten? */
  stale?: (remote: SyncDoc) => boolean;
  /**
   * What deleting here means for an item that is not ours to change: true = leave it
   * (someone else's list or folder), false = bring it back (tasks of a view-only list).
   */
  leaveWhenRemoved?: boolean;
}

export interface Plan {
  /** Local copies to write to the cloud. */
  push: SyncDoc[];
  /** Ids to delete from the cloud. */
  remoteDelete: string[];
  /** Ids to stop sharing with this account (someone else's items deleted here). */
  leave: string[];
  /** Cloud copies to write here. */
  pull: SyncDoc[];
  /** Ids to delete here. */
  localDelete: string[];
  /** Ids that are now in sync at this `updatedAt` (nothing to copy). */
  settled: Map<string, number>;
  /** Ids with nothing left anywhere: forget their shadow. */
  forget: string[];
}

export function planSync(input: PlanInput): Plan {
  const { local, outOfScope, remote, shadow, remoteTrusted, canWrite = () => true, stale, leaveWhenRemoved = false } = input;
  const plan: Plan = { push: [], remoteDelete: [], leave: [], pull: [], localDelete: [], settled: new Map(), forget: [] };
  const ids = new Set<string>([...local.keys(), ...remote.keys(), ...shadow.keys()]);

  for (const id of ids) {
    const L = local.get(id);
    const R = remote.get(id);
    const S = shadow.get(id);
    const writable = L || R ? canWrite(L, R) : true; // nothing to ask about when only the shadow remains

    if (L && R) {
      if (!writable) {
        // Not ours to change: the cloud's copy is the truth, so a local edit is replaced.
        if (L.updatedAt !== R.updatedAt) plan.pull.push(R);
        else if (S !== R.updatedAt) plan.settled.set(id, R.updatedAt);
      } else if (S === undefined) {
        // Never in sync (e.g. restored from a backup): the newer copy wins.
        if (L.updatedAt > R.updatedAt) plan.push.push(L);
        else if (R.updatedAt > L.updatedAt) plan.pull.push(R);
        else plan.settled.set(id, L.updatedAt);
      } else {
        // "Changed" means different from the last agreed value, not "newer": a phone whose
        // clock runs a little behind must still send its edits.
        const here = L.updatedAt !== S;
        const there = R.updatedAt !== S;
        if (here && there) {
          // Both sides edited it: the later edit wins (this device on a tie).
          if (L.updatedAt >= R.updatedAt) plan.push.push(L);
          else plan.pull.push(R);
        } else if (here) plan.push.push(L);
        else if (there) plan.pull.push(R);
        else if (stale?.(R)) plan.push.push(L); // unchanged, but stored in an older format: rewrite it
      }
    } else if (L) {
      // Not in the cloud (any more).
      if (!writable) {
        // Not ours to add. If the cloud has really answered, it is gone from there: take it away here too.
        if (remoteTrusted) {
          plan.localDelete.push(id);
          plan.forget.push(id);
        }
      } else if (S === undefined || L.updatedAt !== S) plan.push.push(L); // new here, or edited after it vanished: keep it
      else if (remoteTrusted) {
        plan.localDelete.push(id); // deleted elsewhere
        plan.forget.push(id);
      }
    } else if (R) {
      if (S !== undefined) {
        // Deleted here, or moved back to local.
        if (writable) plan.remoteDelete.push(id);
        else if (leaveWhenRemoved) plan.leave.push(id);
        else plan.pull.push(R);
      } else if (!outOfScope.has(id)) plan.pull.push(R); // new elsewhere
    } else if (S !== undefined) {
      plan.forget.push(id); // gone on both sides
    }
  }
  return guardWipe(plan, local, remote, remoteTrusted, canWrite);
}

/**
 * If the cloud suddenly has nothing at all while this device has several items
 * it believed were synced, the cloud was probably emptied or reset, not edited
 * by hand. Send our copies back rather than delete them here.
 */
function guardWipe(
  plan: Plan,
  local: Map<string, SyncDoc>,
  remote: Map<string, SyncDoc>,
  trusted: boolean,
  canWrite: (local: SyncDoc | undefined, remote: SyncDoc | undefined) => boolean,
): Plan {
  if (!trusted || remote.size > 0) return plan;
  // Only items that are ours to send: someone else's list vanishing means they stopped sharing it.
  const ours = plan.localDelete.filter((id) => canWrite(local.get(id), undefined));
  if (ours.length < 3) return plan;
  const keep = new Set(ours);
  for (const id of ours) {
    const doc = local.get(id);
    if (doc) plan.push.push(doc);
  }
  plan.localDelete = plan.localDelete.filter((id) => !keep.has(id));
  plan.forget = plan.forget.filter((id) => !keep.has(id));
  return plan;
}
