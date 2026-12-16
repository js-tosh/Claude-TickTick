import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { addAttachments, deleteAttachment, updateAttachment } from '../db/attachments';
import { clearAll, createList, createTask, moveTasks, setTaskDone } from '../db/repo';
import { setCurrentAccount } from '../db/account';
import type { List } from '../db/types';
import { newInkDoc, type InkDoc } from '../lib/ink';
import {
  attachmentSyncStatus,
  decodeContent,
  encodeContent,
  MAX_SYNC_BYTES,
  PART_CHARS,
  startAttachmentEngine,
  type AttachmentEngine,
  type AttachmentHandlers,
  type AttachmentMeta,
  type AttachmentRemote,
  type AttachmentSource,
  type AttachmentWatch,
} from './attachmentSync';

const ME = 'u1';

/**
 * A stand-in for the two Firestore collections: descriptions answer listeners the way the real
 * queries do (own = my lists; a shared list = its listId); parts are fetched one by one. It does
 * not check security rules; those have their own tests (rules-test/).
 */
class FakeAttachmentCloud implements AttachmentRemote {
  metas = new Map<string, AttachmentMeta>();
  parts = new Map<string, { dataAt: number; part: string }>();
  handlers: AttachmentHandlers | null = null;
  uid = '';
  lists = new Set<string>();
  saves: { meta: AttachmentMeta; withParts: boolean }[] = [];
  /** Lists whose query the cloud refuses (rules not published, or not shared with me). */
  refuseLists = new Set<string>();
  removes: string[] = [];
  refuse: string | null = null;

  async listen(uid: string, handlers: AttachmentHandlers): Promise<AttachmentWatch> {
    this.uid = uid;
    this.handlers = handlers;
    this.emit();
    return {
      stop: () => {
        this.handlers = null;
      },
      watchLists: (ids) => {
        // Like Firestore: a refused query reports an error once and stops.
        for (const id of ids) {
          if (this.refuseLists.has(id)) this.handlers?.onError(`list:${id}`, Object.assign(new Error('nope'), { code: 'permission-denied' }));
        }
        this.lists = new Set(ids.filter((id) => !this.refuseLists.has(id)));
        this.emit();
      },
    };
  }

  emit() {
    const all = [...this.metas.values()];
    const send = (source: AttachmentSource, metas: AttachmentMeta[]) => this.handlers?.onData(source, metas, true);
    send('own', all.filter((m) => m.ownerId === this.uid));
    for (const id of this.lists) send(`list:${id}`, all.filter((m) => m.listId === id));
  }

  async fetchParts(meta: AttachmentMeta) {
    const out: string[] = [];
    for (let i = 0; i < meta.parts; i++) {
      const p = this.parts.get(`${meta.id}_${i}`);
      if (!p || p.dataAt !== meta.dataAt) return null;
      out.push(p.part);
    }
    return out;
  }

  async save(meta: AttachmentMeta, parts: string[] | null, oldParts: number) {
    this.saves.push({ meta, withParts: !!parts });
    if (this.refuse) throw Object.assign(new Error('nope'), { code: this.refuse });
    if (parts) {
      parts.forEach((part, i) => this.parts.set(`${meta.id}_${i}`, { dataAt: meta.dataAt, part }));
      for (let i = parts.length; i < oldParts; i++) this.parts.delete(`${meta.id}_${i}`);
    }
    this.metas.set(meta.id, { ...meta });
    this.emit();
  }

  async remove(id: string, parts: number) {
    this.removes.push(id);
    this.metas.delete(id);
    for (let i = 0; i < parts; i++) this.parts.delete(`${id}_${i}`);
    this.emit();
  }

  /** Something another person or phone did. */
  remoteSave(meta: AttachmentMeta, content: { data: ArrayBuffer; ink?: InkDoc }) {
    encodeContent(content).forEach((part, i) => this.parts.set(`${meta.id}_${i}`, { dataAt: meta.dataAt, part }));
    this.metas.set(meta.id, meta);
    this.emit();
  }
  remoteRemove(id: string) {
    this.metas.delete(id);
    this.emit();
  }

