import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { clearAll, createList, createTask, deleteList, deleteTask, ensureInbox, setTaskDone } from './repo';
import { addAttachments, attachmentsOf, attachmentsSize, pruneAttachments, updateAttachment } from './attachments';
import { newInkDoc } from '../lib/ink';
import { exportCSV, exportJSON, importJSON, parseBackup } from './backup';
import {
  AttachmentTooBigError,
  base64ToBuffer,
  bufferToBase64,
  fileBadge,
  fitWithin,
  formatSize,
  guessType,
  MAX_ATTACHMENT_BYTES,
  prepareFile,
  safeFileName,
} from '../lib/attachments';

const bytes = (...n: number[]) => new Uint8Array(n).buffer;
const file = (name: string, type: string, data: ArrayBuffer) => ({ name, type, data });
const text = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).join(',');

beforeEach(async () => {
  await clearAll();
});

describe('attachments', () => {
  it('are kept per task, in the order they were added', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'Buy lipstick' });
    const other = await createTask({ listId: inbox.id, title: 'Other' });
    await addAttachments(t.id, [file('a.jpg', 'image/jpeg', bytes(1, 2, 3)), file('b.pdf', 'application/pdf', bytes(4, 5))]);
    await addAttachments(other.id, [file('c.txt', 'text/plain', bytes(6))]);
    const got = await attachmentsOf(t.id);
    expect(got.map((a) => a.name)).toEqual(['a.jpg', 'b.pdf']);
    expect(got[0].size).toBe(3);
    expect(text(got[1].data)).toBe('4,5');
    expect(await attachmentsSize()).toEqual({ count: 3, bytes: 6 });
  });

  it('go with their task, its subtasks, and its list', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'Parent' });
    const sub = await createTask({ listId: inbox.id, parentId: t.id, title: 'Sub' });
    await addAttachments(t.id, [file('a.jpg', 'image/jpeg', bytes(1))]);
    await addAttachments(sub.id, [file('b.jpg', 'image/jpeg', bytes(2))]);
    await deleteTask(t.id);
    expect(await db.attachments.count()).toBe(0);

    const list = await createList('Shopping');
    const u = await createTask({ listId: list.id, title: 'Milk' });
    await addAttachments(u.id, [file('m.jpg', 'image/jpeg', bytes(3))]);
    await deleteList(list.id);
    expect(await db.attachments.count()).toBe(0);
  });

  it('are pruned when their task disappears some other way', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'Gone' });
    const keep = await createTask({ listId: inbox.id, title: 'Kept' });
    await addAttachments(t.id, [file('a.jpg', 'image/jpeg', bytes(1))]);
    await addAttachments(keep.id, [file('b.jpg', 'image/jpeg', bytes(2))]);
    // e.g. the cloud sync removing a task someone else deleted
    await db.tasks.delete(t.id);
    expect(await pruneAttachments()).toBe(1);
    expect((await db.attachments.toArray()).map((a) => a.taskId)).toEqual([keep.id]);
  });

  it('move on to the next occurrence of a repeating task', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'Water plants', dueDate: '2026-12-14', repeat: 'weekly' });
    await addAttachments(t.id, [file('plants.jpg', 'image/jpeg', bytes(9))]);
    await setTaskDone(t.id, true);
    const next = (await db.tasks.toArray()).find((x) => x.id !== t.id && x.title === 'Water plants');
    expect(next?.dueDate).toBe('2026-12-21');
    expect((await attachmentsOf(next!.id)).map((a) => a.name)).toEqual(['plants.jpg']);
    expect(await attachmentsOf(t.id)).toEqual([]);
  });

  it('are in JSON backups (unless left out) and come back on restore', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'With photo' });
    const [a] = await addAttachments(t.id, [{ ...file('p.png', 'image/png', bytes(0, 255, 128, 7)), width: 2, height: 1 }]);

    const full = await exportJSON();
    expect(parseBackup(full).attachments).toHaveLength(1);
    expect(parseBackup(await exportJSON(false)).attachments ?? []).toHaveLength(0);
    expect(await exportCSV()).not.toContain('AP+ABw'); // no file contents in the spreadsheet

    await clearAll();
    expect(await db.attachments.count()).toBe(0);
    const r = await importJSON(full, 'replace');
    expect(r.attachments).toBe(1);
    const back = await db.attachments.get(a.id);
    expect(back).toMatchObject({ taskId: t.id, name: 'p.png', type: 'image/png', size: 4, width: 2, height: 1 });
    expect(text(back!.data)).toBe('0,255,128,7');

    // Merging the same file again doesn't duplicate anything.
    await importJSON(full, 'merge');
    expect(await db.attachments.count()).toBe(1);
  });

  it('skips attachments in a backup whose task is not in the file, and broken ones', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'T' });
    const json = JSON.parse(await exportJSON());
    json.attachments = [
      { id: 'x1', taskId: t.id, name: 'ok.txt', type: 'text/plain', data: btoa('hi'), createdAt: 1 },
      { id: 'x2', taskId: 'nope', name: 'orphan.txt', type: 'text/plain', data: btoa('no'), createdAt: 1 },
      { id: 'x3', taskId: t.id, name: 'bad.txt', type: 'text/plain', data: '***not base64***', createdAt: 1 },
      { id: 'x4', taskId: t.id, name: 'no data' },
    ];
    await clearAll();
    const r = await importJSON(JSON.stringify(json), 'replace');
    expect(r.attachments).toBe(1);
    expect((await db.attachments.toArray()).map((a) => a.id)).toEqual(['x1']);
  });

  it('keep a handwritten page editable: its strokes survive an edit and a backup', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'Shopping' });
    const ink = { ...newInkDoc(), strokes: [{ tool: 'pen' as const, color: '#000', size: 5, points: [1, 2, 0.5, 0, 3, 4, 0.5, 10] }] };
    const [a] = await addAttachments(t.id, [{ name: 'Handwriting.png', type: 'image/png', data: bytes(1, 2), width: 1000, height: 1400, ink }]);
    const more = { ...ink, lined: false, strokes: [...ink.strokes, { ...ink.strokes[0], color: '#d93a3a' }] };
    await updateAttachment(a.id, { data: bytes(5, 6, 7), width: 1000, height: 1400, ink: more });
    const edited = await db.attachments.get(a.id);
    expect(edited).toMatchObject({ size: 3, ink: { lined: false } });
    expect(edited!.ink!.strokes).toHaveLength(2);

    const json = await exportJSON();
    await clearAll();
    await importJSON(json, 'replace');
    const back = await db.attachments.get(a.id);
    expect(back!.ink).toEqual(more);

    // A damaged page in a backup still restores the picture, just not the strokes.
    const file = JSON.parse(json);
    file.attachments[0].ink = { v: 1, strokes: 'nope' };
    await clearAll();
    await importJSON(JSON.stringify(file), 'replace');
    const plain = await db.attachments.get(a.id);
    expect(plain?.ink).toBeUndefined();
    expect(plain?.size).toBe(3);
  });

  it('are cleared with everything else', async () => {
    const inbox = await ensureInbox();
    const t = await createTask({ listId: inbox.id, title: 'T' });
    await addAttachments(t.id, [file('a', '', bytes(1))]);
    await clearAll();
    expect(await db.attachments.count()).toBe(0);
  });
});

