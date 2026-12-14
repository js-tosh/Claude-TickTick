/**
 * Attachments: photos and files on tasks and notes, kept in this device's
 * database (never sent to the cloud). See Attachment in types.ts.
 */
import { db } from './db';
import type { Attachment, BackupAttachment } from './types';
import { newId } from '../lib/ids';
import { base64ToBuffer, bufferToBase64, type PreparedFile } from '../lib/attachments';
import { isInkDoc } from '../lib/ink';

export async function addAttachments(taskId: string, files: PreparedFile[]): Promise<Attachment[]> {
  const createdAt = Date.now();
  const rows: Attachment[] = files.map((f, i) => ({
    id: f.id ?? newId(),
    taskId,
    name: f.name,
    type: f.type,
    size: f.data.byteLength,
    data: f.data,
    ...(f.width && f.height ? { width: f.width, height: f.height } : {}),
    ...(f.ink ? { ink: f.ink } : {}),
    // Keep the order they were picked in.
    createdAt: createdAt + i,
  }));
  await db.attachments.bulkAdd(rows);
  return rows;
}

/** Replace a handwritten page's picture and strokes after it was edited. */
export async function updateAttachment(id: string, f: Pick<PreparedFile, 'data' | 'width' | 'height' | 'ink'>): Promise<void> {
  await db.attachments.update(id, {
    data: f.data,
    size: f.data.byteLength,
    ...(f.width && f.height ? { width: f.width, height: f.height } : {}),
    ...(f.ink ? { ink: f.ink } : {}),
  });
}

export async function deleteAttachment(id: string): Promise<void> {
  await db.attachments.delete(id);
}

export async function attachmentsOf(taskId: string): Promise<Attachment[]> {
  return (await db.attachments.where('taskId').equals(taskId).toArray()).sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Remove attachments whose task is gone (deleted here, deleted by someone
 * else in a shared list, or removed by a restore). Returns how many went.
 */
export async function pruneAttachments(): Promise<number> {
  const taskIds = (await db.attachments.orderBy('taskId').uniqueKeys()) as string[];
  if (!taskIds.length) return 0;
  const tasks = await db.tasks.bulkGet(taskIds);
  const gone = taskIds.filter((_, i) => !tasks[i]);
  if (!gone.length) return 0;
  return db.attachments.where('taskId').anyOf(gone).delete();
}

/** Bytes used by all attachments. */
export async function attachmentsSize(): Promise<{ count: number; bytes: number }> {
  let count = 0;
  let bytes = 0;
  // Only the sizes are needed, but Dexie reads whole rows; go one by one so they aren't all in memory at once.
  await db.attachments.each((a) => {
    count++;
    bytes += a.size;
  });
  return { count, bytes };
}

// ---- Backups ------------------------------------------------------------------------------

export function toBackup(a: Attachment): BackupAttachment {
  const { data, ...rest } = a;
  return { ...rest, data: bufferToBase64(data) };
}

/** Validate one attachment from a backup file; null if it is unusable. */
export function fromBackup(raw: Record<string, unknown>): Attachment | null {
  const { id, taskId, name, type, data, createdAt, width, height, ink } = raw;
  if (typeof id !== 'string' || !id || typeof taskId !== 'string' || !taskId || typeof data !== 'string') return null;
  let buf: ArrayBuffer;
  try {
    buf = base64ToBuffer(data);
  } catch {
    return null;
  }
  const dim = typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0 ? { width, height } : {};
  return {
    id,
    taskId,
    name: typeof name === 'string' && name ? name : 'attachment',
    type: typeof type === 'string' ? type : '',
    size: buf.byteLength,
    data: buf,
    ...dim,
    ...(isInkDoc(ink) ? { ink } : {}),
    createdAt: typeof createdAt === 'number' && Number.isFinite(createdAt) ? createdAt : Date.now(),
  };
}
