import { beforeEach, describe, expect, it, vi } from 'vitest';

const files = vi.hoisted(() => new Map<string, { data: string; mtime: number }>());
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    readdir: vi.fn(async ({ path }: { path: string }) => {
      const names = [...files.keys()].filter((k) => k.startsWith(path + '/')).map((k) => ({ name: k.slice(path.length + 1), mtime: files.get(k)!.mtime }));
      if (!names.length) throw new Error('Folder does not exist.');
      return { files: names };
    }),
    readFile: vi.fn(async ({ path }: { path: string }) => {
      const f = files.get(path);
      if (!f) throw new Error('File does not exist.');
      return { data: f.data };
    }),
    deleteFile: vi.fn(async ({ path }: { path: string }) => void files.delete(path)),
  },
}));
vi.mock('./platform', () => ({ isNative: true }));

import { db } from '../db/db';
import { clearAll, createTask, ensureInbox } from '../db/repo';
import { importInkInbox } from './inkInbox';

const page = { v: 1, width: 1000, height: 760, lined: true, strokes: [{ tool: 'pen', color: '#1f2329', size: 5, points: [10, 20, 0.5, 0, 30, 40, 0.6, 12] }] };
const put = (taskId: string, mtime = Date.now()) => {
  files.set(`ink-inbox/${taskId}.png`, { data: btoa('PNGDATA'), mtime });
  files.set(`ink-inbox/${taskId}.json`, { data: JSON.stringify(page), mtime });
};

beforeEach(async () => {
  files.clear();
  await clearAll();
});

describe('pages from the handwriting popup', () => {
  it('are attached to their task once it is in the app, then removed', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'Comprar leche' });
    put(t.id);
    expect(await importInkInbox()).toBe(1);
    const a = await db.attachments.get(`ink-${t.id}`);
    expect(a).toMatchObject({ taskId: t.id, type: 'image/png', width: 1000, height: 760, size: 7 });
    expect(a!.name).toMatch(/^Handwriting \d{4}-\d\d-\d\d \d\d\.\d\d\.png$/);
    expect(a!.ink).toEqual(page);
    expect(files.size).toBe(0);
  });

  it("wait while their task hasn't arrived, and are dropped after two weeks without it", async () => {
    put('not-yet');
    put('never', Date.now() - 15 * 86_400_000);
    expect(await importInkInbox()).toBe(0);
    expect([...files.keys()].sort()).toEqual(['ink-inbox/not-yet.json', 'ink-inbox/not-yet.png']);
  });

  it('are not attached twice', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'Twice' });
    put(t.id);
    await importInkInbox();
    put(t.id); // e.g. the files couldn't be removed the first time
    expect(await importInkInbox()).toBe(0);
    expect(await db.attachments.where('taskId').equals(t.id).count()).toBe(1);
    expect(files.size).toBe(0);
  });

  it('do nothing when there is no folder yet', async () => {
    expect(await importInkInbox()).toBe(0);
  });
});
