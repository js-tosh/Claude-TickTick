import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { clearAll, createFolder, createList, createTask, deleteList, ensureInbox, setTaskDone, updateList } from '../db/repo';
import type { Kind, RemoteStore } from './remote';
import type { SyncDoc } from './syncPlan';
import { purgeCloudData, startEngine, syncStatus, type Engine } from './sync';

/** A stand-in for Firestore: keeps documents in memory and answers listeners like the real thing. */
class FakeCloud implements RemoteStore {
  docs: Record<Kind, Map<string, SyncDoc>> = { folders: new Map(), lists: new Map(), tasks: new Map() };
  listener: ((kind: Kind, docs: SyncDoc[], trusted: boolean) => void) | null = null;
  commits = 0;
  refuse: string | null = null;
  trusted = true;

  async listen(_uid: string, onData: (kind: Kind, docs: SyncDoc[], trusted: boolean) => void) {
    this.listener = onData;
    for (const kind of ['folders', 'lists', 'tasks'] as Kind[]) this.emit(kind);
    return () => {
      this.listener = null;
    };
  }
  emit(kind: Kind) {
    this.listener?.(kind, [...this.docs[kind].values()], this.trusted);
  }
  async commit(_uid: string, kind: Kind, set: SyncDoc[], del: string[]) {
    this.commits++;
    if (this.refuse) throw Object.assign(new Error('nope'), { code: this.refuse });
    for (const d of set) this.docs[kind].set(d.id, { ...d, ownerId: 'u1' });
    for (const id of del) this.docs[kind].delete(id);
    this.emit(kind);
  }
  /** Something another phone did. */
  remoteSet(kind: Kind, d: SyncDoc) {
    this.docs[kind].set(d.id, d);
    this.emit(kind);
  }
  remoteDelete(kind: Kind, id: string) {
    this.docs[kind].delete(id);
    this.emit(kind);
  }
}

async function until(check: () => boolean | Promise<boolean>, what: string, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`timed out waiting for ${what}`);
}

let cloud: FakeCloud;
let engine: Engine | null = null;

beforeEach(async () => {
  await clearAll();
  cloud = new FakeCloud();
});
afterEach(() => {
  engine?.stop();
  engine = null;
});

const start = () => (engine = startEngine(cloud, 'u1'));

