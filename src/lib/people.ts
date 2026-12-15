/**
 * People on shared lists: who they are, who can be given a task, whose phone
 * rings for a reminder, and which assignments are new to me.
 */
import { sharedWith, type List, type Role, type Task } from '../db/types';

/** The signed-in account. */
export interface Me {
  uid: string;
  name: string | null;
  email: string | null;
}

export interface Member {
  uid: string;
  name: string;
  email: string | null;
  me: boolean;
  role: Role | 'owner';
}

/** Everyone on a list: its owner first, then the people it is shared with. Empty when nobody else is on it. */
export function membersOf(list: List | undefined, me: Me | null): Member[] {
  if (!list || !me || !sharedWith(list)) return [];
  const ownerId = list.access ? list.ownerId : (list.ownerId ?? me.uid);
  const out: Member[] = [];
  if (ownerId) {
    const mine = ownerId === me.uid;
    out.push({
      uid: ownerId,
      name: (mine ? (me.name ?? me.email) : (list.ownerName ?? list.ownerEmail)) || 'Owner',
      email: mine ? me.email : (list.ownerEmail ?? null),
      me: mine,
      role: 'owner',
    });
  }
  for (const [uid, p] of Object.entries(list.people ?? {})) {
    if (uid === ownerId) continue;
    const mine = uid === me.uid;
    out.push({ uid, name: (mine ? (me.name ?? p.name ?? p.email) : p.name || p.email) || 'Someone', email: p.email, me: mine, role: p.role });
  }
  return out;
}

/** Who a task can be given to: the owner and the people who may change the list (not view-only ones). */
export function assignable(list: List | undefined, me: Me | null): Member[] {
  return membersOf(list, me).filter((m) => m.role !== 'view');
}

/** "Lucía" from "Lucía Santana" or "lucia@x.com". */
export function firstName(name: string): string {
  const n = name.trim();
  return (n.includes('@') ? n.split('@')[0] : n.split(/\s+/)[0]) || n;
}

/** The name of someone on the list (for "assigned to" and "assigned by"); null if they are not on it. */
export function nameOn(list: List | undefined, uid: string | null | undefined, me: Me | null): string | null {
  if (!uid) return null;
  if (me && uid === me.uid) return me.name ?? me.email ?? 'Me';
  return membersOf(list, me).find((m) => m.uid === uid)?.name ?? null;
}

/**
 * Does this phone ring for the task's reminder? Always in lists nobody else is on.
 * In a shared list: the assignee's phone, or, while nobody is assigned, the phone
 * of whoever created the task (older tasks without a creator count as the list owner's).
 */
export function remindsHere(task: Pick<Task, 'assigneeId' | 'createdBy'>, list: List | undefined, myUid: string | null | undefined): boolean {
  if (!myUid || !list || !sharedWith(list)) return true;
  if (task.assigneeId) return task.assigneeId === myUid;
  const creator = task.createdBy ?? (list.access ? list.ownerId : myUid);
  return creator === myUid;
}

/** Assignments older than this aren't announced (say, after a phone was off for a while). */
export const ANNOUNCE_WITHIN_MS = 3 * 86_400_000;

/**
 * Tasks someone else has just assigned to me, not announced yet: `seen` maps a task
 * to the assignment time already announced.
 */
export function newAssignments(tasks: Task[], myUid: string, seen: Record<string, number>, now = Date.now()): Task[] {
  return tasks.filter(
    (t) =>
      t.assigneeId === myUid &&
      !!t.assignedBy &&
      t.assignedBy !== myUid &&
      typeof t.assignedAt === 'number' &&
      t.assignedAt > (seen[t.id] ?? 0) &&
      now - t.assignedAt < ANNOUNCE_WITHIN_MS &&
      t.status === 'open',
  );
}
