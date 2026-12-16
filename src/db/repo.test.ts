import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
  clearAll,
  createFolder,
  createList,
  createTask,
  createTaskFromWidget,
  deleteFolder,
  deleteList,
  deleteTask,
  ensureInbox,
  renameTagEverywhere,
  setFolderLocation,
  setListLocation,
  setTaskDone,
  setTaskWontDo,
  setTasksWontDo,
  updateTask,
} from './repo';
import { exportCSV, exportJSON, importJSON, parseBackup } from './backup';
import { todayKey } from '../lib/dates';

beforeEach(async () => {
  await clearAll();
});

describe('inbox', () => {
  it('is created once', async () => {
    const a = await ensureInbox();
    const b = await ensureInbox();
    expect(a.id).toBe(b.id);
    expect(await db.lists.count()).toBe(1);
  });
  it('cannot be deleted', async () => {
    const inbox = await ensureInbox();
    await deleteList(inbox.id);
    expect(await db.lists.get(inbox.id)).toBeTruthy();
  });
});

describe('folders and lists', () => {
  it('deleting a folder moves its lists to the top level', async () => {
    const f = await createFolder('Work');
    const l = await createList('Projects', f.id);
    await deleteFolder(f.id);
    expect((await db.lists.get(l.id))?.folderId).toBeNull();
  });
  it('deleting a list deletes its tasks', async () => {
    const l = await createList('Groceries');
    await createTask({ listId: l.id, title: 'Milk' });
    await deleteList(l.id);
    expect(await db.tasks.count()).toBe(0);
  });
});

describe('tasks', () => {
  it('new tasks go to the top and tags are normalised', async () => {
    const inbox = await ensureInbox();
    const a = await createTask({ listId: inbox.id, title: 'first', tags: ['#Home', 'home', 'Big Rock'] });
    const b = await createTask({ listId: inbox.id, title: 'second' });
    expect(b.sortOrder).toBeLessThan(a.sortOrder);
    expect(a.tags).toEqual(['home', 'big-rock']);
  });

  it('subtasks are appended in the order they were added', async () => {
    const inbox = await ensureInbox();
    const p = await createTask({ listId: inbox.id, title: 'parent' });
    await createTask({ listId: inbox.id, parentId: p.id, title: 'one' });
    await createTask({ listId: inbox.id, parentId: p.id, title: 'two' });
    await createTask({ listId: inbox.id, parentId: p.id, title: 'three' });
    const subs = await db.tasks.where('parentId').equals(p.id).sortBy('sortOrder');
    expect(subs.map((s) => s.title)).toEqual(['one', 'two', 'three']);
  });

  it('completing a parent completes its subtasks; deleting cascades', async () => {
    const inbox = await ensureInbox();
    const p = await createTask({ listId: inbox.id, title: 'parent' });
    const s = await createTask({ listId: inbox.id, parentId: p.id, title: 'child' });
    await setTaskDone(p.id, true);
    expect((await db.tasks.get(s.id))?.status).toBe('done');
    await deleteTask(p.id);
    expect(await db.tasks.count()).toBe(0);
  });

  it('completing a repeating task schedules the next occurrence', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'Water plants', dueDate: todayKey(), repeat: 'daily', tags: ['home'] });
    await createTask({ listId: inbox.id, parentId: t.id, title: 'kitchen' });
    await setTaskDone(t.id, true);
    const open = await db.tasks.where('status').equals('open').toArray();
    const next = open.find((x) => x.parentId === null);
    expect(next?.title).toBe('Water plants');
    expect(next?.dueDate).not.toBe(todayKey());
    expect(next?.repeat).toBe('daily');
    expect(next?.tags).toEqual(['home']);
    expect(open.some((x) => x.parentId === next?.id && x.title === 'kitchen')).toBe(true);
    // The done copy no longer repeats
    expect((await db.tasks.get(t.id))?.repeat).toBe('none');
  });

  it('moving a task moves its subtasks; clearing the date clears the time', async () => {
    const inbox = await ensureInbox();
    const other = await createList('Other');
    const p = await createTask({ listId: inbox.id, title: 'p', dueDate: '2026-01-01', dueTime: '09:00' });
    const s = await createTask({ listId: inbox.id, parentId: p.id, title: 'c' });
    await updateTask(p.id, { listId: other.id });
    expect((await db.tasks.get(s.id))?.listId).toBe(other.id);
    await updateTask(p.id, { dueDate: null });
    expect((await db.tasks.get(p.id))?.dueTime).toBeNull();
  });

  it('renames tags everywhere', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'x', tags: ['old', 'keep'] });
    await renameTagEverywhere('old', 'New Name');
    expect((await db.tasks.get(t.id))?.tags).toEqual(['new-name', 'keep']);
  });
});

