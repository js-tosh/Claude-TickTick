import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { clearAll, createFolder, createList, createTask, deleteList, ensureInbox, moveLists, setTaskDone, updateList, updateTask } from '../db/repo';
import type { Kind, RemoteHandlers, RemoteStore, RemoteWatch, Source } from './remote';
import type { SyncDoc } from './syncPlan';
import { folderForSharedList, purgeCloudData, startEngine, syncStatus, type Engine } from './sync';

const ME = { uid: 'u1', email: 'me@x.com', name: 'Me' };

/**
 * A stand-in for Firestore: keeps documents in memory and answers listeners the way the real queries do
 * (own = I am the owner; member = I am in memberIds; a shared list's tasks = its listId). It does not
 * check security rules; those have their own tests (rules-test/).
 */
class FakeCloud implements RemoteStore {
  docs: Record<Kind, Map<string, SyncDoc>> = { folders: new Map(), lists: new Map(), tasks: new Map() };
  handlers: RemoteHandlers | null = null;
  uid = '';
  shared = new Set<string>();
  commits: { kind: Kind; set: SyncDoc[]; del: string[]; leave: string[] }[] = [];
  refuse: string | null = null;
  trusted = true;

  async listen(uid: string, handlers: RemoteHandlers): Promise<RemoteWatch> {
    this.uid = uid;
    this.handlers = handlers;
    this.emitAll();
    return {
      stop: () => {
        this.handlers = null;
      },
      watchSharedLists: (ids) => {
        this.shared = new Set(ids);
        for (const id of ids) this.emitTasks(`list:${id}`);
      },
    };
  }

  private send(kind: Kind, source: Source, docs: SyncDoc[]) {
    this.handlers?.onData(kind, source, docs, this.trusted);
  }
  private emitTasks(source: Source) {
    const all = [...this.docs.tasks.values()];
    if (source === 'own') this.send('tasks', 'own', all.filter((t) => t.ownerId === this.uid));
    else this.send('tasks', source, all.filter((t) => `list:${t.listId}` === source));
  }
  emit(kind: Kind) {
    if (kind === 'tasks') {
      this.emitTasks('own');
      for (const id of this.shared) this.emitTasks(`list:${id}`);
      return;
    }
    const all = [...this.docs[kind].values()];
    this.send(kind, 'own', all.filter((d) => d.ownerId === this.uid));
    this.send(kind, 'member', all.filter((d) => (d.memberIds as string[] | undefined)?.includes(this.uid)));
  }
  emitAll() {
    for (const kind of ['folders', 'lists', 'tasks'] as Kind[]) this.emit(kind);
  }

  async commit(uid: string, kind: Kind, set: SyncDoc[], del: string[], leave: string[]) {
    this.commits.push({ kind, set, del, leave });
    if (this.refuse) throw Object.assign(new Error('nope'), { code: this.refuse });
    for (const d of set) this.docs[kind].set(d.id, { ...d });
    for (const id of del) this.docs[kind].delete(id);
    for (const id of leave) {
      const d = this.docs[kind].get(id);
      if (!d) continue;
      const people = { ...(d.people as Record<string, unknown>) };
      delete people[uid];
      this.docs[kind].set(id, { ...d, people, memberIds: (d.memberIds as string[]).filter((m) => m !== uid), updatedAt: Date.now() });
    }
    this.emit(kind);
    if (leave.length) this.emit('lists');
  }

