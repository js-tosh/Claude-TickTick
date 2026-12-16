import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { attachmentRefs } from '../db/attachments';
import { locationOf, type List } from '../db/types';
import { useSyncStatus } from '../cloud';
import { MAX_SYNC_BYTES, useAttachmentSyncStatus } from '../cloud/attachmentSync';

/**
 * How many changes here the cloud has not confirmed yet: for one task (with its subtasks and
 * attachments), or a whole list. Each item counts as synced when what is here is what the
 * cloud last agreed to (its "shadow", see cloud/syncPlan.ts).
 */
function useUnconfirmed(scope: { taskId: string } | { list: List }): number | undefined {
  const key = 'taskId' in scope ? `t:${scope.taskId}` : `l:${scope.list.id}:${scope.list.updatedAt}`;
  return useLiveQuery(async () => {
    const tasks =
      'taskId' in scope
        ? [await db.tasks.get(scope.taskId), ...(await db.tasks.where('parentId').equals(scope.taskId).toArray())].filter((t) => !!t)
        : await db.tasks.where('listId').equals(scope.list.id).toArray();
    const ids = new Set(tasks.map((t) => t.id));
    const atts = (await attachmentRefs()).filter((a) => ids.has(a.taskId) && a.size <= MAX_SYNC_BYTES);
    const items: [string, number][] = [...tasks.map((t) => [`tasks:${t.id}`, t.updatedAt] as [string, number]), ...atts.map((a) => [`attachments:${a.id}`, a.updatedAt] as [string, number])];
    // My own list itself (someone else's list is theirs to change).
    if ('list' in scope && locationOf(scope.list) === 'cloud') items.push([`lists:${scope.list.id}`, scope.list.updatedAt]);
    const shadows = await db.syncShadow.bulkGet(items.map(([k]) => k));
    return items.filter(([, at], i) => shadows[i]?.at !== at).length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** Re-render every 30 seconds, so "1 min ago" moves on. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/**
 * A small dot and a few words at the top right of a Cloud item: green "Synced · 1 min ago",
 * amber while changes are on their way, grey offline, red when the cloud refuses.
 * Nothing for Local items, or when not signed in.
 */
export function SyncBadge({ list, taskId }: { list: List | undefined; taskId?: string }) {
  const sync = useSyncStatus();
  const files = useAttachmentSyncStatus();
  const now = useNow();
  const cloud = !!list && locationOf(list) !== 'local';
  const waiting = useUnconfirmed(taskId ? { taskId } : { list: list ?? ({ id: '', updatedAt: 0 } as List) });
  if (!cloud || sync.phase === 'off') return null;

  let tone: 'ok' | 'busy' | 'off' | 'bad';
  let text: string;
  let title: string;
  if (sync.phase === 'error' || files.refused) {
    tone = 'bad';
    text = 'Not syncing';
    title = sync.error ?? 'The cloud refused attachments: publish the latest security rules in Firebase.';
  } else if (sync.phase === 'offline') {
    tone = 'off';
    text = waiting ? 'Offline · waiting' : 'Offline';
    title = waiting ? `${waiting} change${waiting === 1 ? '' : 's'} will be sent when you are back online.` : 'Offline. Changes sync when you are back online.';
  } else if (sync.phase === 'starting' || waiting === undefined) {
    tone = 'off';
    text = 'Connecting…';
    title = 'Connecting to the cloud.';
  } else if (waiting > 0) {
    tone = 'busy';
    text = 'Syncing…';
    title = `Sending ${waiting} change${waiting === 1 ? '' : 's'}.`;
  } else {
    tone = 'ok';
    text = sync.lastHeardAt ? `Synced · ${ago(sync.lastHeardAt, now)}` : 'Synced';
    title = 'Everything here is saved in the cloud' + (list && list.people && Object.keys(list.people).length ? ' and shared.' : '.');
  }
  return (
    <span className={`sync-badge ${tone}`} title={title} role="status" aria-label={`${text}. ${title}`}>
      <span className="sync-dot" aria-hidden="true" />
      {text}
    </span>
  );
}
