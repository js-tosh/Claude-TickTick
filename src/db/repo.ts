import Dexie from 'dexie';
import { db } from './db';
import { pruneAttachments } from './attachments';
import { editStamp, getCurrentAccount } from './account';
import { emitTaskEdit } from './editEvents';
import { canEditList, DEFAULT_PRIORITY, type Folder, type ItemKind, type List, type Location, type Person, type Priority, type Repeat, type Task } from './types';
import { newId } from '../lib/ids';
import { nextOccurrence } from '../lib/dates';
import { clearDeliveredTaskReminders } from '../lib/notifications';
import type { QueuedNewTask } from '../lib/focusAlarmPlugin';

const now = () => Date.now();

/** Tried to change something in a list that was shared with view-only rights. */
export class ReadOnlyError extends Error {
  constructor() {
    super('This list was shared with you to view only, so it cannot be changed.');
    this.name = 'ReadOnlyError';
  }
}

/** Throws ReadOnlyError if `listId` is a list that may not be changed. (Reads outside any open transaction.) */
async function assertEditable(listId: string | null | undefined): Promise<void> {
  if (!listId) return;
  const list = await Dexie.ignoreTransaction(() => db.lists.get(listId));
  if (!canEditList(list)) throw new ReadOnlyError();
}

async function isEditableTask(taskId: string): Promise<boolean> {
  const task = await Dexie.ignoreTransaction(() => db.tasks.get(taskId));
  if (!task) return true;
  const list = await Dexie.ignoreTransaction(() => db.lists.get(task.listId));
  return canEditList(list);
}

// ---------------------------------------------------------------------------
// First run
// ---------------------------------------------------------------------------

/** Make sure an Inbox list exists. Safe to call on every start. */
export async function ensureInbox(): Promise<List> {
  const existing = await db.lists.filter((l) => l.isInbox).first();
  if (existing) return existing;
  const inbox: List = {
    id: newId(),
    name: 'Inbox',
    folderId: null,
    color: null,
    sortOrder: -1,
    isInbox: true,
    createdAt: now(),
    updatedAt: now(),
  };
  await db.lists.add(inbox);
  return inbox;
}

export async function getInbox(): Promise<List> {
  return ensureInbox();
}

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

export async function createFolder(name: string, location: Location = 'local'): Promise<Folder> {
  const last = await db.folders.orderBy('sortOrder').last();
  const folder: Folder = {
    id: newId(),
    name: name.trim() || 'Untitled folder',
    location,
    sortOrder: (last?.sortOrder ?? 0) + 1,
    collapsed: false,
    createdAt: now(),
    updatedAt: now(),
  };
  await db.folders.add(folder);
  return folder;
}

export async function updateFolder(id: string, patch: Partial<Pick<Folder, 'name' | 'collapsed' | 'sortOrder' | 'people'>>) {
  await db.folders.update(id, { ...patch, updatedAt: now() });
}

/**
 * Move a folder, and the lists in it, between Local and Cloud. (Tasks live
 * where their list lives, so they go along.)
 */
export async function setFolderLocation(id: string, location: Location): Promise<void> {
  await db.transaction('rw', db.folders, db.lists, async () => {
    const folder = await db.folders.get(id);
    if (!folder || (folder.location ?? 'local') === location) return;
    await db.folders.update(id, { location, updatedAt: now() });
    await db.lists.where('folderId').equals(id).modify({ location, updatedAt: now() });
  });
}

/**
 * Delete a folder. Lists inside move to the top level (like TickTick), unless
 * `deleteLists` is true, in which case lists and their tasks are deleted too.
 */