  contentOf(id: string) {
    const meta = this.metas.get(id);
    if (!meta) return null;
    const parts = Array.from({ length: meta.parts }, (_, i) => this.parts.get(`${id}_${i}`)?.part ?? '');
    return decodeContent(parts);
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

const bytes = (...b: number[]) => new Uint8Array(b).buffer;
/** A handwritten page with one stroke in `color`. */
const page = (color: string): InkDoc => ({ ...newInkDoc(), strokes: [{ tool: 'pen', color, size: 3, points: [10, 20, 0.7, 0, 30, 40, 0.8, 16] }] });
const asArray = (buf: ArrayBuffer | undefined) => (buf ? Array.from(new Uint8Array(buf)) : null);
const settle = () => new Promise((r) => setTimeout(r, 900));
/** A Cloud list of mine that the list sync has already put in the cloud. */
async function myCloudList(name: string): Promise<List> {
  const l = await createList(name, null, null, 'cloud');
  await db.syncShadow.put({ key: `lists:${l.id}`, at: l.updatedAt });
  return l;
}

let cloud: FakeAttachmentCloud;
let engine: AttachmentEngine | null = null;
const start = () => (engine = startAttachmentEngine(cloud, ME, { listRetryMs: 300 }));

beforeEach(async () => {
  await clearAll();
  setCurrentAccount(ME);
  cloud = new FakeAttachmentCloud();
});
afterEach(() => {
  engine?.stop();
  engine = null;
  setCurrentAccount(null);
});

/** A list another person (uid "u2") owns and shared with me, as the list sync keeps it here. */
async function theirList(access: 'view' | 'edit'): Promise<List> {
  const list: List = {
    id: 'SL',
    name: 'Flat',
    folderId: null,
    color: null,
    sortOrder: 7,
    isInbox: false,
    createdAt: 1,
    updatedAt: 10,
    location: 'shared',
    access,
    ownerId: 'u2',
    people: { u1: { email: 'me@x.com', name: 'Me', role: access } },
  };
  await db.lists.put(list);
  return list;
}

const remoteMeta = (id: string, taskId: string, listId: string, extra: Partial<AttachmentMeta> = {}): AttachmentMeta => ({
  id,
  taskId,
  listId,
  ownerId: 'u2',
  name: 'page.png',
  type: 'image/png',
  size: 3,
  createdAt: 100,
  updatedAt: 100,
  dataAt: 100,
  parts: 1,
  updatedBy: 'u2',
  ...extra,
});

describe('attachment contents in parts', () => {
  it('cut into parts and put back together, strokes and all', () => {
    const data = new Uint8Array(PART_CHARS).map((_, i) => i % 251).buffer;
    const ink = page('#000');
    const parts = encodeContent({ data, ink });
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= PART_CHARS)).toBe(true);
    const back = decodeContent(parts)!;
    expect(asArray(back.data)).toEqual(asArray(data));
    expect(back.ink).toEqual(ink);
    expect(decodeContent(parts.slice(1))).toBeNull();
  });
});

