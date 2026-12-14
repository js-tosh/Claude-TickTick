/**
 * Pages written in the handwriting popup (the S Pen widget) while the app was
 * closed. The popup hands the task over like any widget task, and leaves the
 * page in the app's files as <task id>.png (the picture) and <task id>.json
 * (the strokes). Once the task is in the app, the page is attached to it and
 * the files are removed.
 */
import { addAttachments } from '../db/attachments';
import { db } from '../db/db';
import { base64ToBuffer } from './attachments';
import { inkFileName, isInkDoc } from './ink';
import { isNative } from './platform';

export const INK_INBOX = 'ink-inbox';
/** A page whose task never arrived (it was deleted on the way, say) is dropped after this long. */
const GIVE_UP_MS = 14 * 86_400_000;

let running: Promise<number> | null = null;

/** Attach waiting pages to their tasks; returns how many were attached. Safe to call often. */
export function importInkInbox(): Promise<number> {
  if (!isNative) return Promise.resolve(0);
  running ??= run().finally(() => {
    running = null;
  });
  return running;
}

async function run(): Promise<number> {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  let names: { name: string; mtime?: number }[];
  try {
    names = (await Filesystem.readdir({ path: INK_INBOX, directory: Directory.Data })).files;
  } catch {
    return 0; // nothing written yet
  }
  let attached = 0;
  for (const f of names) {
    const m = /^(.+)\.json$/.exec(f.name);
    if (!m) continue;
    const taskId = m[1];
    const json = `${INK_INBOX}/${taskId}.json`;
    const png = `${INK_INBOX}/${taskId}.png`;
    const remove = async () => {
      await Filesystem.deleteFile({ path: json, directory: Directory.Data }).catch(() => undefined);
      await Filesystem.deleteFile({ path: png, directory: Directory.Data }).catch(() => undefined);
    };
    try {
      const task = await db.tasks.get(taskId);
      if (!task) {
        if (f.mtime && Date.now() - f.mtime > GIVE_UP_MS) await remove();
        continue; // its task hasn't been handed over yet
      }
      const id = `ink-${taskId}`;
      if (!(await db.attachments.get(id))) {
        const strokes = await Filesystem.readFile({ path: json, directory: Directory.Data, encoding: Encoding.UTF8 });
        const picture = await Filesystem.readFile({ path: png, directory: Directory.Data });
        const ink = JSON.parse(String(strokes.data)) as unknown;
        const data = base64ToBuffer(String(picture.data));
        const doc = isInkDoc(ink) ? ink : undefined;
        await addAttachments(taskId, [
          { id, name: inkFileName(new Date(task.createdAt)), type: 'image/png', data, width: doc?.width ?? 1000, height: doc?.height, ink: doc },
        ]);
        attached++;
      }
      await remove();
    } catch {
      // Try again next time.
    }
  }
  return attached;
}
