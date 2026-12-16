import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { addAttachments, attachmentsOf, deleteAttachment, updateAttachment } from './attachments';
import { clearAll, createList, createTask, deleteTask, setTaskDone, updateTask } from './repo';
import { setCurrentAccount } from './account';
import { discardChanges, takeSnapshot, trackEdits, unsavedChanges } from './editSession';

const bytes = (...b: number[]) => new Uint8Array(b).buffer;

beforeEach(async () => {
  await clearAll();
  setCurrentAccount(null);
});

async function open(taskId: string) {
  const tracker = trackEdits(taskId);
  const snap = (await takeSnapshot(taskId))!;
  return { snap, touched: tracker.touched, stop: tracker.stop };
}

describe('"Save your changes?" in the task editor', () => {
  it('sees no changes when nothing was changed, or a change was changed back', async () => {
    const list = await createList('Home');
    const t = await createTask({ listId: list.id, title: 'Paint', priority: 0 });
    const s = await open(t.id);
    expect(await unsavedChanges(s.snap, s.touched)).toBe(false);
    await updateTask(t.id, { priority: 5 });
    expect(await unsavedChanges(s.snap, s.touched)).toBe(true);
    await updateTask(t.id, { priority: 0 });
    expect(await unsavedChanges(s.snap, s.touched)).toBe(false);
    s.stop();
  });

  it('does not count changes that came from the cloud', async () => {
    const list = await createList('Home');
    const t = await createTask({ listId: list.id, title: 'Paint' });
    const s = await open(t.id);
    await db.tasks.update(t.id, { title: 'Paint the fence', updatedAt: Date.now() }); // as the sync writes it
    expect(await unsavedChanges(s.snap, s.touched)).toBe(false);
    s.stop();
  });

  it('Discard puts back the fields changed here, and leaves alone what changed elsewhere', async () => {
    const list = await createList('Home');
    const other = await createList('Work');
    const t = await createTask({ listId: list.id, title: 'Paint', notes: 'white', dueDate: '2026-12-20', dueTime: '10:00', tags: ['house'] });
    const s = await open(t.id);
    await updateTask(t.id, { title: 'Paint it blue', notes: 'blue', dueDate: null, tags: ['house', 'blue'], listId: other.id });
    await db.tasks.update(t.id, { priority: 5 }); // someone else, meanwhile
    expect(await unsavedChanges(s.snap, s.touched)).toBe(true);
    await discardChanges(s.snap, s.touched);
    const back = (await db.tasks.get(t.id))!;
    expect(back).toMatchObject({ title: 'Paint', notes: 'white', dueDate: '2026-12-20', dueTime: '10:00', tags: ['house'], listId: list.id, priority: 5 });
    s.stop();
  });

  it('Discard removes subtasks added here, brings back removed ones, and undoes ticks and renames', async () => {
    const list = await createList('Home');
    const t = await createTask({ listId: list.id, title: 'Trip' });
    const keep = await createTask({ listId: list.id, parentId: t.id, title: 'Tickets' });
    const gone = await createTask({ listId: list.id, parentId: t.id, title: 'Hotel' });
    const s = await open(t.id);
    await createTask({ listId: list.id, parentId: t.id, title: 'Car' });
    await deleteTask(gone.id);
    await setTaskDone(keep.id, true);
    await updateTask(keep.id, { title: 'Train tickets' });
    expect(await unsavedChanges(s.snap, s.touched)).toBe(true);
    await discardChanges(s.snap, s.touched);
    const subs = await db.tasks.where('parentId').equals(t.id).toArray();
    expect(subs.map((x) => [x.title, x.status]).sort()).toEqual([
      ['Hotel', 'open'],
      ['Tickets', 'open'],
    ]);
    expect(await unsavedChanges(s.snap, s.touched)).toBe(false);
    s.stop();
  });

  it('Discard removes attachments added here, brings back removed ones, and undoes an edited page', async () => {
    const list = await createList('Home');
    const t = await createTask({ listId: list.id, title: 'Plan' });
    const [pageA, photo] = await addAttachments(t.id, [
      { name: 'page.png', type: 'image/png', data: bytes(1) },
      { name: 'photo.jpg', type: 'image/jpeg', data: bytes(2) },
    ]);
    const s = await open(t.id);
    await addAttachments(t.id, [{ name: 'new.jpg', type: 'image/jpeg', data: bytes(3) }]);
    await deleteAttachment(photo.id);
    await new Promise((r) => setTimeout(r, 5));
    await updateAttachment(pageA.id, { data: bytes(9, 9) });
    expect(await unsavedChanges(s.snap, s.touched)).toBe(true);
    await discardChanges(s.snap, s.touched);
    const atts = await attachmentsOf(t.id);
    expect(atts.map((a) => a.name).sort()).toEqual(['page.png', 'photo.jpg']);
    expect(Array.from(new Uint8Array(atts.find((a) => a.id === pageA.id)!.data))).toEqual([1]);
    s.stop();
  });

  it('Discard leaves alone attachments and subtasks that arrived from the cloud meanwhile', async () => {
    const list = await createList('Home');
    const t = await createTask({ listId: list.id, title: 'Plan' });
    const s = await open(t.id);
    const [mine] = await addAttachments(t.id, [{ name: 'mine.jpg', type: 'image/jpeg', data: bytes(1) }]);
    // As the sync writes them: straight into the database, not through the editor.
    await db.attachments.put({ ...mine, id: 'theirs', name: 'theirs.png', createdAt: 1, updatedAt: 1, dataAt: 1 });
    await db.tasks.add({ ...t, id: 'their-sub', parentId: t.id, title: 'Theirs' });
    expect(await unsavedChanges(s.snap, s.touched)).toBe(true);
    await discardChanges(s.snap, s.touched);
    expect((await attachmentsOf(t.id)).map((a) => a.id)).toEqual(['theirs']);
    expect(await db.tasks.get('their-sub')).toBeTruthy();
    s.stop();
  });

  it('does not ask to save when the only difference came from the cloud', async () => {
    const list = await createList('Home');
    const t = await createTask({ listId: list.id, title: 'Plan' });
    const s = await open(t.id);
    // Added and removed again here (attachments were touched), while one arrived from the cloud.
    const [mine] = await addAttachments(t.id, [{ name: 'mine.jpg', type: 'image/jpeg', data: bytes(1) }]);
    await deleteAttachment(mine.id);
    await db.attachments.put({ ...mine, id: 'theirs', name: 'theirs.png', createdAt: 1, updatedAt: 1, dataAt: 1 });
    expect(await unsavedChanges(s.snap, s.touched)).toBe(false);
    s.stop();
  });

  it('records who edited a task, and that adding an attachment is an edit', async () => {
    const list = await createList('Home');
    setCurrentAccount('u1');
    const t = await createTask({ listId: list.id, title: 'Paint' });
    expect(t.updatedBy).toBe('u1');
    setCurrentAccount('u2');
    await updateTask(t.id, { notes: 'blue' });
    expect((await db.tasks.get(t.id))?.updatedBy).toBe('u2');
    setCurrentAccount('u3');
    await addAttachments(t.id, [{ name: 'a.jpg', type: 'image/jpeg', data: bytes(1) }]);
    expect((await db.tasks.get(t.id))?.updatedBy).toBe('u3');
  });
});