describe('attachment helpers', () => {
  it('round-trip base64', () => {
    const all = new Uint8Array(256).map((_, i) => i).buffer;
    expect(text(base64ToBuffer(bufferToBase64(all)))).toBe(text(all));
    // Larger than one chunk of String.fromCharCode
    const big = new Uint8Array(100_000).map((_, i) => (i * 7) % 256).buffer;
    expect(text(base64ToBuffer(bufferToBase64(big)))).toBe(text(big));
  });

  it('scale sizes to fit, keeping the shape', () => {
    expect(fitWithin(4000, 3000, 2560)).toEqual({ width: 2560, height: 1920 });
    expect(fitWithin(1000, 3000, 2560)).toEqual({ width: 853, height: 2560 });
    expect(fitWithin(800, 600, 2560)).toEqual({ width: 800, height: 600 });
  });

  it('describe files for people', () => {
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(2048)).toBe('2 KB');
    expect(formatSize(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(formatSize(30 * 1024 * 1024)).toBe('30 MB');
    expect(fileBadge('Report.final.pdf', '')).toBe('PDF');
    expect(fileBadge('scan', 'application/pdf')).toBe('PDF');
    expect(fileBadge('blob', '')).toBe('FILE');
    expect(guessType('IMG_001.JPG')).toBe('image/jpeg');
    expect(guessType('notes')).toBe('');
    expect(safeFileName('a/b:c?.pdf')).toBe('a_b_c_.pdf');
    expect(safeFileName('...')).toBe('attachment');
  });

  it('keep non-images as they are and refuse ones that are too big', async () => {
    const small = new File([new Uint8Array([1, 2, 3])], 'doc.pdf', { type: 'application/pdf' });
    const ready = await prepareFile(small);
    expect(ready).toMatchObject({ name: 'doc.pdf', type: 'application/pdf' });
    expect(text(ready.data)).toBe('1,2,3');

    const noType = await prepareFile(new File([new Uint8Array([1])], 'photo.heic'));
    expect(noType.type).toBe('image/heic');

    const huge = { name: 'movie.mp4', type: 'video/mp4', size: MAX_ATTACHMENT_BYTES + 1, arrayBuffer: async () => new ArrayBuffer(0) } as unknown as File;
    await expect(prepareFile(huge)).rejects.toBeInstanceOf(AttachmentTooBigError);
  });
});
