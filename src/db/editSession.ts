/**
 * "Save your changes?" for the task editor. Changes save themselves as they are
 * made, so the editor keeps a copy of the task as it was when it opened, and notes
 * which parts were changed on this phone while it was open. On leaving, Save keeps
 * the changes and Discard puts back what was changed here. Changes that arrived from
 * the cloud in the meantime are not ours to discard, so they are left alone.
 */
import { db } from './db';
import type { Attachment, Task } from './types';
import { addAttachments, attachmentsOf, deleteAttachment, updateAttachment } from './attachments';
import { onTaskEdit } from './editEvents';
import { createTask, deleteTask, setTaskDone, setTaskWontDo, updateTask, type TaskPatch } from './repo';

export interface Snapshot {
  task: Task;
  subtasks: Task[];
  attachments: Attachment[];
}

/** What was changed on this phone since the editor opened. */
export interface Touched {
  keys: Set<string>;
  parts: Set<'subtasks' | 'attachments'>;
  /** Subtasks and attachments added on this phone (others may arrive from the cloud meanwhile: not ours to undo). */
  added: Set<string>;
}

/** The task's fields that the editor changes (and that Discard can put back). */
const FIELDS = [
  'title',
  'notes',
  'kind',
  'dueDate',
  'dueTime',
  'priority',
  'tags',
  'repeat',
  'listId',
  'reminderMinutes',
  'reminderTime',
  'reminderSnoozedUntil',
  'assigneeId',
  'assignedBy',
  'assignedAt',
  'hidden',
] as const satisfies readonly (keyof TaskPatch)[];
type Field = (typeof FIELDS)[number];

/** Changing one of these can change others with it (clearing the date clears the time, …). */
const ALSO: Partial<Record<Field, Field[]>> = {
  dueDate: ['dueTime', 'reminderSnoozedUntil'],
  dueTime: ['reminderSnoozedUntil'],
  reminderMinutes: ['reminderSnoozedUntil'],
  reminderTime: ['reminderSnoozedUntil'],
  kind: ['repeat'],
  assigneeId: ['assignedBy', 'assignedAt'],
};

export async function takeSnapshot(taskId: string): Promise<Snapshot | null> {
  const task = await db.tasks.get(taskId);
  if (!task) return null;
  const [subtasks, attachments] = await Promise.all([db.tasks.where('parentId').equals(taskId).toArray(), attachmentsOf(taskId)]);
  return { task, subtasks, attachments };
}

/** Start noting what is changed here on this task. */
export function trackEdits(taskId: string): { touched: Touched; stop: () => void } {
  const touched: Touched = { keys: new Set(), parts: new Set(), added: new Set() };
  const stop = onTaskEdit((e) => {
    if (e.taskId !== taskId) return;
    for (const k of e.keys ?? []) touched.keys.add(k);
    if (e.part) touched.parts.add(e.part);
    for (const id of e.added ?? []) touched.added.add(id);
  });
  return { touched, stop };
}

const norm = (v: unknown) => JSON.stringify(v ?? null);

function changedFields(was: Task, now: Task, touched: Touched): Field[] {
  const keys = new Set<Field>();
  for (const k of touched.keys) {
    if (!(FIELDS as readonly string[]).includes(k)) continue;
    keys.add(k as Field);
    for (const also of ALSO[k as Field] ?? []) keys.add(also);
  }
  return [...keys].filter((k) => norm(was[k]) !== norm(now[k]));
}

const subtaskSig = (subs: Task[]) =>
  norm(
    [...subs]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((s) => [s.id, s.title, s.status, s.priority]),
  );
const attachmentSig = (atts: Pick<Attachment, 'id' | 'dataAt' | 'name'>[]) =>
  norm(
    [...atts]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((a) => [a.id, a.dataAt, a.name]),
  );

/** Is the task different now, in the parts changed here, from when the editor opened? */
export async function unsavedChanges(snap: Snapshot, touched: Touched): Promise<boolean> {
  const now = await db.tasks.get(snap.task.id);
  if (!now) return false; // deleted: nothing left to save
  if (changedFields(snap.task, now, touched).length) return true;
  // Only what was there when it opened, and what was added here: things that arrived from the cloud don't count.
  const mine = (id: string, was: Set<string>) => was.has(id) || touched.added.has(id);
  if (touched.parts.has('subtasks')) {
    const was = new Set(snap.subtasks.map((s) => s.id));
    const subs = (await db.tasks.where('parentId').equals(now.id).toArray()).filter((s) => mine(s.id, was));
    if (subtaskSig(subs) !== subtaskSig(snap.subtasks)) return true;
  }
  if (touched.parts.has('attachments')) {
    const was = new Set(snap.attachments.map((a) => a.id));
    const atts = (await attachmentsOf(now.id)).filter((a) => mine(a.id, was));
    if (attachmentSig(atts) !== attachmentSig(snap.attachments)) return true;
  }
  return false;
}

/** Put back what was changed here since the editor opened. */
export async function discardChanges(snap: Snapshot, touched: Touched): Promise<void> {
  const now = await db.tasks.get(snap.task.id);
  if (!now) return;
  const fields = changedFields(snap.task, now, touched);
  if (fields.length) {
    const patch: Record<string, unknown> = {};
    for (const k of fields) patch[k] = snap.task[k] ?? null;
    await updateTask(now.id, patch as TaskPatch);
  }

  if (touched.parts.has('subtasks')) {
    const subs = await db.tasks.where('parentId').equals(now.id).toArray();
    const was = new Map(snap.subtasks.map((s) => [s.id, s]));
    // Only subtasks added here: ones that arrived from the cloud meanwhile stay.
    for (const s of subs) if (!was.has(s.id) && touched.added.has(s.id)) await deleteTask(s.id);
    for (const old of snap.subtasks) {
      let cur = subs.find((s) => s.id === old.id);
      if (!cur) {
        cur = await createTask({ id: old.id, listId: snap.task.listId, parentId: now.id, title: old.title, priority: old.priority });
        await updateTask(old.id, { sortOrder: old.sortOrder });
      } else if (cur.title !== old.title || cur.priority !== old.priority) {
        await updateTask(old.id, { title: old.title, priority: old.priority });
      }
      if (cur.status !== old.status) {
        if (old.status === 'wontdo') await setTaskWontDo(old.id, true);
        else await setTaskDone(old.id, old.status === 'done');
      }
    }
  }

  if (touched.parts.has('attachments')) {
    const atts = await attachmentsOf(now.id);
    const was = new Map(snap.attachments.map((a) => [a.id, a]));
    // Only attachments added here: ones that arrived from the cloud meanwhile stay.
    for (const a of atts) if (!was.has(a.id) && touched.added.has(a.id)) await deleteAttachment(a.id);
    for (const old of snap.attachments) {
      const cur = atts.find((a) => a.id === old.id);
      const file = { data: old.data, width: old.width, height: old.height, ...(old.ink ? { ink: old.ink } : {}) };
      if (!cur) await addAttachments(now.id, [{ id: old.id, name: old.name, type: old.type, ...file }]);
      else if (cur.dataAt !== old.dataAt) await updateAttachment(old.id, file);
    }
  }
}