describe('backup', () => {
  it('round-trips through JSON with replace', async () => {
    const inbox = await ensureInbox();
    const f = await createFolder('Home');
    const l = await createList('Chores', f.id, '#ff6161');
    const t = await createTask({ listId: l.id, title: 'Vacuum', dueDate: '2026-09-20', priority: 5, tags: ['weekend'] });
    await createTask({ listId: inbox.id, title: 'Inbox item' });
    const json = await exportJSON();

    await clearAll();
    const r = await importJSON(json, 'replace');
    expect(r).toEqual({ folders: 1, lists: 2, tasks: 2, habits: 0, focusSessions: 0, attachments: 0 });
    expect((await db.tasks.get(t.id))?.title).toBe('Vacuum');
    expect((await db.lists.get(l.id))?.folderId).toBe(f.id);
  });

  it('merge keeps the newer copy and re-points a foreign inbox', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'original' });
    const json = await exportJSON();

    // Simulate another device: different inbox id, one extra task, and an older edit of t.
    const other = JSON.parse(json);
    other.lists[0].id = 'other-inbox';
    other.tasks[0].listId = 'other-inbox';
    other.tasks[0].title = 'older edit';
    other.tasks[0].updatedAt = 1;
    other.tasks.push({ ...other.tasks[0], id: 'new-task', title: 'from other device', updatedAt: 2 });

    await importJSON(JSON.stringify(other), 'merge');
    expect(await db.lists.count()).toBe(1);
    expect((await db.tasks.get(t.id))?.title).toBe('original');
    expect((await db.tasks.get('new-task'))?.listId).toBe(inbox.id);
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('not json')).toThrow(/valid JSON/);
    expect(() => parseBackup('{"app":"other"}')).toThrow(/not a backup/);
  });

  it('drops tasks whose list is missing and sanitises fields', () => {
    const b = parseBackup(
      JSON.stringify({
        app: 'ticktick-clone',
        folders: [],
        lists: [{ id: 'l1', name: 'L' }],
        tasks: [
          { id: 't1', listId: 'l1', title: 'ok', priority: 9, dueDate: 'nope', tags: ['A'], parentId: 'missing' },
          { id: 't2', listId: 'gone', title: 'orphan' },
        ],
      }),
    );
    expect(b.tasks).toHaveLength(1);
    expect(b.tasks[0]).toMatchObject({ priority: 0, dueDate: null, tags: ['a'], parentId: null, status: 'open' });
  });

  it('exports CSV with quoting', async () => {
    const inbox = await ensureInbox();
    await createTask({ listId: inbox.id, title: 'Say "hi", then leave', notes: 'line1\nline2' });
    const csv = await exportCSV();
    const lines = csv.split('\r\n');
    expect(lines[0].startsWith('Folder,List,Title')).toBe(true);
    expect(lines[1]).toContain('"Say ""hi"", then leave"');
  });
});

describe('places and notes', () => {
  it('a list made in a folder lives where the folder lives', async () => {
    const f = await createFolder('Trips', 'cloud');
    const inFolder = await createList('Bogota', f.id);
    const local = await createList('Groceries');
    expect(inFolder.location).toBe('cloud');
    expect(local.location).toBe('local');
  });

  it('a note has nothing to tick off or repeat', async () => {
    const l = await createList('Trips');
    const n = await createTask({ listId: l.id, kind: 'note', title: 'Trip to Bogota', notes: 'Loved Usaquén' });
    expect(n.kind).toBe('note');
    await setTaskDone(n.id, true);
    expect((await db.tasks.get(n.id))?.status).toBe('open');

    const t = await createTask({ listId: l.id, title: 'Book hotel', dueDate: '2026-12-01', repeat: 'weekly' });
    await setTaskDone(t.id, true);
    const done = await db.tasks.get(t.id);
    expect(done?.status).toBe('done');
    await updateTask(t.id, { kind: 'note' });
    expect(await db.tasks.get(t.id)).toMatchObject({ kind: 'note', status: 'open', completedAt: null, repeat: 'none' });
  });

  it('backups keep notes and where lists live', async () => {
    const f = await createFolder('Trips', 'cloud');
    const l = await createList('Bogota', f.id);
    await createTask({ listId: l.id, kind: 'note', title: 'Trip to Bogota' });
    const json = await exportJSON();
    await clearAll();
    await importJSON(json, 'replace');
    expect((await db.folders.toArray())[0].location).toBe('cloud');
    expect((await db.lists.filter((x) => x.name === 'Bogota').first())?.location).toBe('cloud');
    expect((await db.tasks.toArray())[0].kind).toBe('note');
  });
});

