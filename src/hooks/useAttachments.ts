import { useEffect, useState, useSyncExternalStore } from 'react';
import { liveQuery } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import type { Attachment } from '../db/types';

/** A task's attachments, oldest first. undefined while loading. */
export function useAttachments(taskId: string | null): Attachment[] | undefined {
  return useLiveQuery(
    async () => (taskId ? (await db.attachments.where('taskId').equals(taskId).toArray()).sort((a, b) => a.createdAt - b.createdAt) : []),
    [taskId],
  );
}

export function useAttachment(id: string): Attachment | null | undefined {
  return useLiveQuery(async () => (await db.attachments.get(id)) ?? null, [id]);
}

// One shared query for "which tasks have attachments" (a paperclip on each row), instead of one per row.
let withAttachments = new Set<string>();
const listeners = new Set<() => void>();
let watching = false;

function watch() {
  if (watching) return;
  watching = true;
  liveQuery(() => db.attachments.orderBy('taskId').uniqueKeys()).subscribe({
    next: (keys) => {
      withAttachments = new Set(keys as string[]);
      for (const l of listeners) l();
    },
    error: () => undefined,
  });
}

function subscribe(l: () => void) {
  watch();
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useHasAttachments(taskId: string): boolean {
  return useSyncExternalStore(subscribe, () => withAttachments.has(taskId));
}

/** A blob: URL for showing an attachment in the page; revoked when no longer needed. */
export function useObjectUrl(att: Pick<Attachment, 'id' | 'data' | 'type'> | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const id = att?.id ?? null;
  useEffect(() => {
    if (!att) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(new Blob([att.data], { type: att.type || 'application/octet-stream' }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
    // The contents of an attachment never change, so its id is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return url;
}