describe('cloud sync', () => {
  it('sends cloud lists, folders, tasks and notes up, and never local ones', async () => {
    const inbox = await ensureInbox();
    const folder = await createFolder('Family', 'cloud');
    const list = await createList('Groceries', folder.id, null, 'cloud');
    const task = await createTask({ listId: list.id, title: 'Milk', priority: 3, dueDate: '2026-12-05', dueTime: '09:30', reminderMinutes: 0 });
    const note = await createTask({ listId: list.id, title: 'Trip to Bogota', kind: 'note', notes: 'flights, hotel' });
    await createTask({ listId: inbox.id, title: 'Private' });
    const local = await createList('Local list');
    await createTask({ listId: local.id, title: 'Also private' });

    start();
    await until(() => cloud.docs.tasks.size === 2, 'tasks in the cloud');
    expect([...cloud.docs.tasks.keys()].sort()).toEqual([task.id, note.id].sort());
    expect(cloud.docs.lists.get(list.id)).toMatchObject({ name: 'Groceries', location: 'cloud', ownerId: 'u1' });
    expect(cloud.docs.folders.has(folder.id)).toBe(true);
    expect(cloud.docs.lists.size).toBe(1);
    expect(cloud.docs.tasks.get(note.id)).toMatchObject({ kind: 'note', notes: 'flights, hotel' });
    await until(() => syncStatus.get().phase === 'synced' && syncStatus.get().pending === 0, 'synced');
    expect(await db.syncShadow.count()).toBe(4);
  });

  it('brings down what is in the account, as cloud items', async () => {
    cloud.remoteSet('lists', { id: 'L1', name: 'Shared flat', folderId: null, color: null, sortOrder: 1, isInbox: false, location: 'cloud', createdAt: 1, updatedAt: 10, ownerId: 'u1' });
    cloud.remoteSet('tasks', { id: 'T1', listId: 'L1', parentId: null, title: 'Pay rent', notes: '', status: 'open', completedAt: null, dueDate: null, dueTime: null, priority: 1, tags: [], repeat: 'none', sortOrder: 0, createdAt: 1, updatedAt: 11, ownerId: 'u1' });
    start();
    await until(async () => !!(await db.tasks.get('T1')), 'the task to arrive');
    expect(await db.lists.get('L1')).toMatchObject({ name: 'Shared flat', location: 'cloud' });
    expect(await db.tasks.get('T1')).toMatchObject({ title: 'Pay rent', priority: 1 });
    expect(await db.tasks.get('T1')).not.toHaveProperty('ownerId');
  });

  it('sends later edits, and takes edits made elsewhere', async () => {
    const list = await createList('Home', null, null, 'cloud');
    const task = await createTask({ listId: list.id, title: 'Fix tap' });
    start();
    await until(() => cloud.docs.tasks.has(task.id), 'first upload');

    await setTaskDone(task.id, true);
    await until(() => cloud.docs.tasks.get(task.id)?.status === 'done', 'the edit to reach the cloud');

    cloud.remoteSet('tasks', { ...(cloud.docs.tasks.get(task.id) as SyncDoc), title: 'Fix the kitchen tap', updatedAt: Date.now() + 5000 });
    await until(async () => (await db.tasks.get(task.id))?.title === 'Fix the kitchen tap', 'the edit from elsewhere');
  });

  it('deletes in the cloud what is deleted here, and here what is deleted elsewhere', async () => {
    const list = await createList('Trips', null, null, 'cloud');
    const a = await createTask({ listId: list.id, title: 'Pack' });
    const other = await createList('Work', null, null, 'cloud');
    start();
    await until(() => cloud.docs.tasks.has(a.id) && cloud.docs.lists.has(other.id), 'upload');
    await until(async () => (await db.syncShadow.count()) === 3, 'confirmation');

    await deleteList(list.id);
    await until(() => !cloud.docs.lists.has(list.id) && !cloud.docs.tasks.has(a.id), 'the delete to reach the cloud');

    cloud.remoteDelete('lists', other.id);
    await until(async () => !(await db.lists.get(other.id)), 'the delete from elsewhere');
  });

  it('keeps everything when the cloud has not really answered yet (offline start)', async () => {
    const list = await createList('Keep me', null, null, 'cloud');
    const task = await createTask({ listId: list.id, title: 'Still here' });
    await db.syncShadow.bulkPut([
      { key: `lists:${list.id}`, at: list.updatedAt },
      { key: `tasks:${task.id}`, at: task.updatedAt },
    ]);
    cloud.trusted = false; // only a cache answered, and it is empty
    start();
    await new Promise((r) => setTimeout(r, 700));
    expect(await db.tasks.get(task.id)).toBeTruthy();
    expect(await db.lists.get(list.id)).toBeTruthy();
    expect(cloud.commits).toBe(0);
  });

  it('removes the cloud copy when a list is moved back to local, and keeps the local one', async () => {
    const list = await createList('Moveable', null, null, 'cloud');
    const task = await createTask({ listId: list.id, title: 'Goes along' });
    start();
    await until(() => cloud.docs.tasks.has(task.id), 'upload');
    await until(async () => (await db.syncShadow.count()) === 2, 'confirmation');

    await updateList(list.id, { location: 'local' });
    await until(() => !cloud.docs.lists.has(list.id) && !cloud.docs.tasks.has(task.id), 'the cloud copy to go');
    expect(await db.tasks.get(task.id)).toBeTruthy();
    expect(await db.lists.get(list.id)).toMatchObject({ location: 'local' });
  });

  it('does not mark anything in sync while the cloud has not confirmed, and tells why a refusal happened', async () => {
    cloud.refuse = 'permission-denied';
    const list = await createList('Refused', null, null, 'cloud');
    start();
    await until(() => syncStatus.get().phase === 'error', 'the error');
    expect(syncStatus.get().error).toMatch(/security rules/);
    expect(await db.syncShadow.count()).toBe(0);
    expect(list.id).toBeTruthy();
  });

  it('purging removes only cloud items from this phone', async () => {
    const inbox = await ensureInbox();
    await createTask({ listId: inbox.id, title: 'Local task' });
    const list = await createList('Cloudy', null, null, 'cloud');
    await createTask({ listId: list.id, title: 'Cloud task' });
    await purgeCloudData();
    expect(await db.tasks.count()).toBe(1);
    expect(await db.lists.count()).toBe(1);
    expect(await db.syncShadow.count()).toBe(0);
  });
});
