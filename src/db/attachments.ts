/**
 * Attachments: photos, files and handwritten pages on tasks and notes, kept in
 * this device's database. Those on tasks in Cloud lists are also copied to the
 * cloud (src/cloud/attachmentSync.ts), so everyone in a shared list has them.
 * See Attachment in types.ts.
 */
import { db } from './db';
import type { Attachment, BackupAttachment } from './types';
import { newId } from '../lib/ids';
import { base64ToBuffer, bufferToBase64, type PreparedFile } from '../lib/attachments';
import { isInkDoc } from '../lib/ink';
import { editStamp } from './account';
import { emitTaskEdit } from './editEvents';

/** An attachment change is an edit of its task: "Edited by" and the task's own sync follow it. */
async function touchTask(taskId: string, added?: string[]): Promise<void> {
  await db.tasks.update(taskId, editStamp());
  emitTaskEdit({ taskId, part: 'attachments', ...(added ? { added } : {}) });
}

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
    updatedAt: createdAt + i,
    dataAt: createdAt + i,
  }));
  await db.attachments.bulkAdd(rows);
  await touchTask(taskId, rows.map((r) => r.id));
  return rows;
}

/** Replace a handwritten page's picture and strokes after it was edited. */
export async function updateAttachment(id: string, f: Pick<PreparedFile, 'data' | 'width' | 'height' | 'ink'>): Promise<void> {
  const at = Date.now();
  await db.attachments.update(id, {
    data: f.data,
    size: f.data.byteLength,
    ...(f.width && f.height ? { width: f.width, height: f.height } : {}),
    ...(f.ink ? { ink: f.ink } : {}),
    updatedAt: at,
    dataAt: at,
  });
  const a = await db.attachments.get(id);
  if (a) await touchTask(a.taskId);
}

export async function deleteAttachment(id: string): Promise<void> {
  const a = await db.attachments.get(id);
  await db.attachments.delete(id);
  if (a) await touchTask(a.taskId);
}

/** One row of the light listing: what sync needs, without the contents. */
export interface AttachmentRef {
  id: string;
  taskId: string;
  updatedAt: number;
  size: number;
}

/** Every attachment's task, last change and size, read from the index only (contents are not loaded). */
export async function attachmentRefs(): Promise<AttachmentRef[]> {
  const out: AttachmentRef[] = [];
  await db.attachments.orderBy('[taskId+updatedAt+size]').eachKey((key, cursor) => {
    const [taskId, updatedAt, size] = key as [string, number, number];
    out.push({ id: String(cursor.primaryKey), taskId, updatedAt, size });
  });
  return out;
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
  const { id, taskId, name, type, data, createdAt, width, height, ink, updatedAt, dataAt } = raw;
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
    ...times(createdAt, updatedAt, dataAt),
  };
}

function times(createdAt: unknown, updatedAt: unknown, dataAt: unknown) {
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const created = ok(createdAt) ? createdAt : Date.now();
  return { createdAt: created, updatedAt: ok(updatedAt) ? updatedAt : created, dataAt: ok(dataAt) ? dataAt : created };
}