describe('attachment sync', () => {
  it('sends attachments of tasks in Cloud lists, owned by me, and never those in Local lists', async () => {
    const cloudList = await myCloudList('Shopping');
    const localList = await createList('Diary', null, null, 'local');
    const t1 = await createTask({ listId: cloudList.id, title: 'milk' });
    const t2 = await createTask({ listId: localList.id, title: 'secret' });
    const [a] = await addAttachments(t1.id, [{ name: 'list.jpg', type: 'image/jpeg', data: bytes(1, 2, 3) }]);
    const [b] = await addAttachments(t2.id, [{ name: 'me.jpg', type: 'image/jpeg', data: bytes(9) }]);
    start();
    await until(() => cloud.metas.has(a.id), 'the cloud attachment to go up');
    const meta = cloud.metas.get(a.id)!;
    expect(meta).toMatchObject({ taskId: t1.id, listId: cloudList.id, ownerId: ME, name: 'list.jpg', size: 3, updatedBy: ME });
    expect(asArray(cloud.contentOf(a.id)?.data)).toEqual([1, 2, 3]);
    await settle();
    expect(cloud.metas.has(b.id)).toBe(false);
    expect(await engine!.unsynced()).toBe(0);
  });

  it('brings down a handwritten page added on another phone, strokes and all', async () => {
    const list = await myCloudList('Shopping');
    const t = await createTask({ listId: list.id, title: 'plan' });
    const ink = page('#2f5bd3');
    cloud.remoteSave(remoteMeta('P', t.id, list.id, { ownerId: ME }), { data: bytes(7, 7, 7), ink });
    start();
    await until(async () => !!(await db.attachments.get('P')), 'the page to come down');
    const row = (await db.attachments.get('P'))!;
    expect(asArray(row.data)).toEqual([7, 7, 7]);
    expect(row.ink).toEqual(ink);
    expect(row).toMatchObject({ taskId: t.id, name: 'page.png', updatedAt: 100, dataAt: 100 });
  });

  it('replaces a page here when it is edited on another phone (the bug)', async () => {
    const list = await myCloudList('Shopping');
    const t = await createTask({ listId: list.id, title: 'plan' });
    const [a] = await addAttachments(t.id, [{ name: 'page.png', type: 'image/png', data: bytes(1), ink: newInkDoc() }]);
    start();
    await until(() => cloud.metas.has(a.id), 'the page to go up');
    const edited = { ...cloud.metas.get(a.id)!, updatedAt: a.updatedAt + 5000, dataAt: a.updatedAt + 5000, updatedBy: 'u2' };
    const ink = page('#d93a3a');
    cloud.remoteSave(edited, { data: bytes(2, 2), ink });
    await until(async () => (await db.attachments.get(a.id))?.dataAt === edited.dataAt, 'the edited page to come down');
    const row = (await db.attachments.get(a.id))!;
    expect(asArray(row.data)).toEqual([2, 2]);
    expect(row.ink).toEqual(ink);
  });

  it('sends a page edited here; a task moving on (repeat) sends only the description', async () => {
    const list = await myCloudList('Shopping');
    const t = await createTask({ listId: list.id, title: 'water plants', dueDate: '2026-12-01', repeat: 'daily' });
    const [a] = await addAttachments(t.id, [{ name: 'page.png', type: 'image/png', data: bytes(1), ink: newInkDoc() }]);
    start();
    await until(() => cloud.metas.has(a.id), 'the page to go up');
    await updateAttachment(a.id, { data: bytes(4, 4), ink: newInkDoc(false) });
    await until(() => asArray(cloud.contentOf(a.id)?.data)?.join() === '4,4', 'the edit to go up');
    expect(cloud.saves.at(-1)?.withParts).toBe(true);

    await setTaskDone(t.id, true);
    const moved = (await db.attachments.get(a.id))!;
    expect(moved.taskId).not.toBe(t.id);
    await until(() => cloud.metas.get(a.id)?.taskId === moved.taskId, 'the move to the next task to go up');
    expect(cloud.saves.at(-1)?.withParts).toBe(false);
  });

  it('files an attachment under its task’s new list, and removes it from the cloud when the task goes Local', async () => {
    const one = await myCloudList('One');
    const two = await myCloudList('Two');
    const local = await createList('Mine', null, null, 'local');
    const t = await createTask({ listId: one.id, title: 'x' });
    const [a] = await addAttachments(t.id, [{ name: 'a.pdf', type: 'application/pdf', data: bytes(5) }]);
    start();
    await until(() => cloud.metas.has(a.id), 'it to go up');
    await moveTasks([t.id], two.id);
    await until(() => cloud.metas.get(a.id)?.listId === two.id, 'it to follow its task');
    expect(cloud.saves.at(-1)?.withParts).toBe(true); // the parts carry the list, for the rules
    await moveTasks([t.id], local.id);
    await until(() => !cloud.metas.has(a.id), 'it to leave the cloud');
    expect(await db.attachments.get(a.id)).toBeTruthy();
  });

  it('deletes in the cloud what is removed here, and here what was removed elsewhere', async () => {
    const list = await myCloudList('Shopping');
    const t = await createTask({ listId: list.id, title: 'x' });
    const [a, b] = await addAttachments(t.id, [
      { name: 'a.jpg', type: 'image/jpeg', data: bytes(1) },
      { name: 'b.jpg', type: 'image/jpeg', data: bytes(2) },
    ]);
    start();
    await until(() => cloud.metas.has(a.id) && cloud.metas.has(b.id), 'both to go up');
    await deleteAttachment(a.id);
    await until(() => !cloud.metas.has(a.id), 'the removal to go up');
    cloud.remoteRemove(b.id);
    await until(async () => !(await db.attachments.get(b.id)), 'the removal to come down');
  });

  it('waits for the task to arrive before bringing down its attachment', async () => {
    const list = await myCloudList('Shopping');
    cloud.remoteSave(remoteMeta('Q', 'later', list.id, { ownerId: ME }), { data: bytes(3) });
    start();
    await settle();
    expect(await db.attachments.get('Q')).toBeUndefined();
    await createTask({ id: 'later', listId: list.id, title: 'arrived' });
    await until(async () => !!(await db.attachments.get('Q')), 'the attachment once its task is here');
  });

  it('in a list shared with me with the edit role: what I add goes up owned by the list’s owner', async () => {
    const list = await theirList('edit');
    await createTask({ id: 'ST', listId: list.id, title: 'theirs' });
    cloud.remoteSave(remoteMeta('R', 'ST', list.id), { data: bytes(8) });
    const [mine] = await addAttachments('ST', [{ name: 'mine.jpg', type: 'image/jpeg', data: bytes(6) }]);
    start();
    await until(async () => !!(await db.attachments.get('R')), 'their attachment to come down');
    await until(() => cloud.metas.has(mine.id), 'mine to go up');
    expect(cloud.metas.get(mine.id)).toMatchObject({ listId: 'SL', ownerId: 'u2', updatedBy: ME });
  });

  it('in a list shared with me view-only: nothing goes up, and what I remove comes back', async () => {
    const list = await theirList('view');
    // As the list sync brings it down (a view-only list can't be added to here).
    const t = await createTask({ id: 'ST', listId: (await createList('tmp')).id, title: 'theirs' });
    await db.tasks.update(t.id, { listId: list.id });
    cloud.remoteSave(remoteMeta('R', 'ST', list.id), { data: bytes(8) });
    start();
    await until(async () => !!(await db.attachments.get('R')), 'their attachment to come down');
    await db.attachments.delete('R');
    await until(async () => !!(await db.attachments.get('R')), 'it to come back');
    expect(cloud.saves).toHaveLength(0);
    expect(cloud.removes).toHaveLength(0);
  });

  it('asks again for a shared list the cloud refused, and brings its attachments once allowed (the bug)', async () => {
    const list = await theirList('edit');
    const t = await createTask({ id: 'ST', listId: (await createList('tmp')).id, title: 'theirs' });
    await db.tasks.update(t.id, { listId: list.id });
    cloud.remoteSave(remoteMeta('R', 'ST', list.id), { data: bytes(8) });
    cloud.refuseLists.add(list.id); // e.g. the old security rules
    start();
    await settle();
    expect(await db.attachments.get('R')).toBeUndefined();
    cloud.refuseLists.clear(); // the new rules are published
    await until(async () => !!(await db.attachments.get('R')), 'the attachment once the list is allowed', 6000);
  });

  it('never deletes anything of a shared list while its query is refused', async () => {
    const list = await theirList('edit');
    const t = await createTask({ id: 'ST', listId: (await createList('tmp')).id, title: 'theirs' });
    await db.tasks.update(t.id, { listId: list.id });
    cloud.remoteSave(remoteMeta('R', 'ST', list.id), { data: bytes(8) });
    start();
    await until(async () => !!(await db.attachments.get('R')), 'it to come down');
    engine!.stop();
    cloud.refuseLists.add(list.id);
    start();
    await settle();
    expect(await db.attachments.get('R')).toBeTruthy();
    expect(cloud.metas.has('R')).toBe(true);
  });

  it('waits for a new Cloud list to reach the cloud before sending its attachments', async () => {
    const list = await createList('Fresh', null, null, 'cloud');
    const t = await createTask({ listId: list.id, title: 'x' });
    const [a] = await addAttachments(t.id, [{ name: 'a.jpg', type: 'image/jpeg', data: bytes(1) }]);
    start();
    await settle();
    expect(cloud.saves).toHaveLength(0);
    await db.syncShadow.put({ key: `lists:${list.id}`, at: list.updatedAt }); // the list sync confirmed it
    await until(() => cloud.metas.has(a.id), 'it to go up once the list is in the cloud');
  });

  it('keeps attachments over the limit on this phone', async () => {
    const list = await myCloudList('Shopping');
    const t = await createTask({ listId: list.id, title: 'x' });
    const [big] = await addAttachments(t.id, [{ name: 'video.mp4', type: 'video/mp4', data: new ArrayBuffer(MAX_SYNC_BYTES + 1) }]);
    const [small] = await addAttachments(t.id, [{ name: 'a.jpg', type: 'image/jpeg', data: bytes(1) }]);
    start();
    await until(() => cloud.metas.has(small.id), 'the small one to go up');
    await settle();
    expect(cloud.metas.has(big.id)).toBe(false);
    expect(await db.attachments.get(big.id)).toBeTruthy();
  });

  it('says when the cloud refuses, and does not mark anything as sent', async () => {
    const list = await myCloudList('Shopping');
    const t = await createTask({ listId: list.id, title: 'x' });
    await addAttachments(t.id, [{ name: 'a.jpg', type: 'image/jpeg', data: bytes(1) }]);
    cloud.refuse = 'permission-denied';
    start();
    await until(() => attachmentSyncStatus.get().refused, 'the refusal to show');
    expect(await db.syncShadow.where('key').startsWith('attachments:').count()).toBe(0);
    expect(await engine!.unsynced()).toBe(1);
  });
});