describe('tasks typed into the widget popup', () => {
  const base = { notes: '', dueDate: null, dueTime: null, priority: 0, reminderMinutes: null, reminderTime: null };

  it('keeps the id, list, date, priority and reminder it was given', async () => {
    const inbox = await ensureInbox();
    const list = await createList('Home');
    const made = await createTaskFromWidget({
      ...base,
      id: 'w1',
      listId: list.id,
      title: 'Call the plumber',
      notes: 'ask about the tap',
      dueDate: '2026-12-05',
      dueTime: '15:30',
      priority: 3,
      reminderMinutes: 0,
    });
    expect(made).toMatchObject({ id: 'w1', listId: list.id, dueDate: '2026-12-05', dueTime: '15:30', priority: 3, reminderMinutes: 0, status: 'open' });
    expect(inbox.id).not.toBe(list.id);
  });

  it('is not added twice when handed over again', async () => {
    const inbox = await ensureInbox();
    await createTaskFromWidget({ ...base, id: 'w2', listId: inbox.id, title: 'Once' });
    expect(await createTaskFromWidget({ ...base, id: 'w2', listId: inbox.id, title: 'Once' })).toBeNull();
    expect(await db.tasks.count()).toBe(1);
  });

  it('goes to the Inbox when its list was deleted, and drops a time or reminder without a date', async () => {
    const inbox = await ensureInbox();
    const made = await createTaskFromWidget({ ...base, id: 'w3', listId: 'gone', title: 'Lost', dueTime: '09:00', reminderMinutes: 0, priority: 2 });
    expect(made).toMatchObject({ listId: inbox.id, dueDate: null, dueTime: null, reminderMinutes: null, priority: 0 });
  });

  it('remembers the all-day reminder time, and ignores it when the task has a time', async () => {
    const inbox = await ensureInbox();
    const allDay = await createTaskFromWidget({ ...base, id: 'w4', listId: inbox.id, title: 'All day', dueDate: '2026-12-05', reminderMinutes: 0, reminderTime: '09:00' });
    expect(allDay).toMatchObject({ dueTime: null, reminderMinutes: 0, reminderTime: '09:00' });
    const timed = await createTaskFromWidget({ ...base, id: 'w5', listId: inbox.id, title: 'Timed', dueDate: '2026-12-05', dueTime: '10:00', reminderMinutes: 0, reminderTime: '09:00' });
    expect(timed).toMatchObject({ dueTime: '10:00', reminderMinutes: 0, reminderTime: null });
  });
});

describe('moving lists and folders between Local and Cloud', () => {
  it('moves a list, and its tasks stay with it', async () => {
    const list = await createList('Groceries');
    const task = await createTask({ listId: list.id, title: 'Milk' });
    await setListLocation(list.id, 'cloud');
    expect((await db.lists.get(list.id))?.location).toBe('cloud');
    expect((await db.tasks.get(task.id))?.listId).toBe(list.id);
    await setListLocation(list.id, 'local');
    expect((await db.lists.get(list.id))?.location).toBe('local');
  });

  it('takes a list out of a folder that stays behind, or into one in the new place', async () => {
    const localFolder = await createFolder('Home');
    const cloudFolder = await createFolder('Family', 'cloud');
    const list = await createList('Chores', localFolder.id);
    await setListLocation(list.id, 'cloud');
    expect(await db.lists.get(list.id)).toMatchObject({ location: 'cloud', folderId: null });
    await setListLocation(list.id, 'cloud', cloudFolder.id);
    expect(await db.lists.get(list.id)).toMatchObject({ location: 'cloud', folderId: cloudFolder.id });
  });

  it('never moves the Inbox', async () => {
    const inbox = await ensureInbox();
    await setListLocation(inbox.id, 'cloud');
    expect((await db.lists.get(inbox.id))?.location ?? 'local').toBe('local');
  });

  it('moves a folder with all its lists', async () => {
    const folder = await createFolder('Trips');
    const a = await createList('Peru', folder.id);
    const b = await createList('Chile', folder.id);
    await setFolderLocation(folder.id, 'cloud');
    expect((await db.folders.get(folder.id))?.location).toBe('cloud');
    expect((await db.lists.get(a.id))?.location).toBe('cloud');
    expect((await db.lists.get(b.id))?.location).toBe('cloud');
  });
});