export async function deleteFolder(id: string, deleteLists = false) {
  await db.transaction('rw', db.folders, db.lists, db.tasks, async () => {
    const lists = await db.lists.where('folderId').equals(id).toArray();
    if (deleteLists) {
      for (const l of lists) await deleteListInternal(l.id);
    } else {
      await db.lists.where('folderId').equals(id).modify({ folderId: null, updatedAt: now() });
    }
    await db.folders.delete(id);
  });
  if (deleteLists) await pruneAttachments();
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

export async function createList(
  name: string,
  folderId: string | null = null,
  color: string | null = null,
  location: Location = 'local',
): Promise<List> {
  const last = await db.lists.orderBy('sortOrder').last();
  // A list in a folder lives where the folder lives.
  const folder = folderId ? await db.folders.get(folderId) : undefined;
  const list: List = {
    id: newId(),
    name: name.trim() || 'Untitled list',
    folderId,
    ...(folder?.people && Object.keys(folder.people).length ? { people: { ...folder.people } } : {}),
    location: folder?.location ?? location,
    color,
    sortOrder: (last?.sortOrder ?? 0) + 1,
    isInbox: false,
    createdAt: now(),
    updatedAt: now(),
  };
  await db.lists.add(list);
  return list;
}

export async function updateList(id: string, patch: Partial<Pick<List, 'name' | 'folderId' | 'color' | 'sortOrder' | 'location' | 'people'>>) {
  const next: typeof patch = { ...patch };
  // A list put into a shared folder is shared with the folder's people too.
  if (patch.folderId) {
    const folder = await db.folders.get(patch.folderId);
    const list = await db.lists.get(id);
    if (folder?.people && Object.keys(folder.people).length) next.people = { ...(list?.people ?? {}), ...folder.people, ...(patch.people ?? {}) };
  }
  await db.lists.update(id, { ...next, updatedAt: now() });
}

/**
 * Change who a list or folder is shared with: give `uid` a role (`person`), or take them away (null).
 * A folder's people apply to every list in it. (New people arrive by accepting an invitation, which
 * the cloud tells us about; this is for changing a role or removing someone.)
 */
export async function setPerson(target: { kind: 'list' | 'folder'; id: string }, uid: string, person: Person | null): Promise<void> {
  const apply = (people: Record<string, Person> | undefined) => {
    const next = { ...(people ?? {}) };
    if (person) next[uid] = person;
    else delete next[uid];
    return next;
  };
  await db.transaction('rw', db.folders, db.lists, async () => {
    if (target.kind === 'folder') {
      const folder = await db.folders.get(target.id);
      if (!folder) return;
      await db.folders.update(folder.id, { people: apply(folder.people), updatedAt: now() });
      for (const l of await db.lists.where('folderId').equals(folder.id).toArray()) {
        await db.lists.update(l.id, { people: apply(l.people), updatedAt: now() });
      }
    } else {
      const list = await db.lists.get(target.id);
      if (list) await db.lists.update(list.id, { people: apply(list.people), updatedAt: now() });
    }
  });
}

/**
 * Move a list between Local and Cloud. A list in a folder lives where the
 * folder does, so unless `folderId` names a folder in the new place it goes to
 * the top level there. The Inbox always stays local.
 */
export async function setListLocation(id: string, location: Location, folderId?: string | null): Promise<void> {
  await db.transaction('rw', db.lists, db.folders, async () => {
    const list = await db.lists.get(id);
    if (!list || list.isInbox) return;
    const wanted = folderId === undefined ? list.folderId : folderId;
    const folder = wanted ? await db.folders.get(wanted) : undefined;
    const keep = folder && (folder.location ?? 'local') === location ? folder.id : null;
    if ((list.location ?? 'local') === location && keep === list.folderId) return;
    await db.lists.update(id, { location, folderId: keep, updatedAt: now() });
  });
}

/**
 * Move lists into a folder (or out of folders with null). A list takes the
 * place its folder lives in, so only folders of the lists' own location are
 * offered by the UI.
 */
export async function moveLists(ids: string[], folderId: string | null): Promise<void> {
  await db.transaction('rw', db.lists, db.folders, async () => {
    const folder = folderId ? await db.folders.get(folderId) : undefined;
    for (const id of ids) {
      const list = await db.lists.get(id);
      if (!list || list.isInbox) continue;
      if (list.access) {
        // Someone else's list: which of my cloud folders it sits in is my choice, kept on this
        // device (the owner's list is unchanged, so nothing is sent and updatedAt stays).
        if (!folder || (folder.location ?? 'local') !== 'local') await db.lists.update(id, { folderId: folder ? folder.id : null });
        continue;
      }
      // My list can't go into a folder someone else owns: the lists in it are theirs.
      if (folder?.access) continue;
      const people = folder?.people && Object.keys(folder.people).length ? { people: { ...(list.people ?? {}), ...folder.people } } : {};
      await db.lists.update(id, { folderId, location: folder?.location ?? list.location ?? 'local', ...people, updatedAt: now() });
    }
  });
}

/**
 * Put lists (or folders) in this order, as dragged in the side panel: they are numbered in turn.
 * Someone else's list or folder only changes here (where it sits is each person's own choice),
 * so it is not sent; mine is, so my other devices show the same order.
 */
export async function reorderLists(ids: string[]): Promise<void> {
  await db.transaction('rw', db.lists, async () => {
    const rows = await db.lists.bulkGet(ids);
    for (let i = 0; i < ids.length; i++) {
      const l = rows[i];
      if (!l || l.sortOrder === i) continue;
      await db.lists.update(l.id, l.access ? { sortOrder: i } : { sortOrder: i, updatedAt: now() });
    }
  });
}

export async function reorderFolders(ids: string[]): Promise<void> {
  await db.transaction('rw', db.folders, async () => {
    const rows = await db.folders.bulkGet(ids);
    for (let i = 0; i < ids.length; i++) {
      const f = rows[i];
      if (!f || f.sortOrder === i) continue;
      await db.folders.update(f.id, f.access ? { sortOrder: i } : { sortOrder: i, updatedAt: now() });
    }
  });
}

/** Where a dragged item lands among its siblings: `ids` without it, placed before or after `targetId` (or at the end). */
export function placeAmong(ids: string[], moving: string, targetId: string | null, after: boolean): string[] {
  const rest = ids.filter((id) => id !== moving);
  const at = targetId ? rest.indexOf(targetId) : -1;
  if (at < 0) return [...rest, moving];
  rest.splice(after ? at + 1 : at, 0, moving);
  return rest;
}

/**
 * "Exclude from All Items" for a folder or list. Mine: synced to my other devices. Someone
 * else's: only on this phone (it is each person's own choice, and not mine to send).
 */
export async function setExcludeFromAll(kind: 'list' | 'folder', id: string, value: boolean): Promise<void> {
  const table = kind === 'list' ? db.lists : db.folders;
  const item = await table.get(id);
  if (!item || !!item.excludeFromAll === value) return;
  await table.update(id, item.access ? { excludeFromAll: value } : { excludeFromAll: value, updatedAt: now() });
}

/** Delete several lists and their tasks. The Inbox is skipped. */
export async function deleteLists(ids: string[]): Promise<void> {
  await db.transaction('rw', db.lists, db.tasks, async () => {
    for (const id of ids) await deleteListInternal(id);
  });
  await pruneAttachments();
}

/** Delete a list and every task in it. The Inbox cannot be deleted. */
export async function deleteList(id: string) {
  await db.transaction('rw', db.lists, db.tasks, async () => {
    await deleteListInternal(id);
  });
  await pruneAttachments();
}

async function deleteListInternal(id: string) {
  const list = await db.lists.get(id);
  if (!list || list.isInbox) return;
  await db.tasks.where('listId').equals(id).delete();
  await db.lists.delete(id);
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export interface NewTaskInput {
  /** Only when the id already exists elsewhere (a task typed into the widget popup). */
  id?: string;
  listId: string;
  title: string;
  parentId?: string | null;
  kind?: ItemKind;
  notes?: string;
  dueDate?: string | null;
  dueTime?: string | null;
  priority?: Priority;
  tags?: string[];
  repeat?: Repeat;
  reminderMinutes?: number | null;
  reminderTime?: string | null;
  /** Carried over to a repeating task's next date. */
  createdBy?: string | null;
  assigneeId?: string | null;
  assignedBy?: string | null;
  assignedAt?: number | null;
  /** "Hide outside the app". */
  hidden?: boolean;
}

export { setCurrentAccount } from './account';

export async function createTask(input: NewTaskInput): Promise<Task> {
  await assertEditable(input.listId);
  const task = await createTaskUnchecked(input);
  if (input.parentId) emitTaskEdit({ taskId: input.parentId, part: 'subtasks', added: [task.id] });
  return task;
}

/** createTask without the view-only check: for use inside a transaction, where that check cannot run. */
async function createTaskUnchecked(input: NewTaskInput): Promise<Task> {
  // Top-level tasks go to the top of the list (TickTick behaviour): smallest
  // sortOrder. Subtasks are appended below their siblings.
  let sortOrder: number;
  if (input.parentId) {
    const siblings = await db.tasks.where('parentId').equals(input.parentId).toArray();
    sortOrder = siblings.length ? Math.max(...siblings.map((s) => s.sortOrder)) + 1 : 0;
  } else {
    const first = await db.tasks.orderBy('sortOrder').first();
    sortOrder = (first?.sortOrder ?? 0) - 1;
  }
  const task: Task = {
    id: input.id ?? newId(),
    listId: input.listId,
    parentId: input.parentId ?? null,
    kind: input.kind ?? 'task',
    title: input.title.trim() || (input.kind === 'note' ? 'Untitled note' : 'Untitled task'),
    notes: input.notes ?? '',
    status: 'open',
    completedAt: null,
    dueDate: input.dueDate ?? null,
    dueTime: input.dueTime ?? null,
    priority: input.priority ?? DEFAULT_PRIORITY,
    tags: normalizeTags(input.tags ?? []),
    repeat: input.repeat ?? 'none',
    reminderMinutes: input.reminderMinutes ?? null,
    reminderTime: input.reminderTime ?? null,
    ...((input.createdBy ?? getCurrentAccount()) ? { createdBy: input.createdBy ?? getCurrentAccount() } : {}),
    ...(input.assigneeId ? { assigneeId: input.assigneeId, assignedBy: input.assignedBy ?? null, assignedAt: input.assignedAt ?? null } : {}),
    ...(input.hidden ? { hidden: true } : {}),
    sortOrder,
    createdAt: now(),
    ...editStamp(),
  };
  await db.tasks.add(task);
  return task;
}

/**
 * A task typed into the widget's quick-add popup, handed over by the phone.
 * It keeps the id the popup gave it (a reminder is already set for that id),
 * lands in the Inbox if its list is gone, and is not added twice.
 */
export async function createTaskFromWidget(t: QueuedNewTask): Promise<Task | null> {
  if (!t.id || (await db.tasks.get(t.id))) return null;
  const listId = (await db.lists.get(t.listId))?.id ?? (await getInbox()).id;
  const priority = ([0, 1, 3, 5] as const).find((p) => p === t.priority) ?? DEFAULT_PRIORITY;
  const hasDate = !!t.dueDate;
  return createTask({
    id: t.id,
    listId,
    title: t.title,
    notes: t.notes ?? '',
    dueDate: hasDate ? t.dueDate : null,
    dueTime: hasDate ? t.dueTime || null : null,
    priority,
    reminderMinutes: hasDate && typeof t.reminderMinutes === 'number' ? t.reminderMinutes : null,
    reminderTime: hasDate && typeof t.reminderMinutes === 'number' && !t.dueTime ? t.reminderTime || null : null,
  });
}

export type TaskPatch = Partial<
  Pick<
    Task,
    | 'title'
    | 'notes'
    | 'kind'
    | 'dueDate'
    | 'dueTime'
    | 'priority'
    | 'tags'
    | 'repeat'
    | 'listId'
    | 'sortOrder'
    | 'parentId'
    | 'reminderMinutes'
    | 'reminderTime'
    | 'reminderSnoozedUntil'
    | 'assigneeId'
    | 'assignedBy'
    | 'assignedAt'
    | 'hidden'
  >
>;

export async function updateTask(id: string, patch: TaskPatch) {
  if (!(await isEditableTask(id))) throw new ReadOnlyError();
  if (patch.listId) await assertEditable(patch.listId);
  await updateTaskUnchecked(id, patch);
  emitTaskEdit({ taskId: id, keys: Object.keys(patch) });
  const parentId = (await db.tasks.get(id))?.parentId;
  if (parentId) emitTaskEdit({ taskId: parentId, part: 'subtasks' });
}

/** updateTask without the view-only check: for use inside a transaction, where that check cannot run. */
async function updateTaskUnchecked(id: string, patch: TaskPatch) {
  const clean: TaskPatch & { updatedAt: number; updatedBy?: string } = { ...patch, ...editStamp() };
  if (clean.tags) clean.tags = normalizeTags(clean.tags);
  if (clean.dueDate === null) clean.dueTime = null;
  // Changing when it is due or when to remind starts the reminder afresh: a snooze no longer applies.
  const retimed = ['dueDate', 'dueTime', 'reminderMinutes', 'reminderTime'].some((k) => k in patch);
  if (retimed && !('reminderSnoozedUntil' in patch)) clean.reminderSnoozedUntil = null;
  // A note has nothing to tick off or repeat.
  if (clean.kind === 'note') Object.assign(clean, { status: 'open', completedAt: null, repeat: 'none' });
  await db.transaction('rw', db.tasks, db.attachments, async () => {
    const before = patch.listId ? await db.tasks.get(id) : undefined;
    await db.tasks.update(id, clean);
    // Moving a parent task to another list moves its subtasks too.
    if (patch.listId && before && before.listId !== patch.listId) {
      const subs = (await db.tasks.where('parentId').equals(id).primaryKeys()) as string[];
      await db.tasks.where('parentId').equals(id).modify({ listId: patch.listId, ...editStamp() });
      // Their attachments are now in another list: mark them changed, so cloud sync files them under it.
      await db.attachments.where('taskId').anyOf([id, ...subs]).modify({ updatedAt: now() });
    }
  });
}

/**
 * Toggle completion. Completing a repeating task also schedules the next
 * occurrence as a fresh open task (subtasks are copied, reset to open).
 */
export async function setTaskDone(id: string, done: boolean): Promise<void> {
  await finishTask(id, done ? 'done' : 'open');
}

/**
 * "Won't do": decide not to do a task, without pretending it was done. It leaves the
 * lists (and its reminders stop) and shows under Won't Do; a repeating task moves on to
 * its next date just as if it had been completed. `false` puts it back to open.
 */
export async function setTaskWontDo(id: string, wontDo: boolean): Promise<void> {
  await finishTask(id, wontDo ? 'wontdo' : 'open');
}

/** Won't do, for several tasks at once (the ones in view-only lists are skipped). */
export async function setTasksWontDo(ids: string[]): Promise<void> {
  let skipped = false;
  for (const id of ids) {
    if (await isEditableTask(id)) await finishTask(id, 'wontdo');
    else skipped = true;
  }
  if (skipped) throw new ReadOnlyError();
}

async function finishTask(id: string, status: 'open' | 'done' | 'wontdo'): Promise<void> {
  if (!(await isEditableTask(id))) throw new ReadOnlyError();
  const parentId = (await db.tasks.get(id))?.parentId;
  await finishTaskUnchecked(id, status);
  if (parentId) emitTaskEdit({ taskId: parentId, part: 'subtasks' });
}

async function finishTaskUnchecked(id: string, status: 'open' | 'done' | 'wontdo'): Promise<void> {
  await db.transaction('rw', [db.tasks, db.attachments], async () => {
    const task = await db.tasks.get(id);
    if (!task || task.kind === 'note') return;
    if (status === 'open') {
      await db.tasks.update(id, { status: 'open', completedAt: null, ...editStamp() });
      return;
    }
    await db.tasks.update(id, { status, completedAt: now(), ...editStamp() });
    void clearDeliveredTaskReminders(id);
    // Finishing a parent finishes its open subtasks the same way.
    await db.tasks.where('parentId').equals(id).filter((t) => t.status === 'open').modify({
      status,
      completedAt: now(),
      ...editStamp(),
    });

    if (task.repeat !== 'none' && task.dueDate && task.parentId === null) {
      const nextDue = nextOccurrence(task.dueDate, task.repeat);
      if (nextDue) {
        const next = await createTaskUnchecked({
          listId: task.listId,
          title: task.title,
          notes: task.notes,
          dueDate: nextDue,
          dueTime: task.dueTime,
          priority: task.priority,
          tags: task.tags,
          repeat: task.repeat,
          reminderMinutes: task.reminderMinutes ?? null,
          reminderTime: task.reminderTime ?? null,
          // The next one is the same person's job, created by the same person.
          createdBy: task.createdBy ?? null,
          assigneeId: task.assigneeId ?? null,
          assignedBy: task.assignedBy ?? null,
          assignedAt: task.assignedAt ?? null,
          hidden: task.hidden ?? false,
        });
        const subs = await db.tasks.where('parentId').equals(id).toArray();
        for (const s of subs) {
          await createTaskUnchecked({ listId: next.listId, parentId: next.id, title: s.title, priority: s.priority });
        }
        // Photos and files move on with the task (copying them each time would fill the phone).
        // Their change time moves too, so the move is synced.
        await db.attachments.where('taskId').equals(id).modify({ taskId: next.id, updatedAt: now() });
        // Stop the completed copy from spawning again if it gets un-done later.
        await db.tasks.update(id, { repeat: 'none', ...editStamp() });
      }
    }
  });
}

/**
 * Move tasks to a list. A subtask moved on its own becomes a task of the new
 * list; one whose parent is moved too just travels with it.
 */
export async function moveTasks(ids: string[], listId: string): Promise<void> {
  await assertEditable(listId);
  // Tasks in view-only lists stay where they are.
  const movable: string[] = [];
  for (const id of ids) if (await isEditableTask(id)) movable.push(id);
  ids = movable;
  const chosen = new Set(ids);
  await db.transaction('rw', db.tasks, db.attachments, async () => {
    for (const id of ids) {
      const task = await db.tasks.get(id);
      if (!task) continue;
      if (task.parentId && chosen.has(task.parentId)) continue;
      await updateTaskUnchecked(id, task.parentId ? { listId, parentId: null } : { listId });
    }
  });
}

/** Ring a task's reminder again after `minutes` (15 min, 30 min, 1 hour, 1 day). */
export async function snoozeTask(id: string, minutes: number): Promise<number> {
  const until = Date.now() + minutes * 60_000;
  await updateTask(id, { reminderSnoozedUntil: until });
  void clearDeliveredTaskReminders(id);
  return until;
}

/** Delete several tasks (and their subtasks). */
export async function deleteTasks(ids: string[]): Promise<void> {
  let skipped = false;
  for (const id of ids) {
    if (await isEditableTask(id)) await deleteTask(id);
    else skipped = true;
  }
  if (skipped) throw new ReadOnlyError();
}

export async function deleteTask(id: string) {
  if (!(await isEditableTask(id))) throw new ReadOnlyError();
  const parentId = (await db.tasks.get(id))?.parentId;
  void clearDeliveredTaskReminders(id);
  await db.transaction('rw', db.tasks, async () => {
    await db.tasks.where('parentId').equals(id).delete();
    await db.tasks.delete(id);
  });
  // Its photos and files (and its subtasks') go with it.
  await pruneAttachments();
  if (parentId) emitTaskEdit({ taskId: parentId, part: 'subtasks' });
}

export async function deleteCompletedInList(listId: string) {
  await assertEditable(listId);
  await db.tasks.where('[listId+status]').equals([listId, 'done']).delete();
  await pruneAttachments();
}

/** Remove a tag from every task that carries it. */
export async function deleteTagEverywhere(tag: string) {
  await db.tasks
    .where('tags')
    .equals(tag)
    .modify((t) => {
      t.tags = t.tags.filter((x) => x !== tag);
      Object.assign(t, editStamp());
    });
}

export async function renameTagEverywhere(from: string, to: string) {
  const target = normalizeTags([to])[0];
  if (!target) return;
  await db.tasks
    .where('tags')
    .equals(from)
    .modify((t) => {
      t.tags = normalizeTags(t.tags.map((x) => (x === from ? target : x)));
      Object.assign(t, editStamp());
    });
}

/** Reorder a task relative to another task (drag & drop / move up-down). */
export async function moveTaskBefore(taskId: string, beforeTaskId: string | null, siblings: Task[]) {
  if (!(await isEditableTask(taskId))) throw new ReadOnlyError();
  // Recompute sortOrder for the affected siblings using a simple renumbering.
  const ordered = siblings.filter((t) => t.id !== taskId);
  const moving = siblings.find((t) => t.id === taskId);
  if (!moving) return;
  const idx = beforeTaskId ? ordered.findIndex((t) => t.id === beforeTaskId) : ordered.length;
  ordered.splice(idx < 0 ? ordered.length : idx, 0, moving);
  await db.transaction('rw', db.tasks, async () => {
    const base = Math.min(...siblings.map((t) => t.sortOrder));
    for (let i = 0; i < ordered.length; i++) {
      // Only the tasks that actually moved change (and are synced).
      if (ordered[i].sortOrder !== base + i) await db.tasks.update(ordered[i].id, { sortOrder: base + i, ...editStamp() });
    }
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.trim().replace(/^#/, '').replace(/\s+/g, '-').toLowerCase();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

/** Wipe everything (used by "Replace" import and the reset button). */
export async function clearAll() {
  await db.transaction('rw', [db.folders, db.lists, db.tasks, db.habits, db.habitLogs, db.focusSessions, db.syncShadow, db.attachments], async () => {
    await db.syncShadow.clear();
    await db.attachments.clear();
    await db.tasks.clear();
    await db.lists.clear();
    await db.folders.clear();
    await db.habitLogs.clear();
    await db.habits.clear();
    await db.focusSessions.clear();
  });
}
