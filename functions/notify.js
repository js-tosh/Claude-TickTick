/**
 * When to tell someone they were given a task, and what to say. Kept apart from index.js
 * (no Firebase here) so the app's tests can check it.
 */

/** Older assignments are not news (the same limit as src/lib/people.ts). */
const ANNOUNCE_WITHIN_MS = 3 * 86_400_000;

/**
 * The assignment to announce for a task that changed from `before` to `after` (Firestore
 * data; null when the task was just created or deleted), or null when there is none: the
 * task is open, was just given to someone (or given again), by someone else, recently.
 */
function assignmentNotice(before, after, now) {
  if (!after || after.status !== 'open') return null;
  const assigneeId = typeof after.assigneeId === 'string' ? after.assigneeId : '';
  const assignedBy = typeof after.assignedBy === 'string' ? after.assignedBy : '';
  const assignedAt = typeof after.assignedAt === 'number' ? after.assignedAt : 0;
  if (!assigneeId || !assignedBy || assigneeId === assignedBy || !assignedAt) return null;
  if (now - assignedAt > ANNOUNCE_WITHIN_MS) return null;
  if (before && before.assigneeId === assigneeId && before.assignedAt === assignedAt) return null; // nothing new: another edit
  return {
    taskId: typeof after.id === 'string' && after.id ? after.id : '',
    listId: typeof after.listId === 'string' ? after.listId : '',
    title: typeof after.title === 'string' ? after.title.slice(0, 200) : '',
    assigneeId,
    assignedBy,
    assignedAt,
  };
}

/** The first name of `uid` as the list knows them (its owner or one of its people), else "Someone". */
function nameOn(list, uid) {
  if (!list || !uid) return 'Someone';
  let full = '';
  if (list.ownerId === uid) full = list.ownerName || list.ownerEmail || '';
  else {
    const p = list.people && list.people[uid];
    full = (p && (p.name || p.email)) || '';
  }
  full = String(full).trim();
  if (!full) return 'Someone';
  if (full.includes('@')) full = full.split('@')[0];
  return full.split(/\s+/)[0];
}

/** The push message for one phone: data only, so the phone shows it itself (PushService.java). */
function pushMessage(notice, byName) {
  return {
    data: {
      kind: 'assigned',
      taskId: notice.taskId,
      title: notice.title,
      byName,
      assignedBy: notice.assignedBy,
      assignedAt: String(notice.assignedAt),
      assigneeId: notice.assigneeId,
    },
    // High priority: delivered at once, even to a sleeping phone.
    android: { priority: 'high', ttl: ANNOUNCE_WITHIN_MS },
  };
}

module.exports = { assignmentNotice, nameOn, pushMessage, ANNOUNCE_WITHIN_MS };