describe("won't do", () => {
  it('is neither open nor done, and can be put back', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'Renew gym membership', dueDate: '2026-12-10', reminderMinutes: 0 });
    await setTaskWontDo(t.id, true);
    expect(await db.tasks.get(t.id)).toMatchObject({ status: 'wontdo' });
    expect((await db.tasks.get(t.id))?.completedAt).toBeGreaterThan(0);
    await setTaskWontDo(t.id, false);
    expect(await db.tasks.get(t.id)).toMatchObject({ status: 'open', completedAt: null });
  });

  it('takes the open subtasks along, and ticking a won’t-do task puts it back to done', async () => {
    const inbox = await ensureInbox();
    const parent = await createTask({ listId: inbox.id, title: 'Plan trip' });
    const sub = await createTask({ listId: inbox.id, parentId: parent.id, title: 'Book hotel' });
    const doneSub = await createTask({ listId: inbox.id, parentId: parent.id, title: 'Pick dates' });
    await setTaskDone(doneSub.id, true);
    await setTaskWontDo(parent.id, true);
    expect((await db.tasks.get(sub.id))?.status).toBe('wontdo');
    expect((await db.tasks.get(doneSub.id))?.status).toBe('done'); // what was already done stays done
    await setTaskDone(parent.id, true);
    expect((await db.tasks.get(parent.id))?.status).toBe('done');
  });

  it('moves a repeating task on to its next date, like completing it does', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'Water the plants', dueDate: todayKey(), repeat: 'weekly' });
    await setTaskWontDo(t.id, true);
    const all = await db.tasks.toArray();
    expect(all.filter((x) => x.status === 'wontdo')).toHaveLength(1);
    const next = all.find((x) => x.status === 'open');
    expect(next).toMatchObject({ title: 'Water the plants', repeat: 'weekly' });
    expect(next!.dueDate! > t.dueDate!).toBe(true);
  });

  it('leaves notes alone, and several tasks can be marked at once', async () => {
    const inbox = await ensureInbox();
    const note = await createTask({ listId: inbox.id, title: 'Ideas', kind: 'note' });
    const a = await createTask({ listId: inbox.id, title: 'A' });
    const b = await createTask({ listId: inbox.id, title: 'B' });
    await setTaskWontDo(note.id, true);
    expect((await db.tasks.get(note.id))?.status).toBe('open');
    await setTasksWontDo([a.id, b.id]);
    expect((await db.tasks.get(a.id))?.status).toBe('wontdo');
    expect((await db.tasks.get(b.id))?.status).toBe('wontdo');
  });

  it('is refused in a list shared to view only', async () => {
    const list = await createList('Theirs', null, null, 'shared');
    await db.lists.update(list.id, { access: 'view' });
    await db.tasks.add({ id: 'vt', listId: list.id, parentId: null, kind: 'task', title: 'x', notes: '', status: 'open', completedAt: null, dueDate: null, dueTime: null, priority: 0, tags: [], repeat: 'none', sortOrder: 0, createdAt: 1, updatedAt: 1 });
    await expect(setTaskWontDo('vt', true)).rejects.toThrow(/view only/);
  });

  it('survives a backup and restore', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'Skip it' });
    await setTaskWontDo(t.id, true);
    const text = await exportJSON();
    await clearAll();
    await importJSON(text, 'replace');
    expect((await db.tasks.get(t.id))?.status).toBe('wontdo');
  });
});

describe('reordering lists and folders (side panel drag)', () => {
  it('places an item before or after another, or at the end', async () => {
    const { placeAmong } = await import('./repo');
    expect(placeAmong(['a', 'b', 'c'], 'c', 'a', false)).toEqual(['c', 'a', 'b']);
    expect(placeAmong(['a', 'b', 'c'], 'a', 'c', true)).toEqual(['b', 'c', 'a']);
    expect(placeAmong(['a', 'b'], 'x', null, true)).toEqual(['a', 'b', 'x']);
  });

  it('numbers lists in the new order; someone else’s list changes only here (not sent)', async () => {
    const { createList, reorderLists, reorderFolders, createFolder } = await import('./repo');
    const { db } = await import('./db');
    const a = await createList('A');
    const b = await createList('B');
    const theirs = await createList('Theirs');
    await db.lists.update(theirs.id, { access: 'edit', updatedAt: 5 });
    await reorderLists([theirs.id, b.id, a.id]);
    const rows = await db.lists.bulkGet([theirs.id, b.id, a.id]);
    expect(rows.map((l) => l!.sortOrder)).toEqual([0, 1, 2]);
    expect(rows[0]!.updatedAt).toBe(5);
    expect(rows[2]!.updatedAt).toBeGreaterThan(a.updatedAt - 1);
    const f1 = await createFolder('One');
    const f2 = await createFolder('Two');
    await reorderFolders([f2.id, f1.id]);
    expect((await db.folders.get(f2.id))!.sortOrder).toBe(0);
    expect((await db.folders.get(f1.id))!.sortOrder).toBe(1);
  });
});