  /** Something another person or phone did. */
  remoteSet(kind: Kind, d: SyncDoc) {
    this.docs[kind].set(d.id, d);
    this.emit(kind);
    if (kind === 'lists') this.emit('tasks');
  }
  remoteDelete(kind: Kind, id: string) {
    this.docs[kind].delete(id);
    this.emit(kind);
    if (kind === 'lists') this.emit('tasks');
  }
  get tasksCommitted() {
    return this.commits.filter((c) => c.kind === 'tasks');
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

const start = () => (engine = startEngine(cloud, ME));

/** A list another person (uid "u2") owns and shared with me. */
const theirList = (role: 'view' | 'edit', extra: Record<string, unknown> = {}): SyncDoc => ({
  id: 'SL',
  name: 'Flat',
  folderId: null,
  color: null,
  sortOrder: 7,
  isInbox: false,
  createdAt: 1,
  updatedAt: 10,
  ownerId: 'u2',
  ownerName: 'Lucia',
  ownerEmail: 'lucia@x.com',
  people: { u1: { email: 'me@x.com', name: 'Me', role } },
  memberIds: ['u2', 'u1'],
  schema: 2,
  ...extra,
});
const theirTask = (id: string, extra: Record<string, unknown> = {}): SyncDoc => ({
  id,
  listId: 'SL',
  parentId: null,
  title: id,
  notes: '',
  status: 'open',
  completedAt: null,
  dueDate: null,
  dueTime: null,
  priority: 0,
  tags: [],
  repeat: 'none',
  sortOrder: 0,
  createdAt: 1,
  updatedAt: 11,
  ownerId: 'u2',
  ...extra,
});

describe('cloud sync: my own lists', () => {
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
    expect(cloud.docs.tasks.get(task.id)).toMatchObject({ ownerId: 'u1' });
    expect(cloud.docs.lists.get(list.id)).toMatchObject({ name: 'Groceries', ownerId: 'u1', ownerEmail: 'me@x.com', people: {}, memberIds: ['u1'], schema: 2 });
    expect(cloud.docs.lists.get(list.id)).not.toHaveProperty('location');
    expect(cloud.docs.folders.has(folder.id)).toBe(true);
    expect(cloud.docs.lists.size).toBe(1);
    expect(cloud.docs.tasks.get(note.id)).toMatchObject({ kind: 'note', notes: 'flights, hotel' });
    await until(() => syncStatus.get().phase === 'synced' && syncStatus.get().pending === 0, 'synced');
    expect(await db.syncShadow.count()).toBe(4);
  });

  it('brings down what is in the account, as cloud items of mine', async () => {
    cloud.remoteSet('lists', { id: 'L1', name: 'My flat', folderId: null, color: null, sortOrder: 1, isInbox: false, createdAt: 1, updatedAt: 10, ownerId: 'u1', people: {}, memberIds: ['u1'] });
    cloud.remoteSet('tasks', theirTask('T1', { listId: 'L1', title: 'Pay rent', ownerId: 'u1', priority: 1 }));
    start();
    await until(async () => !!(await db.tasks.get('T1')), 'the task to arrive');
    expect(await db.lists.get('L1')).toMatchObject({ name: 'My flat', location: 'cloud', ownerId: 'u1' });
    expect(await db.lists.get('L1')).not.toHaveProperty('access');
    expect(await db.tasks.get('T1')).toMatchObject({ title: 'Pay rent', priority: 1 });
    expect(await db.tasks.get('T1')).not.toHaveProperty('ownerId');
    expect(await db.tasks.get('T1')).not.toHaveProperty('memberIds');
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
    expect(cloud.commits.length).toBe(0);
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

  it('rewrites documents saved before sharing existed, so they can be shared', async () => {
    const list = await createList('Old list', null, null, 'cloud');
    const task = await createTask({ listId: list.id, title: 'Old task' });
    // Saved by the first cloud version: no people, no memberIds.
    cloud.docs.lists.set(list.id, { ...(list as unknown as SyncDoc), ownerId: 'u1', location: undefined });
    cloud.docs.tasks.set(task.id, { ...(task as unknown as SyncDoc), ownerId: 'u1' });
    await db.syncShadow.bulkPut([
      { key: `lists:${list.id}`, at: list.updatedAt },
      { key: `tasks:${task.id}`, at: task.updatedAt },
    ]);
    start();
    await until(() => Array.isArray(cloud.docs.lists.get(list.id)?.memberIds), 'the list to be rewritten');
    expect(cloud.docs.lists.get(list.id)).toMatchObject({ memberIds: ['u1'], people: {}, schema: 2 });
    expect(await db.tasks.get(task.id)).toBeTruthy(); // nothing was deleted on the way
  });

  it('purging removes only cloud and shared items from this phone', async () => {
    const inbox = await ensureInbox();
    await createTask({ listId: inbox.id, title: 'Local task' });
    const list = await createList('Cloudy', null, null, 'cloud');
    await createTask({ listId: list.id, title: 'Cloud task' });
    const shared = await createList('Theirs', null, null, 'shared');
    await createTask({ listId: shared.id, title: 'Their task' });
    await purgeCloudData();
    expect(await db.tasks.count()).toBe(1);
    expect(await db.lists.count()).toBe(1);
    expect(await db.syncShadow.count()).toBe(0);
  });
});

describe('cloud sync: sharing', () => {
  it('shows a list shared with me, read from the owner, with my role and its tasks', async () => {
    cloud.remoteSet('lists', theirList('edit'));
    cloud.remoteSet('tasks', theirTask('ST1'));
    start();
    await until(async () => !!(await db.tasks.get('ST1')), 'the shared task');
    expect(await db.lists.get('SL')).toMatchObject({ name: 'Flat', location: 'shared', access: 'edit', ownerId: 'u2', ownerName: 'Lucia' });
    expect(await db.lists.get('SL')).not.toHaveProperty('memberIds');
    expect(await db.tasks.get('ST1')).toMatchObject({ listId: 'SL', title: 'ST1' });
    expect(cloud.commits).toEqual([]); // nothing of theirs is written back
  });

  it('"Exclude from All Items" on a list shared with me is my own choice: the owner’s doesn’t decide it, and mine is kept', async () => {
    cloud.remoteSet('lists', theirList('edit', { excludeFromAll: true }));
    start();
    await until(async () => !!(await db.lists.get('SL')), 'the shared list');
    expect((await db.lists.get('SL'))?.excludeFromAll).toBeFalsy();
    await db.lists.update('SL', { excludeFromAll: true }); // as setExcludeFromAll does for someone else's list
    cloud.remoteSet('lists', theirList('edit', { name: 'Flat (renamed)', updatedAt: 20, excludeFromAll: false }));
    await until(async () => (await db.lists.get('SL'))?.name === 'Flat (renamed)', 'the owner’s rename');
    expect((await db.lists.get('SL'))?.excludeFromAll).toBe(true);
    expect(cloud.commits.filter((c) => c.kind === 'lists')).toEqual([]);
  });

  it('with the edit role, my changes to its tasks are sent, still owned by the list’s owner', async () => {
    cloud.remoteSet('lists', theirList('edit'));
    cloud.remoteSet('tasks', theirTask('ST1'));
    start();
    await until(async () => !!(await db.tasks.get('ST1')), 'the shared task');
    await updateTask('ST1', { title: 'Milk and eggs' });
    await until(() => cloud.docs.tasks.get('ST1')?.title === 'Milk and eggs', 'my edit in the cloud');
    expect(cloud.docs.tasks.get('ST1')).toMatchObject({ ownerId: 'u2', listId: 'SL' });

    const mine = await createTask({ listId: 'SL', title: 'Added by me' });
    await until(() => cloud.docs.tasks.has(mine.id), 'my new task in the cloud');
    expect(cloud.docs.tasks.get(mine.id)).toMatchObject({ ownerId: 'u2' });
  });

  it('with the view role, nothing I do to its tasks is sent, and it is put back as the owner has it', async () => {
    cloud.remoteSet('lists', theirList('view'));
    cloud.remoteSet('tasks', theirTask('ST1'));
    start();
    await until(async () => !!(await db.tasks.get('ST1')), 'the shared task');
    await db.tasks.update('ST1', { title: 'sneaky edit', updatedAt: Date.now() }); // bypassing the app's own guard
    await until(async () => (await db.tasks.get('ST1'))?.title === 'ST1', 'the edit to be undone');
    expect(cloud.tasksCommitted).toEqual([]);
  });

  it('never writes changes to a list someone else owns, and keeps my own order and open/closed choices', async () => {
    cloud.remoteSet('folders', { id: 'SF', name: 'Shared folder', sortOrder: 3, collapsed: false, createdAt: 1, updatedAt: 10, ownerId: 'u2', people: { u1: { email: 'me@x.com', role: 'view' } }, memberIds: ['u2', 'u1'] });
    start();
    await until(async () => !!(await db.folders.get('SF')), 'the shared folder');
    await db.folders.update('SF', { collapsed: true, sortOrder: 99, updatedAt: Date.now() }); // my choices
    await until(async () => (await db.folders.get('SF'))?.updatedAt === 10, 'it to settle back to the owner’s version');
    expect(await db.folders.get('SF')).toMatchObject({ collapsed: true, sortOrder: 99, access: 'view', location: 'shared' });
    expect(cloud.commits).toEqual([]);
  });

  it('sends the people I share my own list with, and who may see it', async () => {
    const list = await createList('Family list', null, null, 'cloud');
    start();
    await until(() => cloud.docs.lists.has(list.id), 'upload');
    await updateList(list.id, { people: { u2: { email: 'lucia@x.com', name: 'Lucia', role: 'edit' } } });
    await until(() => (cloud.docs.lists.get(list.id)?.memberIds as string[] | undefined)?.includes('u2') === true, 'sharing to reach the cloud');
    expect(cloud.docs.lists.get(list.id)).toMatchObject({ ownerId: 'u1', memberIds: ['u1', 'u2'], people: { u2: { role: 'edit' } } });
  });

  it('deleting a shared list here leaves it, and does not delete its tasks for the owner', async () => {
    cloud.remoteSet('lists', theirList('edit'));
    cloud.remoteSet('tasks', theirTask('ST1'));
    start();
    await until(async () => !!(await db.tasks.get('ST1')), 'the shared task');
    await until(async () => (await db.syncShadow.count()) === 2, 'shadows');

    await deleteList('SL'); // local delete, as the "Leave list" button does
    await until(() => cloud.commits.some((c) => c.leave.includes('SL')), 'the leave to be sent');
    expect(cloud.docs.lists.get('SL')).toMatchObject({ ownerId: 'u2', memberIds: ['u2'] });
    expect(cloud.docs.tasks.has('ST1')).toBe(true);
    expect(cloud.tasksCommitted).toEqual([]);
    await until(async () => (await db.syncShadow.count()) === 0, 'the bookkeeping to be cleared');
    expect(await db.tasks.get('ST1')).toBeUndefined();
  });

  it('removes a list from this phone when its owner stops sharing it', async () => {
    cloud.remoteSet('lists', theirList('edit'));
    cloud.remoteSet('tasks', theirTask('ST1'));
    start();
    await until(async () => !!(await db.tasks.get('ST1')), 'the shared task');
    cloud.remoteSet('lists', theirList('edit', { people: {}, memberIds: ['u2'] })); // no longer a member
    await until(async () => !(await db.lists.get('SL')) && !(await db.tasks.get('ST1')), 'the list to go');
  });

  it('follows a change of role', async () => {
    cloud.remoteSet('lists', theirList('edit'));
    start();
    await until(async () => (await db.lists.get('SL'))?.access === 'edit', 'edit access');
    cloud.remoteSet('lists', theirList('view', { updatedAt: 20 }));
    await until(async () => (await db.lists.get('SL'))?.access === 'view', 'view access');
  });
});

describe('cloud sync: where a list shared with me sits', () => {
  /** Their folder, shared with me too. */
  const theirFolder = (): SyncDoc => ({
    id: 'OF',
    name: 'Home',
    sortOrder: 1,
    collapsed: false,
    createdAt: 1,
    updatedAt: 10,
    ownerId: 'u2',
    ownerName: 'Lucia',
    ownerEmail: 'lucia@x.com',
    people: { u1: { email: 'me@x.com', name: 'Me', role: 'edit' } },
    memberIds: ['u2', 'u1'],
    schema: 2,
  });

  it('shows a list shared on its own at the top level, not under its owner\'s folder that I do not have (the bug)', async () => {
    cloud.remoteSet('lists', theirList('edit', { folderId: 'OF' }));
    cloud.remoteSet('tasks', theirTask('ST1'));
    start();
    await until(async () => !!(await db.tasks.get('ST1')), 'the shared task');
    expect(await db.lists.get('SL')).toMatchObject({ location: 'shared', folderId: null });
  });

  it('puts it in its owner\'s folder when that folder is shared with me too, so we work in the same folder', async () => {
    cloud.remoteSet('folders', theirFolder());
    cloud.remoteSet('lists', theirList('edit', { folderId: 'OF' }));
    start();
    await until(async () => !!(await db.lists.get('SL')), 'the shared list');
    expect(await db.folders.get('OF')).toMatchObject({ location: 'shared', name: 'Home' });
    expect((await db.lists.get('SL'))?.folderId).toBe('OF');
  });

  it('lets me keep it in one of my own folders; the owner\'s later changes do not move it, and nothing is sent', async () => {
    cloud.remoteSet('lists', theirList('edit', { folderId: 'OF' }));
    start();
    await until(async () => !!(await db.lists.get('SL')), 'the shared list');
    const mine = await createFolder('Work', 'cloud');
    await until(() => cloud.commits.some((c) => c.kind === 'folders'), 'my folder sent');
    const before = cloud.commits.filter((c) => c.kind === 'lists').length;
    await moveLists(['SL'], mine.id);
    expect((await db.lists.get('SL'))?.folderId).toBe(mine.id);
    cloud.remoteSet('lists', theirList('edit', { folderId: 'OF', name: 'Flat & garden', updatedAt: 30 }));
    await until(async () => (await db.lists.get('SL'))?.name === 'Flat & garden', 'the rename');
    expect((await db.lists.get('SL'))?.folderId).toBe(mine.id);
    expect(cloud.commits.filter((c) => c.kind === 'lists').length).toBe(before);
  });

  it('chooses the folder by those rules', () => {
    const here = new Set(['OF', 'MINE']);
    expect(folderForSharedList('OF', 'MINE', here)).toBe('OF');
    expect(folderForSharedList('GONE', 'MINE', here)).toBe('MINE');
    expect(folderForSharedList('GONE', null, here)).toBe(null);
    expect(folderForSharedList(null, 'ALSO_GONE', here)).toBe(null);
  });
});

describe('cloud sync: assigning tasks', () => {
  it('sends who a task is assigned to, and who made it', async () => {
    cloud.remoteSet('lists', theirList('edit'));
    cloud.remoteSet('tasks', theirTask('ST1'));
    start();
    await until(async () => !!(await db.tasks.get('ST1')), 'the shared task');
    // A task saved before creators were kept counts as the list owner's.
    expect((await db.tasks.get('ST1'))?.createdBy).toBe('u2');
    await updateTask('ST1', { assigneeId: 'u2', assignedBy: 'u1', assignedAt: 123 });
    await until(() => cloud.tasksCommitted.some((c) => c.set.some((t) => t.id === 'ST1' && t.assigneeId === 'u2')), 'the assignment sent');
    const sent = cloud.docs.tasks.get('ST1')!;
    expect(sent).toMatchObject({ assigneeId: 'u2', assignedBy: 'u1', assignedAt: 123, createdBy: 'u2', ownerId: 'u2' });
  });

  it('marks tasks I add to a shared list as mine', async () => {
    cloud.remoteSet('lists', theirList('edit'));
    start();
    await until(async () => !!(await db.lists.get('SL')), 'the shared list');
    const t = await createTask({ listId: 'SL', title: 'Mine' });
    await until(() => cloud.docs.tasks.has(t.id), 'my task sent');
    expect(cloud.docs.tasks.get(t.id)).toMatchObject({ createdBy: 'u1', ownerId: 'u2' });
  });

  it('brings down an assignment made on another phone', async () => {
    cloud.remoteSet('lists', theirList('edit'));
    cloud.remoteSet('tasks', theirTask('ST1'));
    start();
    await until(async () => !!(await db.tasks.get('ST1')), 'the shared task');
    cloud.remoteSet('tasks', theirTask('ST1', { assigneeId: 'u1', assignedBy: 'u2', assignedAt: 500, createdBy: 'u2', updatedAt: 50 }));
    await until(async () => (await db.tasks.get('ST1'))?.assigneeId === 'u1', 'the assignment');
    expect(await db.tasks.get('ST1')).toMatchObject({ assignedBy: 'u2', assignedAt: 500, createdBy: 'u2' });
  });
});
